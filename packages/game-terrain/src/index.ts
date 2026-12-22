import {
  type ChunkCoord,
  type IslandTerrainConfig,
  SOLSTICE_ISLAND_CONFIG,
  type TerrainBiome,
} from "./config.js";
import { clamp, fbm2D, ridgedFbm2D, smoothstep } from "./noise.js";

export {
  type ChunkCoord,
  type IslandTerrainConfig,
  SOLSTICE_ISLAND_CONFIG,
  SOLSTICE_POI_PLATEAUS,
  type TerrainBiome,
  type TerrainPlateau,
} from "./config.js";
export {
  type ChunkFrustumPredicate,
  type TerrainChunkDescriptor,
  type TerrainChunkDiff,
  TerrainChunkManager,
  makeChunkKey,
} from "./chunk-manager.js";
export {
  DEFAULT_TERRAIN_LOD_CONFIG,
  type TerrainLodConfig,
  type TerrainLodLevel,
  getSubdivisionsForLod,
  selectTerrainChunkLod,
} from "./lod.js";
export { clamp, fbm2D, ridgedFbm2D, smoothstep, valueNoise2D } from "./noise.js";

export interface TerrainNormal {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Deterministic multi-octave island heightfield shared identically by
 * server-authoritative physics and client chunked Babylon.js terrain meshes.
 */
export class IslandTerrain {
  readonly config: IslandTerrainConfig;

  constructor(config: IslandTerrainConfig = SOLSTICE_ISLAND_CONFIG) {
    this.config = config;
  }

  getHeightAt(x: number, z: number): number {
    const { halfExtent, seed, maxElevation } = this.config;

    // 1. Organic island coastline falloff with subtle domain warp
    const coastWarp = fbm2D(x * 0.0028, z * 0.0028, seed + 17, 3) * 0.09;
    const normR = Math.hypot(x, z) / halfExtent + coastWarp;
    const landMask = 1 - smoothstep(0.68, 0.94, normR);

    if (landMask <= 0.0001) {
      return -5.5;
    }

    // 2. Rolling mainland terrain (multi-octave fBm)
    const rolling = fbm2D(x * 0.0032, z * 0.0032, seed + 101, 5) * 10.5;
    const micro = fbm2D(x * 0.018, z * 0.018, seed + 313, 3) * 1.4;

    // 3. Northern/Eastern mountain ridge range (ridged multifractal)
    const mountainWeight =
      smoothstep(-0.15, 0.55, z / halfExtent) *
      smoothstep(-0.35, 0.45, x / halfExtent + 0.15) *
      smoothstep(0.9, 0.45, normR);
    const ridgeNoise = ridgedFbm2D(x * 0.0038, z * 0.0038, seed + 521, 4);
    const mountains = ridgeNoise * 30.0 * mountainWeight;

    // 4. Secondary western ridge behind Forest Camp
    const westRidgeMask =
      smoothstep(-0.1, -0.55, x / halfExtent) *
      smoothstep(0.4, -0.1, Math.abs(z / halfExtent)) *
      smoothstep(0.9, 0.5, normR);
    const westRidge = ridgedFbm2D(x * 0.0045, z * 0.0045, seed + 709, 3) * 14.0 * westRidgeMask;

    // 5. Winding river channel flowing NW -> SE across the island
    const riverCenterZ = -0.35 * x + Math.sin(x * 0.009) * 58 + 55;
    const riverDist = Math.abs(z - riverCenterZ);
    const riverCut = (1 - smoothstep(14, 42, riverDist)) * smoothstep(0.88, 0.35, normR);

    let elevation =
      (8.2 + rolling + micro + mountains + westRidge) * landMask - (1 - landMask) * 5.5;
    elevation -= riverCut * 9.5;

    // 6. Smooth Hermite POI plateaus so bases, towns, and runways sit level
    for (const p of this.config.plateaus) {
      const dist = Math.hypot(x - p.x, z - p.z);
      if (dist < p.radius + p.blendRadius) {
        const w = 1 - smoothstep(p.radius, p.radius + p.blendRadius, dist);
        elevation = elevation * (1 - w) + p.targetElevation * w;
      }
    }

    return clamp(elevation, -6.0, maxElevation);
  }

  getWalkableGroundY(x: number, z: number): number {
    return Math.max(this.config.waterLevel, this.getHeightAt(x, z));
  }

  getNormalAt(x: number, z: number, sampleDist = 1.0): TerrainNormal {
    const hL = this.getHeightAt(x - sampleDist, z);
    const hR = this.getHeightAt(x + sampleDist, z);
    const hD = this.getHeightAt(x, z - sampleDist);
    const hU = this.getHeightAt(x, z + sampleDist);

    const nx = hL - hR;
    const ny = 2 * sampleDist;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  /**
   * Returns terrain steepness in [0, 1] where 0 is completely flat and 1 is vertical.
   */
  getSlopeAt(x: number, z: number): number {
    return clamp(1 - this.getNormalAt(x, z).y, 0, 1);
  }

  isWater(x: number, z: number): boolean {
    return this.getHeightAt(x, z) < this.config.waterLevel + 0.15;
  }

  getBiomeAt(x: number, z: number): TerrainBiome {
    const h = this.getHeightAt(x, z);
    if (h < this.config.waterLevel + 0.15) return "water";
    const slope = this.getSlopeAt(x, z);
    if (slope > 0.22 || h > 22.0) return "rock";
    if (h < 2.2) return "sand";
    if (slope > 0.12) return "dirt";
    return "grass";
  }

  getChunkCoord(x: number, z: number): ChunkCoord {
    return {
      cx: Math.floor(x / this.config.chunkSize),
      cz: Math.floor(z / this.config.chunkSize),
    };
  }
}
