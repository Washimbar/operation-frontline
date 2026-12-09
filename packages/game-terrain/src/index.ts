export type TerrainBiome = "water" | "sand" | "grass" | "rock";

export interface ChunkCoord {
  readonly cx: number;
  readonly cz: number;
}

export interface IslandTerrainConfig {
  readonly name: string;
  readonly halfExtent: number;
  readonly chunkSize: number;
  readonly waterLevel: number;
  readonly maxElevation: number;
}

export const SOLSTICE_ISLAND_CONFIG: IslandTerrainConfig = {
  name: "Solstice Island",
  halfExtent: 150,
  chunkSize: 32,
  waterLevel: 0,
  maxElevation: 11,
};

/**
 * Deterministic heightfield shared identically by server/client physics and Babylon.js terrain mesh.
 */
export class IslandTerrain {
  readonly config: IslandTerrainConfig;

  constructor(config: IslandTerrainConfig = SOLSTICE_ISLAND_CONFIG) {
    this.config = config;
  }

  getHeightAt(x: number, z: number): number {
    const r = Math.hypot(x, z);
    const normR = r / this.config.halfExtent;

    // Smooth island coast falloff: stays above water inside 0.84*R, dips below water at coast
    const falloff = Math.max(0, 1 - Math.pow(Math.max(0, normR - 0.58) / 0.36, 2.2));

    // Flat playable central compound valley + gentle tactical rolling hills
    const hillA = Math.sin(x * 0.032) * Math.cos(z * 0.028) * 3.8;
    const hillB = Math.sin((x + z) * 0.065) * 1.45;
    const ridge = Math.exp(-Math.pow((x - 42) / 34, 2) - Math.pow((z - 36) / 34, 2)) * 5.8;
    const westHill = Math.exp(-Math.pow((x + 48) / 36, 2) - Math.pow((z + 28) / 36, 2)) * 4.8;

    const raw = 2.4 + hillA + hillB + ridge + westHill;
    const coastal = raw * falloff - (1 - falloff) * 3.2;
    return Math.max(-3.5, Math.min(this.config.maxElevation, coastal));
  }

  getWalkableGroundY(x: number, z: number): number {
    return Math.max(this.config.waterLevel, this.getHeightAt(x, z));
  }

  isWater(x: number, z: number): boolean {
    return this.getHeightAt(x, z) < this.config.waterLevel + 0.12;
  }

  getBiomeAt(x: number, z: number): TerrainBiome {
    const h = this.getHeightAt(x, z);
    if (h < this.config.waterLevel + 0.12) return "water";
    if (h < 1.05) return "sand";
    if (h > 6.4) return "rock";
    return "grass";
  }

  getChunkCoord(x: number, z: number): ChunkCoord {
    return {
      cx: Math.floor(x / this.config.chunkSize),
      cz: Math.floor(z / this.config.chunkSize),
    };
  }
}

