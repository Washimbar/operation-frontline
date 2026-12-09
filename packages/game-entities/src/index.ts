import { type Aabb, createBoxAabb } from "@frontline/game-physics";
import type { IslandTerrain } from "@frontline/game-terrain";
import type { MapId, PlayerId, TeamId, Vec3Like } from "@frontline/shared-types";
import { asMapId } from "@frontline/shared-types";

export interface ArenaBlock {
  readonly id: string;
  readonly center: Vec3Like;
  readonly size: Vec3Like;
  readonly material: "concrete" | "crate" | "steel" | "sandbag" | "wall";
}

export interface ArenaDefinition {
  readonly id: MapId;
  readonly name: string;
  readonly halfExtent: number;
  readonly blocks: readonly ArenaBlock[];
  readonly playerSpawn: Vec3Like;
  readonly botSpawns: readonly Vec3Like[];
  readonly colliders: readonly Aabb[];
}

export interface TargetBotState {
  readonly id: PlayerId;
  readonly name: string;
  readonly teamId: TeamId;
  position: Vec3Like;
  readonly homePosition: Vec3Like;
  patrolPhase: number;
  patrolSpeed: number;
  patrolRadius: number;
  yaw: number;
  health: number;
  readonly maxHealth: number;
  armor: number;
  readonly maxArmor: number;
  alive: boolean;
  respawnTimer: number;
  hitFlashTimer: number;
  fireCooldown: number;
}

export function createOutpostArena(): ArenaDefinition {
  const halfExtent = 34;
  const wallHeight = 5;
  const wallThickness = 1.5;

  const blocks: ArenaBlock[] = [
    // Perimeter walls
    {
      id: "wall-north",
      center: { x: 0, y: wallHeight / 2, z: halfExtent },
      size: { x: halfExtent * 2 + wallThickness, y: wallHeight, z: wallThickness },
      material: "wall",
    },
    {
      id: "wall-south",
      center: { x: 0, y: wallHeight / 2, z: -halfExtent },
      size: { x: halfExtent * 2 + wallThickness, y: wallHeight, z: wallThickness },
      material: "wall",
    },
    {
      id: "wall-east",
      center: { x: halfExtent, y: wallHeight / 2, z: 0 },
      size: { x: wallThickness, y: wallHeight, z: halfExtent * 2 },
      material: "wall",
    },
    {
      id: "wall-west",
      center: { x: -halfExtent, y: wallHeight / 2, z: 0 },
      size: { x: wallThickness, y: wallHeight, z: halfExtent * 2 },
      material: "wall",
    },

    // Center tactical bunker / shipping container landmark
    {
      id: "center-container",
      center: { x: 0, y: 1.5, z: 0 },
      size: { x: 6.5, y: 3.0, z: 2.8 },
      material: "steel",
    },
    {
      id: "center-crate-w",
      center: { x: -4.4, y: 0.7, z: 0.6 },
      size: { x: 1.4, y: 1.4, z: 1.4 },
      material: "crate",
    },
    {
      id: "center-crate-e",
      center: { x: 4.4, y: 0.7, z: -0.6 },
      size: { x: 1.4, y: 1.4, z: 1.4 },
      material: "crate",
    },

    // Mid-lane tactical cover barriers
    {
      id: "cover-sw",
      center: { x: -8, y: 0.75, z: -10 },
      size: { x: 4.5, y: 1.5, z: 0.8 },
      material: "concrete",
    },
    {
      id: "cover-se",
      center: { x: 8, y: 0.75, z: -10 },
      size: { x: 4.5, y: 1.5, z: 0.8 },
      material: "concrete",
    },
    {
      id: "cover-nw",
      center: { x: -8, y: 0.75, z: 10 },
      size: { x: 4.5, y: 1.5, z: 0.8 },
      material: "concrete",
    },
    {
      id: "cover-ne",
      center: { x: 8, y: 0.75, z: 10 },
      size: { x: 4.5, y: 1.5, z: 0.8 },
      material: "concrete",
    },

    // Flank buildings / pillars
    {
      id: "pillar-west-1",
      center: { x: -17, y: 2.2, z: -4 },
      size: { x: 3.5, y: 4.4, z: 6 },
      material: "concrete",
    },
    {
      id: "pillar-west-2",
      center: { x: -17, y: 1.4, z: 9 },
      size: { x: 4, y: 2.8, z: 3 },
      material: "crate",
    },
    {
      id: "pillar-east-1",
      center: { x: 17, y: 2.2, z: 4 },
      size: { x: 3.5, y: 4.4, z: 6 },
      material: "concrete",
    },
    {
      id: "pillar-east-2",
      center: { x: 17, y: 1.4, z: -9 },
      size: { x: 4, y: 2.8, z: 3 },
      material: "crate",
    },

    // Sniper platform / raised deck at north
    {
      id: "north-deck",
      center: { x: 0, y: 0.6, z: 22 },
      size: { x: 10, y: 1.2, z: 4.5 },
      material: "steel",
    },
    {
      id: "north-barricade-l",
      center: { x: -3.2, y: 1.7, z: 20.1 },
      size: { x: 2.6, y: 1.0, z: 0.5 },
      material: "sandbag",
    },
    {
      id: "north-barricade-r",
      center: { x: 3.2, y: 1.7, z: 20.1 },
      size: { x: 2.6, y: 1.0, z: 0.5 },
      material: "sandbag",
    },

    // South spawn cover
    {
      id: "south-barricade",
      center: { x: 0, y: 0.7, z: -18 },
      size: { x: 5.5, y: 1.4, z: 0.9 },
      material: "sandbag",
    },
  ];

  return {
    id: asMapId("outpost-sector-7"),
    name: "Outpost Sector 7",
    halfExtent,
    blocks,
    playerSpawn: { x: 0, y: 0, z: -24 },
    botSpawns: [
      { x: -11, y: 0, z: 14 },
      { x: 11, y: 0, z: 14 },
      { x: 0, y: 1.2, z: 22 },
      { x: -12, y: 0, z: 2 },
      { x: 12, y: 0, z: 2 },
      { x: 0, y: 0, z: 15 },
    ],
    colliders: blocks.map((b) => createBoxAabb(b.id, b.center, b.size)),
  };
}

export function createSolsticeIslandArena(terrain: IslandTerrain): ArenaDefinition {
  const place = (
    id: string,
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: ArenaBlock["material"],
  ): ArenaBlock => {
    const gy = terrain.getWalkableGroundY(x, z);
    return {
      id,
      center: { x, y: gy + h * 0.5 - 0.2, z },
      size: { x: w, y: h, z: d },
      material,
    };
  };

  const blocks: ArenaBlock[] = [
    // Central Military Compound
    place("compound-hq", 0, 0, 10, 4.2, 6, "concrete"),
    place("compound-crate-1", -8, 4, 2.2, 1.8, 2.2, "crate"),
    place("compound-crate-2", 8, -4, 2.2, 1.8, 2.2, "crate"),
    place("compound-barricade-n", 0, 11, 7, 1.4, 1.0, "sandbag"),
    place("compound-barricade-s", 0, -11, 7, 1.4, 1.0, "sandbag"),

    // North-East Ridge Outpost
    place("ne-warehouse", 38, 34, 9, 4.4, 6, "steel"),
    place("ne-cover-1", 30, 28, 4.5, 1.4, 1.0, "concrete"),
    place("ne-crate", 46, 32, 2.5, 2.0, 2.5, "crate"),

    // North-West Industrial Yard
    place("nw-hangar", -42, 32, 11, 4.8, 6.5, "steel"),
    place("nw-container", -32, 24, 6.2, 2.8, 2.6, "steel"),
    place("nw-sandbag", -46, 22, 5.5, 1.3, 1.0, "sandbag"),

    // South-West Village
    place("sw-house-1", -44, -34, 7.5, 3.8, 6.5, "concrete"),
    place("sw-house-2", -31, -42, 6.5, 3.4, 5.5, "concrete"),
    place("sw-crate", -37, -30, 2.0, 1.6, 2.0, "crate"),

    // South-East Docks & Containers
    place("se-container-1", 40, -32, 7.0, 2.9, 2.8, "steel"),
    place("se-container-2", 48, -24, 2.8, 2.9, 7.0, "steel"),
    place("se-barricade", 32, -26, 5.0, 1.4, 1.0, "sandbag"),

    // Mid-island field cover
    place("field-cover-e", 22, 2, 4.5, 1.5, 1.1, "concrete"),
    place("field-cover-w", -22, -2, 4.5, 1.5, 1.1, "concrete"),
    place("field-cover-n", 4, 46, 5.5, 1.6, 1.1, "sandbag"),
    place("field-cover-s", -4, -46, 5.5, 1.6, 1.1, "sandbag"),
  ];

  const botCoords: readonly (readonly [number, number])[] = [
    [-16, 14],
    [18, 12],
    [36, 24],
    [-38, 22],
    [-36, -28],
    [36, -24],
    [8, 42],
    [-10, -40],
    [54, 6],
    [-54, -8],
    [24, -46],
  ];

  return {
    id: asMapId("solstice-island"),
    name: "Solstice Island",
    halfExtent: terrain.config.halfExtent,
    blocks,
    playerSpawn: { x: 0, y: terrain.getWalkableGroundY(0, -18), z: -18 },
    botSpawns: botCoords.map(([x, z]) => ({ x, y: terrain.getWalkableGroundY(x, z), z })),
    colliders: blocks.map((b) => createBoxAabb(b.id, b.center, b.size)),
  };
}
