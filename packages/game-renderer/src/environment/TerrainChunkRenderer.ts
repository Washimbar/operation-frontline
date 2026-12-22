import {
  Color3,
  type Material,
  Mesh,
  type Scene,
  StandardMaterial,
  TransformNode,
  VertexData,
} from "@babylonjs/core";
import {
  DEFAULT_TERRAIN_LOD_CONFIG,
  type IslandTerrain,
  type TerrainChunkDescriptor,
  TerrainChunkManager,
  type TerrainLodConfig,
} from "@frontline/game-terrain";

import { createTerrainDetailTexture } from "../materials.js";

interface LoadedChunkMesh {
  readonly descriptor: TerrainChunkDescriptor;
  readonly mesh: Mesh;
  readonly triangleCount: number;
}

const SKIRT_DROP_METERS = 4.5;

/**
 * Streams and renders 256m x 256m skirted terrain chunks with distance-based LOD
 * and seamless shared world-space vertex heights and normals.
 */
export class TerrainChunkRenderer {
  private readonly scene: Scene;
  private readonly terrain: IslandTerrain;
  private readonly manager: TerrainChunkManager;
  private readonly root: TransformNode;
  private readonly material: Material;
  private readonly chunks = new Map<string, LoadedChunkMesh>();
  private lastViewerX = Number.NaN;
  private lastViewerZ = Number.NaN;

  constructor(
    scene: Scene,
    terrain: IslandTerrain,
    lodConfig: TerrainLodConfig = DEFAULT_TERRAIN_LOD_CONFIG,
    customMaterial?: Material,
  ) {
    this.scene = scene;
    this.terrain = terrain;
    this.manager = new TerrainChunkManager(terrain.config, lodConfig);
    this.root = new TransformNode("terrain-chunks-root", scene);

    if (customMaterial) {
      this.material = customMaterial;
    } else {
      const mat = new StandardMaterial("island-terrain-chunk-mat", scene);
      mat.specularColor = new Color3(0.05, 0.05, 0.05);
      const detailTex = createTerrainDetailTexture(scene);
      if (detailTex) {
        detailTex.uScale = 18;
        detailTex.vScale = 18;
        mat.diffuseTexture = detailTex;
      }
      this.material = mat;
    }

    // Load initial chunks around world origin
    this.update(0, 0, true);
  }

  getActiveChunkCount(): number {
    return this.chunks.size;
  }

  getTotalTriangleCount(): number {
    let total = 0;
    for (const entry of this.chunks.values()) {
      total += entry.triangleCount;
    }
    return total;
  }

  update(viewerX: number, viewerZ: number, force = false): void {
    if (
      !force &&
      Number.isFinite(this.lastViewerX) &&
      Math.hypot(viewerX - this.lastViewerX, viewerZ - this.lastViewerZ) < 12
    ) {
      return;
    }
    this.lastViewerX = viewerX;
    this.lastViewerZ = viewerZ;

    const diff = this.manager.update(viewerX, viewerZ);

    for (const key of diff.toUnload) {
      const existing = this.chunks.get(key);
      if (existing) {
        existing.mesh.dispose();
        this.chunks.delete(key);
      }
    }

    for (const desc of diff.toUpdateLod) {
      const existing = this.chunks.get(desc.key);
      if (existing) {
        existing.mesh.dispose();
        this.chunks.delete(desc.key);
      }
      this.chunks.set(desc.key, this.buildChunkMesh(desc));
    }

    for (const desc of diff.toLoad) {
      this.chunks.set(desc.key, this.buildChunkMesh(desc));
    }
  }

  private buildChunkMesh(desc: TerrainChunkDescriptor): LoadedChunkMesh {
    const n = desc.subdivisions;
    const vertsPerSide = n + 1;
    const step = desc.size / n;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const pushVertex = (
      wx: number,
      wy: number,
      wz: number,
      nx: number,
      ny: number,
      nz: number,
      u: number,
      v: number,
    ): number => {
      const idx = positions.length / 3;
      positions.push(wx, wy, wz);
      normals.push(nx, ny, nz);
      uvs.push(u, v);

      const biome = this.terrain.getBiomeAt(wx, wz);
      if (biome === "water") {
        colors.push(0.14, 0.28, 0.34, 1);
      } else if (biome === "sand") {
        colors.push(0.76, 0.68, 0.52, 1);
      } else if (biome === "rock") {
        const shade = 0.86 + Math.min(0.24, Math.max(0, wy) * 0.008);
        colors.push(0.45 * shade, 0.44 * shade, 0.42 * shade, 1);
      } else if (biome === "dirt") {
        colors.push(0.42, 0.36, 0.27, 1);
      } else {
        const shade = 0.82 + Math.min(0.28, Math.max(0, wy) * 0.012);
        colors.push(0.24 * shade, 0.4 * shade, 0.21 * shade, 1);
      }
      return idx;
    };

    // Main heightfield grid
    for (let iz = 0; iz <= n; iz += 1) {
      const wz = desc.minZ + iz * step;
      const v = iz / n;
      for (let ix = 0; ix <= n; ix += 1) {
        const wx = desc.minX + ix * step;
        const u = ix / n;
        const wy = this.terrain.getHeightAt(wx, wz);
        const nrm = this.terrain.getNormalAt(wx, wz, Math.max(1, step * 0.5));
        pushVertex(wx, wy, wz, nrm.x, nrm.y, nrm.z, u, v);
      }
    }

    for (let iz = 0; iz < n; iz += 1) {
      for (let ix = 0; ix < n; ix += 1) {
        const i00 = iz * vertsPerSide + ix;
        const i10 = i00 + 1;
        const i01 = i00 + vertsPerSide;
        const i11 = i01 + 1;
        indices.push(i00, i10, i11);
        indices.push(i00, i11, i01);
      }
    }

    // Perimeter skirts prevent T-junction cracks between adjacent LOD0/LOD1/LOD2 chunks
    const addSkirtEdge = (edgeIndices: readonly number[]): void => {
      const skirtIndices: number[] = [];
      for (const topIdx of edgeIndices) {
        const bx = positions[topIdx * 3] ?? 0;
        const by = (positions[topIdx * 3 + 1] ?? 0) - SKIRT_DROP_METERS;
        const bz = positions[topIdx * 3 + 2] ?? 0;
        const nx = normals[topIdx * 3] ?? 0;
        const ny = normals[topIdx * 3 + 1] ?? 1;
        const nz = normals[topIdx * 3 + 2] ?? 0;
        const u = uvs[topIdx * 2] ?? 0;
        const v = uvs[topIdx * 2 + 1] ?? 0;
        skirtIndices.push(pushVertex(bx, by, bz, nx, ny, nz, u, v));
      }
      for (let i = 0; i < edgeIndices.length - 1; i += 1) {
        const t0 = edgeIndices[i] ?? 0;
        const t1 = edgeIndices[i + 1] ?? 0;
        const b0 = skirtIndices[i] ?? 0;
        const b1 = skirtIndices[i + 1] ?? 0;
        indices.push(t0, b0, b1);
        indices.push(t0, b1, t1);
      }
    };

    const southEdge: number[] = [];
    const northEdge: number[] = [];
    const westEdge: number[] = [];
    const eastEdge: number[] = [];
    for (let i = 0; i <= n; i += 1) {
      southEdge.push(i);
      northEdge.push(n * vertsPerSide + (n - i));
      westEdge.push((n - i) * vertsPerSide);
      eastEdge.push(i * vertsPerSide + n);
    }
    addSkirtEdge(southEdge);
    addSkirtEdge(northEdge);
    addSkirtEdge(westEdge);
    addSkirtEdge(eastEdge);

    const mesh = new Mesh(`terrain-chunk-${desc.cx}-${desc.cz}-lod${desc.lod}`, this.scene);
    const vdata = new VertexData();
    vdata.positions = positions;
    vdata.normals = normals;
    vdata.uvs = uvs;
    vdata.colors = colors;
    vdata.indices = indices;
    vdata.applyToMesh(mesh, false);

    mesh.material = this.material;
    mesh.receiveShadows = true;
    mesh.parent = this.root;
    mesh.freezeWorldMatrix();

    return {
      descriptor: desc,
      mesh,
      triangleCount: indices.length / 3,
    };
  }

  dispose(): void {
    for (const entry of this.chunks.values()) {
      entry.mesh.dispose();
    }
    this.chunks.clear();
    this.manager.reset();
    this.root.dispose();
  }
}
