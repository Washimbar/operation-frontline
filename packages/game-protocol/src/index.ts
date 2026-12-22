import { schema, t } from "@colyseus/schema";
import type { Vec3Like, WeaponCategory } from "@frontline/shared-types";
import { z } from "zod";

export const CLIENT_MSG = {
  INPUT: "input",
  SHOOT: "shoot",
  RELOAD: "reload",
  WEAPON_SWITCH: "weapon_switch",
  INTERACT: "interact",
  HEAL: "heal",
  DEPLOY: "deploy",
  PING: "ping",
} as const;

export const SERVER_MSG = {
  SHOT_RESULT: "shot_result",
  KILL_EVENT: "kill_event",
  DAMAGE_TAKEN: "damage_taken",
  MATCH_EVENT: "match_event",
  PONG: "pong",
} as const;

export const ClientInputMessageSchema = z.object({
  seq: z.number().int().min(0).max(1_000_000_000),
  moveForward: z.number().min(-1).max(1),
  moveRight: z.number().min(-1).max(1),
  yaw: z
    .number()
    .min(-Math.PI * 4)
    .max(Math.PI * 4),
  pitch: z
    .number()
    .min(-Math.PI * 0.5)
    .max(Math.PI * 0.5),
  jump: z.boolean(),
  sprint: z.boolean(),
  crouch: z.boolean(),
  prone: z.boolean(),
  aim: z.boolean(),
  dtSeconds: z.number().min(0.001).max(0.1).optional(),
});

export type ClientInputMessage = z.infer<typeof ClientInputMessageSchema>;

export const ClientShootMessageSchema = z.object({
  seq: z.number().int().min(0).max(1_000_000_000),
  yaw: z
    .number()
    .min(-Math.PI * 4)
    .max(Math.PI * 4),
  pitch: z
    .number()
    .min(-Math.PI * 0.5)
    .max(Math.PI * 0.5),
  clientTimeMs: z.number().min(0).optional(),
});

export type ClientShootMessage = z.infer<typeof ClientShootMessageSchema>;

export const ClientWeaponSwitchMessageSchema = z.object({
  slotIndex: z.number().int().min(0).max(5),
});

export type ClientWeaponSwitchMessage = z.infer<typeof ClientWeaponSwitchMessageSchema>;

export const ClientHealMessageSchema = z.object({
  item: z.enum(["medkit", "energy_drink"]),
});

export type ClientHealMessage = z.infer<typeof ClientHealMessageSchema>;

export const ClientDeployMessageSchema = z.object({
  action: z.enum(["jump_aircraft", "open_parachute", "instant_deploy"]),
});

export type ClientDeployMessage = z.infer<typeof ClientDeployMessageSchema>;

export const ClientPingMessageSchema = z.object({
  clientTimeMs: z.number().min(0),
});

export const RoomJoinOptionsSchema = z.object({
  name: z.string().trim().min(1).max(24).default("Operator"),
  token: z.string().max(2048).optional(),
  mode: z.enum(["battle_royale", "tdm"]).default("battle_royale"),
  fillBots: z.number().int().min(0).max(32).default(6),
});

export type RoomJoinOptions = z.infer<typeof RoomJoinOptionsSchema>;

export interface ShotResultEvent {
  readonly shooterId: string;
  readonly weaponCategory: WeaponCategory;
  readonly origin: Vec3Like;
  readonly endPoint: Vec3Like;
  readonly hitTargetId: string | null;
  readonly headshot: boolean;
  readonly damageDealt: number;
  readonly killed: boolean;
}

export interface KillEvent {
  readonly killerId: string;
  readonly killerName: string;
  readonly victimId: string;
  readonly victimName: string;
  readonly weaponName: string;
  readonly headshot: boolean;
}

export interface DamageTakenEvent {
  readonly victimId: string;
  readonly attackerId: string;
  readonly healthDamage: number;
  readonly armorDamage: number;
  readonly remainingHealth: number;
  readonly remainingArmor: number;
}

export interface MatchEvent {
  readonly type: "started" | "winner" | "reset";
  readonly winnerId?: string;
  readonly winnerName?: string;
  readonly message: string;
}

export interface PongEvent {
  readonly clientTimeMs: number;
  readonly serverTimeMs: number;
}

export const PlayerNetState = schema({
  id: t.string().default(""),
  name: t.string().default("Operator"),
  teamId: t.string().default("solo"),
  isBot: t.boolean().default(false),
  x: t.float32().default(0),
  y: t.float32().default(0),
  z: t.float32().default(0),
  vx: t.float32().default(0),
  vy: t.float32().default(0),
  vz: t.float32().default(0),
  yaw: t.float32().default(0),
  pitch: t.float32().default(0),
  health: t.float32().default(100),
  maxHealth: t.float32().default(100),
  armor: t.float32().default(50),
  maxArmor: t.float32().default(100),
  alive: t.boolean().default(true),
  grounded: t.boolean().default(true),
  crouching: t.boolean().default(false),
  prone: t.boolean().default(false),
  sprinting: t.boolean().default(false),
  aiming: t.boolean().default(false),
  reloading: t.boolean().default(false),
  weaponIndex: t.uint8().default(0),
  weaponCategory: t.string().default("assault_rifle"),
  ammoInMag: t.uint16().default(30),
  reserveAmmo: t.uint16().default(120),
  kills: t.uint16().default(0),
  deaths: t.uint16().default(0),
  placement: t.uint16().default(0),
  lastProcessedSeq: t.uint32().default(0),
  deploymentState: t.string().default("ground"),
  hitFlash: t.float32().default(0),
  medkits: t.uint8().default(1),
  energyDrinks: t.uint8().default(2),
  boostLevel: t.float32().default(0),
});
export type PlayerNetState = InstanceType<typeof PlayerNetState>;

export const LootNetState = schema({
  id: t.string().default(""),
  kind: t.string().default("ammo"),
  label: t.string().default(""),
  x: t.float32().default(0),
  y: t.float32().default(0),
  z: t.float32().default(0),
  collected: t.boolean().default(false),
});
export type LootNetState = InstanceType<typeof LootNetState>;

export const SafeZoneNetState = schema({
  phaseIndex: t.uint8().default(1),
  totalPhases: t.uint8().default(5),
  stage: t.string().default("waiting"),
  timerSeconds: t.float32().default(30),
  currentCenterX: t.float32().default(0),
  currentCenterZ: t.float32().default(0),
  currentRadius: t.float32().default(145),
  targetCenterX: t.float32().default(0),
  targetCenterZ: t.float32().default(0),
  targetRadius: t.float32().default(95),
  damagePerSecond: t.float32().default(2),
});
export type SafeZoneNetState = InstanceType<typeof SafeZoneNetState>;

export const AircraftNetState = schema({
  active: t.boolean().default(false),
  x: t.float32().default(0),
  y: t.float32().default(145),
  z: t.float32().default(0),
  yaw: t.float32().default(0.785),
  progress: t.float32().default(0),
  rampOpen: t.boolean().default(false),
  passengersRemaining: t.uint16().default(0),
});
export type AircraftNetState = InstanceType<typeof AircraftNetState>;

export const MatchRoomState = schema({
  matchId: t.string().default(""),
  mode: t.string().default("battle_royale"),
  mapName: t.string().default("Solstice Island"),
  mapHalfExtent: t.float32().default(640),
  phase: t.string().default("playing"),
  tick: t.uint32().default(0),
  elapsedSeconds: t.float32().default(0),
  aliveCount: t.uint16().default(0),
  totalPlayers: t.uint16().default(0),
  winnerId: t.string().default(""),
  winnerName: t.string().default(""),
  aircraft: t.ref(AircraftNetState),
  safeZone: t.ref(SafeZoneNetState),
  players: t.map(PlayerNetState),
  loot: t.map(LootNetState),
});
export type MatchRoomState = InstanceType<typeof MatchRoomState>;

export interface PlayerSnapshot {
  readonly id: string;
  readonly name: string;
  readonly teamId: string;
  readonly isBot: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly health: number;
  readonly maxHealth: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly alive: boolean;
  readonly grounded: boolean;
  readonly crouching: boolean;
  readonly prone: boolean;
  readonly sprinting: boolean;
  readonly aiming: boolean;
  readonly reloading: boolean;
  readonly weaponIndex: number;
  readonly weaponCategory: WeaponCategory;
  readonly ammoInMag: number;
  readonly reserveAmmo: number;
  readonly kills: number;
  readonly deaths: number;
  readonly placement: number;
  readonly lastProcessedSeq: number;
  readonly deploymentState: string;
  readonly hitFlash: number;
  readonly medkits: number;
  readonly energyDrinks: number;
  readonly boostLevel: number;
}
