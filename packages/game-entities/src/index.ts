import { type Aabb, createBoxAabb } from "@frontline/game-physics";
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
