export type TerrainLodLevel = 0 | 1 | 2;

export interface TerrainLodConfig {
  readonly lod0MaxDistance: number;
  readonly lod1MaxDistance: number;
  readonly cullMaxDistance: number;
  readonly subdivisionsByLod: readonly [number, number, number];
}

export const DEFAULT_TERRAIN_LOD_CONFIG: TerrainLodConfig = {
  lod0MaxDistance: 300,
  lod1MaxDistance: 640,
  cullMaxDistance: 1150,
  subdivisionsByLod: [64, 32, 16],
};

/**
 * Selects the terrain chunk LOD tier based on distance from the active camera
 * to the nearest point on the chunk's horizontal bounding box.
 * Returns null when the chunk should be culled/unloaded.
 */
export function selectTerrainChunkLod(
  distanceMeters: number,
  config: TerrainLodConfig = DEFAULT_TERRAIN_LOD_CONFIG,
): TerrainLodLevel | null {
  if (distanceMeters > config.cullMaxDistance) {
    return null;
  }
  if (distanceMeters <= config.lod0MaxDistance) {
    return 0;
  }
  if (distanceMeters <= config.lod1MaxDistance) {
    return 1;
  }
  return 2;
}

export function getSubdivisionsForLod(
  lod: TerrainLodLevel,
  config: TerrainLodConfig = DEFAULT_TERRAIN_LOD_CONFIG,
): number {
  return config.subdivisionsByLod[lod];
}

