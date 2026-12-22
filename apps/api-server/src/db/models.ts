/* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment */
import mongoose, { Schema, type Model } from "mongoose";

export interface UserDoc {
  userId: string;
  username: string;
  usernameLower: string;
  email: string;
  emailLower: string;
  passwordHash: string;
  roles: string[];
  createdAt: Date;
  lastLoginAt: Date;
}

export interface PlayerProfileDoc {
  playerId: string;
  callsign: string;
  avatarPreset: string;
  bio: string;
  preferredCamera: "fps" | "tps";
  region: string;
  updatedAt: Date;
}

export interface PlayerStatisticsDoc {
  playerId: string;
  matchesPlayed: number;
  wins: number;
  kills: number;
  deaths: number;
  headshots: number;
  damageDealt: number;
  topTenFinishes: number;
  rating: number;
  updatedAt: Date;
}

export interface MatchDoc {
  matchId: string;
  mode: string;
  mapId: string;
  winnerId: string;
  winnerName: string;
  durationSeconds: number;
  playerCount: number;
  endedAt: Date;
}

export interface MatchPlayerDoc {
  matchId: string;
  playerId: string;
  callsign: string;
  placement: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  survivedSeconds: number;
}

export interface WeaponConfigDoc {
  weaponId: string;
  name: string;
  category: string;
  magazineSize: number;
  reserveAmmo: number;
  fireRate: number;
  reloadDuration: number;
  damage: number;
  range: number;
  recoil: number;
  spread: number;
  fireMode: string;
}

export interface InventoryDoc {
  playerId: string;
  ownedItems: string[];
  equippedHelmet: string;
  equippedVest: string;
  equippedCamo: string;
  equippedPrimarySkin: string;
  updatedAt: Date;
}

export interface RankingDoc {
  playerId: string;
  callsign: string;
  season: string;
  tier: string;
  rating: number;
  wins: number;
  kills: number;
  updatedAt: Date;
}

export interface ReportDoc {
  reportId: string;
  reporterId: string;
  targetPlayerId: string;
  matchId: string;
  reason: string;
  details: string;
  status: "open" | "reviewed" | "resolved";
  createdAt: Date;
}

export interface BanDoc {
  banId: string;
  playerId: string;
  reason: string;
  active: boolean;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface GameConfigDoc {
  key: string;
  value: Record<string, unknown>;
  updatedAt: Date;
}

const UserSchema = new Schema<UserDoc>(
  {
    userId: { type: String, required: true, unique: true, index: true },
    username: { type: String, required: true },
    usernameLower: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true },
    emailLower: { type: String, required: true, unique: true, index: true },
    passwordHash: { type: String, required: true },
    roles: { type: [String], default: ["player"] },
    createdAt: { type: Date, default: () => new Date() },
    lastLoginAt: { type: Date, default: () => new Date() },
  },
  { collection: "users" },
);

const PlayerProfileSchema = new Schema<PlayerProfileDoc>(
  {
    playerId: { type: String, required: true, unique: true, index: true },
    callsign: { type: String, required: true },
    avatarPreset: { type: String, default: "woodland-operator" },
    bio: { type: String, default: "" },
    preferredCamera: { type: String, enum: ["fps", "tps"], default: "tps" },
    region: { type: String, default: "global" },
    updatedAt: { type: Date, default: () => new Date() },
  },
  { collection: "player_profiles" },
);

const PlayerStatisticsSchema = new Schema<PlayerStatisticsDoc>(
  {
    playerId: { type: String, required: true, unique: true, index: true },
    matchesPlayed: { type: Number, default: 0 },
    wins: { type: Number, default: 0 },
    kills: { type: Number, default: 0 },
    deaths: { type: Number, default: 0 },
    headshots: { type: Number, default: 0 },
    damageDealt: { type: Number, default: 0 },
    topTenFinishes: { type: Number, default: 0 },
    rating: { type: Number, default: 1200, index: true },
    updatedAt: { type: Date, default: () => new Date() },
  },
  { collection: "player_statistics" },
);

const MatchSchema = new Schema<MatchDoc>(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    mode: { type: String, required: true },
    mapId: { type: String, required: true },
    winnerId: { type: String, default: "" },
    winnerName: { type: String, default: "" },
    durationSeconds: { type: Number, default: 0 },
    playerCount: { type: Number, default: 0 },
    endedAt: { type: Date, default: () => new Date(), index: true },
  },
  { collection: "matches" },
);

const MatchPlayerSchema = new Schema<MatchPlayerDoc>(
  {
    matchId: { type: String, required: true, index: true },
    playerId: { type: String, required: true, index: true },
    callsign: { type: String, required: true },
    placement: { type: Number, required: true },
    kills: { type: Number, default: 0 },
    deaths: { type: Number, default: 0 },
    damageDealt: { type: Number, default: 0 },
    survivedSeconds: { type: Number, default: 0 },
  },
  { collection: "match_players" },
);
MatchPlayerSchema.index({ matchId: 1, playerId: 1 }, { unique: true });

const WeaponConfigSchema = new Schema<WeaponConfigDoc>(
  {
    weaponId: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    category: { type: String, required: true },
    magazineSize: { type: Number, required: true },
    reserveAmmo: { type: Number, required: true },
    fireRate: { type: Number, required: true },
    reloadDuration: { type: Number, required: true },
    damage: { type: Number, required: true },
    range: { type: Number, required: true },
    recoil: { type: Number, required: true },
    spread: { type: Number, required: true },
    fireMode: { type: String, required: true },
  },
  { collection: "weapon_configs" },
);

const InventorySchema = new Schema<InventoryDoc>(
  {
    playerId: { type: String, required: true, unique: true, index: true },
    ownedItems: { type: [String], default: [] },
    equippedHelmet: { type: String, default: "fast-ops-core" },
    equippedVest: { type: String, default: "plate-carrier-od" },
    equippedCamo: { type: String, default: "woodland-tactical" },
    equippedPrimarySkin: { type: String, default: "matte-black" },
    updatedAt: { type: Date, default: () => new Date() },
  },
  { collection: "inventories" },
);

const RankingSchema = new Schema<RankingDoc>(
  {
    playerId: { type: String, required: true, unique: true, index: true },
    callsign: { type: String, required: true },
    season: { type: String, default: "S1" },
    tier: { type: String, default: "Silver" },
    rating: { type: Number, default: 1200, index: true },
    wins: { type: Number, default: 0 },
    kills: { type: Number, default: 0 },
    updatedAt: { type: Date, default: () => new Date() },
  },
  { collection: "rankings" },
);

const ReportSchema = new Schema<ReportDoc>(
  {
    reportId: { type: String, required: true, unique: true },
    reporterId: { type: String, required: true, index: true },
    targetPlayerId: { type: String, required: true, index: true },
    matchId: { type: String, default: "" },
    reason: { type: String, required: true },
    details: { type: String, default: "" },
    status: { type: String, enum: ["open", "reviewed", "resolved"], default: "open" },
    createdAt: { type: Date, default: () => new Date() },
  },
  { collection: "reports" },
);

const BanSchema = new Schema<BanDoc>(
  {
    banId: { type: String, required: true, unique: true },
    playerId: { type: String, required: true, index: true },
    reason: { type: String, required: true },
    active: { type: Boolean, default: true },
    expiresAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  { collection: "bans" },
);

const GameConfigSchema = new Schema<GameConfigDoc>(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, required: true },
    updatedAt: { type: Date, default: () => new Date() },
  },
  { collection: "game_configs" },
);

function getOrCreateModel<T>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T> | undefined) ?? mongoose.model<T>(name, schema);
}

export const UserModel = getOrCreateModel("User", UserSchema);
export const PlayerProfileModel = getOrCreateModel("PlayerProfile", PlayerProfileSchema);
export const PlayerStatisticsModel = getOrCreateModel("PlayerStatistics", PlayerStatisticsSchema);
export const MatchModel = getOrCreateModel("Match", MatchSchema);
export const MatchPlayerModel = getOrCreateModel("MatchPlayer", MatchPlayerSchema);
export const WeaponConfigModel = getOrCreateModel("WeaponConfig", WeaponConfigSchema);
export const InventoryModel = getOrCreateModel("Inventory", InventorySchema);
export const RankingModel = getOrCreateModel("Ranking", RankingSchema);
export const ReportModel = getOrCreateModel("Report", ReportSchema);
export const BanModel = getOrCreateModel("Ban", BanSchema);
export const GameConfigModel = getOrCreateModel("GameConfig", GameConfigSchema);
