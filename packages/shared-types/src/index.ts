declare const brandSymbol: unique symbol;

export type Brand<T, TBrand extends string> = T & { readonly [brandSymbol]: TBrand };

export type PlayerId = Brand<string, "PlayerId">;
export type MatchId = Brand<string, "MatchId">;
export type RoomId = Brand<string, "RoomId">;
export type WeaponId = Brand<string, "WeaponId">;
export type MapId = Brand<string, "MapId">;

export function asPlayerId(value: string): PlayerId {
  return value as PlayerId;
}

export function asMatchId(value: string): MatchId {
  return value as MatchId;
}

export function asRoomId(value: string): RoomId {
  return value as RoomId;
}

export function asWeaponId(value: string): WeaponId {
  return value as WeaponId;
}

export function asMapId(value: string): MapId {
  return value as MapId;
}

export const TEAM_IDS = ["alpha", "bravo"] as const;
export type TeamId = (typeof TEAM_IDS)[number];

export const GAME_MODE_IDS = [
  "team_deathmatch",
  "free_for_all",
  "capture_point",
  "search_and_destroy",
  "survival",
] as const;
export type GameModeId = (typeof GAME_MODE_IDS)[number];

export const WEAPON_CATEGORIES = ["assault_rifle", "pistol", "sniper_rifle"] as const;
export type WeaponCategory = (typeof WEAPON_CATEGORIES)[number];

export const FIRE_MODES = ["single", "automatic", "burst"] as const;
export type FireMode = (typeof FIRE_MODES)[number];

export const MATCH_STATUSES = [
  "waiting",
  "starting",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
