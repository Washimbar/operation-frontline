export type TerrainBiome = "water" | "sand" | "grass" | "dirt" | "rock";

export interface ChunkCoord {
  readonly cx: number;
  readonly cz: number;
}

export interface TerrainPlateau {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly blendRadius: number;
  readonly targetElevation: number;
}

export interface IslandTerrainConfig {
  readonly name: string;
  readonly seed: number;
  readonly halfExtent: number;
  readonly chunkSize: number;
  readonly waterLevel: number;
  readonly maxElevation: number;
  readonly plateaus: readonly TerrainPlateau[];
}

export const SOLSTICE_POI_PLATEAUS: readonly TerrainPlateau[] = [
  {
    id: "central-town",
    name: "Central Town",
    x: 0,
    z: 0,
    radius: 68,
    blendRadius: 42,
    targetElevation: 8.0,
  },
  {
    id: "military-base",
    name: "Military Base",
    x: -260,
    z: -240,
    radius: 78,
    blendRadius: 48,
    targetElevation: 11.5,
  },
  {
    id: "harbor",
    name: "Solstice Harbor",
    x: 340,
    z: -240,
    radius: 72,
    blendRadius: 44,
    targetElevation: 3.0,
  },
  {
    id: "airport",
    name: "North Airfield",
    x: -280,
    z: 250,
    radius: 85,
    blendRadius: 50,
    targetElevation: 10.0,
  },
  {
    id: "industrial-zone",
    name: "Industrial Zone",
    x: 240,
    z: 190,
    radius: 66,
    blendRadius: 40,
    targetElevation: 9.5,
  },
  {
    id: "hilltop-outpost",
    name: "Hilltop Outpost",
    x: 160,
    z: 350,
    radius: 44,
    blendRadius: 38,
    targetElevation: 28.0,
  },
  {
    id: "riverside-village",
    name: "Riverside Village",
    x: -115,
    z: 135,
    radius: 48,
    blendRadius: 34,
    targetElevation: 5.5,
  },
  {
    id: "forest-camp",
    name: "Forest Camp",
    x: -350,
    z: -15,
    radius: 46,
    blendRadius: 34,
    targetElevation: 12.0,
  },
  {
    id: "coastal-resort",
    name: "Coastal Resort",
    x: 390,
    z: 45,
    radius: 54,
    blendRadius: 36,
    targetElevation: 3.4,
  },
  {
    id: "quarry",
    name: "Basalt Quarry",
    x: 145,
    z: -145,
    radius: 56,
    blendRadius: 38,
    targetElevation: 4.5,
  },
];

/**
 * Default 1,280m x 1,280m Solstice Island configuration (5 x 5 grid of 256m chunks).
 * Scalable to 2,048m+ by increasing halfExtent without architectural changes.
 */
export const SOLSTICE_ISLAND_CONFIG: IslandTerrainConfig = {
  name: "Solstice Island",
  seed: 20261222,
  halfExtent: 640,
  chunkSize: 256,
  waterLevel: 0,
  maxElevation: 48,
  plateaus: SOLSTICE_POI_PLATEAUS,
};

