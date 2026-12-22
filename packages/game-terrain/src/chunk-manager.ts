import type { IslandTerrainConfig } from "./config.js";
import {
  DEFAULT_TERRAIN_LOD_CONFIG,
  type TerrainLodConfig,
  type TerrainLodLevel,
  getSubdivisionsForLod,
  selectTerrainChunkLod,
} from "./lod.js";

export interface TerrainChunkDescriptor {
  readonly key: string;
  readonly cx: number;
  readonly cz: number;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly size: number;
  readonly lod: TerrainLodLevel;
  readonly subdivisions: number;
}

export interface TerrainChunkDiff {
  readonly toLoad: readonly TerrainChunkDescriptor[];
  readonly toUpdateLod: readonly TerrainChunkDescriptor[];
  readonly toUnload: readonly string[];
  readonly active: readonly TerrainChunkDescriptor[];
}

export type ChunkFrustumPredicate = (
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
) => boolean;

export function makeChunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/**
 * Manages deterministic 256m x 256m terrain chunk streaming, distance-based LOD
 * selection, and optional frustum culling across arbitrarily large islands.
 */
export class TerrainChunkManager {
  private readonly terrainConfig: IslandTerrainConfig;
  private readonly lodConfig: TerrainLodConfig;
  private readonly activeChunks = new Map<string, TerrainChunkDescriptor>();
  private readonly gridCoords: readonly { readonly cx: number; readonly cz: number }[];

  constructor(
    terrainConfig: IslandTerrainConfig,
    lodConfig: TerrainLodConfig = DEFAULT_TERRAIN_LOD_CONFIG,
  ) {
    this.terrainConfig = terrainConfig;
    this.lodConfig = lodConfig;

    const minIndex = Math.floor(-terrainConfig.halfExtent / terrainConfig.chunkSize);
    const maxIndex = Math.ceil(terrainConfig.halfExtent / terrainConfig.chunkSize) - 1;
    const coords: { cx: number; cz: number }[] = [];
    for (let cz = minIndex; cz <= maxIndex; cz += 1) {
      for (let cx = minIndex; cx <= maxIndex; cx += 1) {
        coords.push({ cx, cz });
      }
    }
    this.gridCoords = coords;
  }

  getTotalChunkCount(): number {
    return this.gridCoords.length;
  }

  getActiveCount(): number {
    return this.activeChunks.size;
  }

  update(viewerX: number, viewerZ: number, isInFrustum?: ChunkFrustumPredicate): TerrainChunkDiff {
    const size = this.terrainConfig.chunkSize;
    const toLoad: TerrainChunkDescriptor[] = [];
    const toUpdateLod: TerrainChunkDescriptor[] = [];
    const toUnload: string[] = [];
    const nextKeys = new Set<string>();

    for (const { cx, cz } of this.gridCoords) {
      const minX = cx * size;
      const minZ = cz * size;
      const maxX = minX + size;
      const maxZ = minZ + size;

      // Distance from viewer to nearest point on the chunk's XZ rectangle
      const nearX = Math.max(minX, Math.min(viewerX, maxX));
      const nearZ = Math.max(minZ, Math.min(viewerZ, maxZ));
      const dist = Math.hypot(viewerX - nearX, viewerZ - nearZ);

      const lod = selectTerrainChunkLod(dist, this.lodConfig);
      if (lod === null) continue;
      if (isInFrustum && !isInFrustum(minX, minZ, maxX, maxZ)) continue;

      const key = makeChunkKey(cx, cz);
      nextKeys.add(key);

      const existing = this.activeChunks.get(key);
      if (!existing) {
        const desc: TerrainChunkDescriptor = {
          key,
          cx,
          cz,
          minX,
          minZ,
          maxX,
          maxZ,
          centerX: minX + size * 0.5,
          centerZ: minZ + size * 0.5,
          size,
          lod,
          subdivisions: getSubdivisionsForLod(lod, this.lodConfig),
        };
        this.activeChunks.set(key, desc);
        toLoad.push(desc);
      } else if (existing.lod !== lod) {
        const updated: TerrainChunkDescriptor = {
          ...existing,
          lod,
          subdivisions: getSubdivisionsForLod(lod, this.lodConfig),
        };
        this.activeChunks.set(key, updated);
        toUpdateLod.push(updated);
      }
    }

    for (const key of this.activeChunks.keys()) {
      if (!nextKeys.has(key)) {
        this.activeChunks.delete(key);
        toUnload.push(key);
      }
    }

    return {
      toLoad,
      toUpdateLod,
      toUnload,
      active: [...this.activeChunks.values()],
    };
  }

  reset(): void {
    this.activeChunks.clear();
  }
}
