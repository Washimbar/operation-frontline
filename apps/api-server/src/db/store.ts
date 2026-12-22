import { randomUUID } from "node:crypto";

import { DEFAULT_WEAPONS } from "@frontline/game-config";
import type { ApiServerEnv } from "@frontline/shared-validation";
import mongoose from "mongoose";

import {
  BanModel,
  InventoryModel,
  MatchModel,
  MatchPlayerModel,
  PlayerProfileModel,
  PlayerStatisticsModel,
  RankingModel,
  ReportModel,
  UserModel,
  WeaponConfigModel,
} from "./models.js";

export interface UserRecord {
  readonly userId: string;
  readonly username: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly roles: readonly string[];
  readonly createdAt: string;
  readonly lastLoginAt: string;
}

export interface ProfileRecord {
  readonly playerId: string;
  readonly callsign: string;
  readonly avatarPreset: string;
  readonly bio: string;
  readonly preferredCamera: "fps" | "tps";
  readonly region: string;
  readonly updatedAt: string;
}

export interface StatisticsRecord {
  readonly playerId: string;
  readonly matchesPlayed: number;
  readonly wins: number;
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly damageDealt: number;
  readonly topTenFinishes: number;
  readonly rating: number;
  readonly tier: string;
}

export interface InventoryRecord {
  readonly playerId: string;
  readonly ownedItems: readonly string[];
  readonly equippedHelmet: string;
  readonly equippedVest: string;
  readonly equippedCamo: string;
  readonly equippedPrimarySkin: string;
  readonly updatedAt: string;
}

export interface MatchParticipantInput {
  readonly playerId: string;
  readonly callsign: string;
  readonly placement: number;
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly damageDealt: number;
  readonly survivedSeconds: number;
}

export interface MatchSummaryRecord {
  readonly matchId: string;
  readonly mode: string;
  readonly mapId: string;
  readonly winnerId: string;
  readonly winnerName: string;
  readonly durationSeconds: number;
  readonly playerCount: number;
  readonly endedAt: string;
}

export interface RankingEntry {
  readonly rank: number;
  readonly playerId: string;
  readonly callsign: string;
  readonly season: string;
  readonly tier: string;
  readonly rating: number;
  readonly wins: number;
  readonly kills: number;
}

export interface ReportRecord {
  readonly reportId: string;
  readonly reporterId: string;
  readonly targetPlayerId: string;
  readonly matchId: string;
  readonly reason: string;
  readonly details: string;
  readonly status: "open" | "reviewed" | "resolved";
  readonly createdAt: string;
}

export function computeRankTier(rating: number): string {
  if (rating >= 2200) return "Conqueror";
  if (rating >= 1900) return "Ace";
  if (rating >= 1650) return "Crown";
  if (rating >= 1450) return "Diamond";
  if (rating >= 1300) return "Platinum";
  if (rating >= 1150) return "Gold";
  if (rating >= 1000) return "Silver";
  return "Bronze";
}

export interface DataStore {
  readonly backend: "mongodb" | "memory";
  createUser(input: {
    readonly username: string;
    readonly email: string;
    readonly passwordHash: string;
    readonly callsign?: string;
  }): Promise<{
    readonly user: UserRecord;
    readonly profile: ProfileRecord;
    readonly stats: StatisticsRecord;
    readonly inventory: InventoryRecord;
  }>;
  findUserByLogin(usernameOrEmail: string): Promise<UserRecord | null>;
  findUserById(userId: string): Promise<UserRecord | null>;
  touchUserLogin(userId: string): Promise<void>;
  isUserBanned(playerId: string): Promise<boolean>;
  getProfile(playerId: string): Promise<ProfileRecord | null>;
  updateProfile(
    playerId: string,
    patch: Partial<
      Pick<ProfileRecord, "callsign" | "avatarPreset" | "bio" | "preferredCamera" | "region">
    >,
  ): Promise<ProfileRecord | null>;
  getStatistics(playerId: string): Promise<StatisticsRecord | null>;
  getInventory(playerId: string): Promise<InventoryRecord | null>;
  updateInventory(
    playerId: string,
    patch: Partial<
      Pick<
        InventoryRecord,
        "equippedHelmet" | "equippedVest" | "equippedCamo" | "equippedPrimarySkin"
      >
    >,
  ): Promise<InventoryRecord | null>;
  recordMatch(input: {
    readonly matchId?: string;
    readonly mode: string;
    readonly mapId: string;
    readonly winnerId: string;
    readonly winnerName: string;
    readonly durationSeconds: number;
    readonly playerCount: number;
    readonly participants: readonly MatchParticipantInput[];
  }): Promise<MatchSummaryRecord>;
  listMatches(limit: number, playerId?: string): Promise<readonly MatchSummaryRecord[]>;
  listRankings(
    limit: number,
    offset: number,
  ): Promise<{ readonly rankings: readonly RankingEntry[]; readonly total: number }>;
  createReport(input: {
    readonly reporterId: string;
    readonly targetPlayerId: string;
    readonly matchId: string;
    readonly reason: string;
    readonly details: string;
  }): Promise<ReportRecord>;
  close(): Promise<void>;
}

const DEFAULT_OWNED_ITEMS = [
  "fast-ops-core",
  "mich-combat-helmet",
  "plate-carrier-od",
  "plate-carrier-tan",
  "woodland-tactical",
  "desert-marpat",
  "night-ops-black",
  "matte-black",
  "desert-coyote",
  "arctic-digital",
] as const;

export class InMemoryDataStore implements DataStore {
  readonly backend = "memory" as const;

  private readonly users = new Map<string, UserRecord>();
  private readonly usernameIndex = new Map<string, string>();
  private readonly emailIndex = new Map<string, string>();
  private readonly profiles = new Map<string, ProfileRecord>();
  private readonly stats = new Map<string, StatisticsRecord>();
  private readonly inventories = new Map<string, InventoryRecord>();
  private readonly matches: MatchSummaryRecord[] = [];
  private readonly matchPlayers = new Map<string, MatchParticipantInput[]>();
  private readonly reports: ReportRecord[] = [];
  private readonly bans = new Set<string>();

  createUser(input: {
    readonly username: string;
    readonly email: string;
    readonly passwordHash: string;
    readonly callsign?: string;
  }): Promise<{
    readonly user: UserRecord;
    readonly profile: ProfileRecord;
    readonly stats: StatisticsRecord;
    readonly inventory: InventoryRecord;
  }> {
    const uKey = input.username.trim().toLowerCase();
    const eKey = input.email.trim().toLowerCase();
    if (this.usernameIndex.has(uKey)) {
      return Promise.reject(new Error("DUPLICATE_USERNAME"));
    }
    if (this.emailIndex.has(eKey)) {
      return Promise.reject(new Error("DUPLICATE_EMAIL"));
    }

    const now = new Date().toISOString();
    const userId = randomUUID();
    const user: UserRecord = {
      userId,
      username: input.username.trim(),
      email: input.email.trim(),
      passwordHash: input.passwordHash,
      roles: ["player"],
      createdAt: now,
      lastLoginAt: now,
    };
    const trimmedCallsign = input.callsign?.trim();
    const profile: ProfileRecord = {
      playerId: userId,
      callsign: (trimmedCallsign && trimmedCallsign.length > 0
        ? trimmedCallsign
        : input.username.trim()
      ).slice(0, 24),
      avatarPreset: "woodland-operator",
      bio: "",
      preferredCamera: "tps",
      region: "global",
      updatedAt: now,
    };
    const stats: StatisticsRecord = {
      playerId: userId,
      matchesPlayed: 0,
      wins: 0,
      kills: 0,
      deaths: 0,
      headshots: 0,
      damageDealt: 0,
      topTenFinishes: 0,
      rating: 1200,
      tier: computeRankTier(1200),
    };
    const inventory: InventoryRecord = {
      playerId: userId,
      ownedItems: [...DEFAULT_OWNED_ITEMS],
      equippedHelmet: "fast-ops-core",
      equippedVest: "plate-carrier-od",
      equippedCamo: "woodland-tactical",
      equippedPrimarySkin: "matte-black",
      updatedAt: now,
    };

    this.users.set(userId, user);
    this.usernameIndex.set(uKey, userId);
    this.emailIndex.set(eKey, userId);
    this.profiles.set(userId, profile);
    this.stats.set(userId, stats);
    this.inventories.set(userId, inventory);

    return Promise.resolve({ user, profile, stats, inventory });
  }

  findUserByLogin(usernameOrEmail: string): Promise<UserRecord | null> {
    const key = usernameOrEmail.trim().toLowerCase();
    const id = this.usernameIndex.get(key) ?? this.emailIndex.get(key);
    return Promise.resolve(id ? (this.users.get(id) ?? null) : null);
  }

  findUserById(userId: string): Promise<UserRecord | null> {
    return Promise.resolve(this.users.get(userId) ?? null);
  }

  touchUserLogin(userId: string): Promise<void> {
    const existing = this.users.get(userId);
    if (existing) {
      this.users.set(userId, { ...existing, lastLoginAt: new Date().toISOString() });
    }
    return Promise.resolve();
  }

  isUserBanned(playerId: string): Promise<boolean> {
    return Promise.resolve(this.bans.has(playerId));
  }

  getProfile(playerId: string): Promise<ProfileRecord | null> {
    return Promise.resolve(this.profiles.get(playerId) ?? null);
  }

  updateProfile(
    playerId: string,
    patch: Partial<
      Pick<ProfileRecord, "callsign" | "avatarPreset" | "bio" | "preferredCamera" | "region">
    >,
  ): Promise<ProfileRecord | null> {
    const existing = this.profiles.get(playerId);
    if (!existing) return Promise.resolve(null);
    const updated: ProfileRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.profiles.set(playerId, updated);
    return Promise.resolve(updated);
  }

  getStatistics(playerId: string): Promise<StatisticsRecord | null> {
    return Promise.resolve(this.stats.get(playerId) ?? null);
  }

  getInventory(playerId: string): Promise<InventoryRecord | null> {
    return Promise.resolve(this.inventories.get(playerId) ?? null);
  }

  updateInventory(
    playerId: string,
    patch: Partial<
      Pick<
        InventoryRecord,
        "equippedHelmet" | "equippedVest" | "equippedCamo" | "equippedPrimarySkin"
      >
    >,
  ): Promise<InventoryRecord | null> {
    const existing = this.inventories.get(playerId);
    if (!existing) return Promise.resolve(null);
    const updated: InventoryRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.inventories.set(playerId, updated);
    return Promise.resolve(updated);
  }

  recordMatch(input: {
    readonly matchId?: string;
    readonly mode: string;
    readonly mapId: string;
    readonly winnerId: string;
    readonly winnerName: string;
    readonly durationSeconds: number;
    readonly playerCount: number;
    readonly participants: readonly MatchParticipantInput[];
  }): Promise<MatchSummaryRecord> {
    const trimmedMatchId = input.matchId?.trim();
    const matchId = trimmedMatchId && trimmedMatchId.length > 0 ? trimmedMatchId : randomUUID();
    const record: MatchSummaryRecord = {
      matchId,
      mode: input.mode,
      mapId: input.mapId,
      winnerId: input.winnerId,
      winnerName: input.winnerName,
      durationSeconds: input.durationSeconds,
      playerCount: input.playerCount,
      endedAt: new Date().toISOString(),
    };
    this.matches.unshift(record);
    this.matchPlayers.set(matchId, [...input.participants]);

    for (const p of input.participants) {
      const current = this.stats.get(p.playerId);
      if (!current) continue;
      const won = p.placement === 1 ? 1 : 0;
      const topTen = p.placement <= 10 ? 1 : 0;
      const ratingDelta = won * 28 + p.kills * 6 + (topTen ? 8 : -6);
      const nextRating = Math.max(800, current.rating + ratingDelta);
      this.stats.set(p.playerId, {
        ...current,
        matchesPlayed: current.matchesPlayed + 1,
        wins: current.wins + won,
        kills: current.kills + p.kills,
        deaths: current.deaths + p.deaths,
        headshots: current.headshots + p.headshots,
        damageDealt: current.damageDealt + p.damageDealt,
        topTenFinishes: current.topTenFinishes + topTen,
        rating: nextRating,
        tier: computeRankTier(nextRating),
      });
    }

    return Promise.resolve(record);
  }

  listMatches(limit: number, playerId?: string): Promise<readonly MatchSummaryRecord[]> {
    const filtered = playerId
      ? this.matches.filter((m) =>
          (this.matchPlayers.get(m.matchId) ?? []).some((p) => p.playerId === playerId),
        )
      : this.matches;
    return Promise.resolve(filtered.slice(0, limit));
  }

  listRankings(
    limit: number,
    offset: number,
  ): Promise<{ readonly rankings: readonly RankingEntry[]; readonly total: number }> {
    const all = [...this.stats.values()].sort((a, b) => b.rating - a.rating || b.kills - a.kills);
    const page = all.slice(offset, offset + limit).map((s, idx) => ({
      rank: offset + idx + 1,
      playerId: s.playerId,
      callsign: this.profiles.get(s.playerId)?.callsign ?? "Operator",
      season: "S1",
      tier: s.tier,
      rating: s.rating,
      wins: s.wins,
      kills: s.kills,
    }));
    return Promise.resolve({ rankings: page, total: all.length });
  }

  createReport(input: {
    readonly reporterId: string;
    readonly targetPlayerId: string;
    readonly matchId: string;
    readonly reason: string;
    readonly details: string;
  }): Promise<ReportRecord> {
    const report: ReportRecord = {
      reportId: randomUUID(),
      reporterId: input.reporterId,
      targetPlayerId: input.targetPlayerId,
      matchId: input.matchId,
      reason: input.reason,
      details: input.details,
      status: "open",
      createdAt: new Date().toISOString(),
    };
    this.reports.push(report);
    return Promise.resolve(report);
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}

export class MongoDataStore implements DataStore {
  readonly backend = "mongodb" as const;

  async seedDefaultConfigs(): Promise<void> {
    const existing = await WeaponConfigModel.countDocuments();
    if (existing === 0) {
      await WeaponConfigModel.insertMany(
        DEFAULT_WEAPONS.map((w) => ({
          weaponId: w.id,
          name: w.name,
          category: w.category,
          magazineSize: w.magazineSize,
          reserveAmmo: w.reserveAmmo,
          fireRate: w.fireRate,
          reloadDuration: w.reloadDuration,
          damage: w.damage,
          range: w.range,
          recoil: w.recoil,
          spread: w.spread,
          fireMode: w.fireMode,
        })),
      );
    }
  }

  async createUser(input: {
    readonly username: string;
    readonly email: string;
    readonly passwordHash: string;
    readonly callsign?: string;
  }): Promise<{
    readonly user: UserRecord;
    readonly profile: ProfileRecord;
    readonly stats: StatisticsRecord;
    readonly inventory: InventoryRecord;
  }> {
    const uLower = input.username.trim().toLowerCase();
    const eLower = input.email.trim().toLowerCase();
    const dup = await UserModel.findOne({
      $or: [{ usernameLower: uLower }, { emailLower: eLower }],
    }).lean();
    if (dup) {
      throw new Error(dup.usernameLower === uLower ? "DUPLICATE_USERNAME" : "DUPLICATE_EMAIL");
    }

    const userId = randomUUID();
    const now = new Date();
    const trimmedCallsign = input.callsign?.trim();
    const callsign = (
      trimmedCallsign && trimmedCallsign.length > 0 ? trimmedCallsign : input.username.trim()
    ).slice(0, 24);

    await UserModel.create({
      userId,
      username: input.username.trim(),
      usernameLower: uLower,
      email: input.email.trim(),
      emailLower: eLower,
      passwordHash: input.passwordHash,
      roles: ["player"],
      createdAt: now,
      lastLoginAt: now,
    });
    await PlayerProfileModel.create({
      playerId: userId,
      callsign,
      avatarPreset: "woodland-operator",
      bio: "",
      preferredCamera: "tps",
      region: "global",
      updatedAt: now,
    });
    await PlayerStatisticsModel.create({
      playerId: userId,
      rating: 1200,
      updatedAt: now,
    });
    await InventoryModel.create({
      playerId: userId,
      ownedItems: [...DEFAULT_OWNED_ITEMS],
      equippedHelmet: "fast-ops-core",
      equippedVest: "plate-carrier-od",
      equippedCamo: "woodland-tactical",
      equippedPrimarySkin: "matte-black",
      updatedAt: now,
    });
    await RankingModel.create({
      playerId: userId,
      callsign,
      season: "S1",
      tier: computeRankTier(1200),
      rating: 1200,
      wins: 0,
      kills: 0,
      updatedAt: now,
    });

    const iso = now.toISOString();
    return {
      user: {
        userId,
        username: input.username.trim(),
        email: input.email.trim(),
        passwordHash: input.passwordHash,
        roles: ["player"],
        createdAt: iso,
        lastLoginAt: iso,
      },
      profile: {
        playerId: userId,
        callsign,
        avatarPreset: "woodland-operator",
        bio: "",
        preferredCamera: "tps",
        region: "global",
        updatedAt: iso,
      },
      stats: {
        playerId: userId,
        matchesPlayed: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        headshots: 0,
        damageDealt: 0,
        topTenFinishes: 0,
        rating: 1200,
        tier: computeRankTier(1200),
      },
      inventory: {
        playerId: userId,
        ownedItems: [...DEFAULT_OWNED_ITEMS],
        equippedHelmet: "fast-ops-core",
        equippedVest: "plate-carrier-od",
        equippedCamo: "woodland-tactical",
        equippedPrimarySkin: "matte-black",
        updatedAt: iso,
      },
    };
  }

  async findUserByLogin(usernameOrEmail: string): Promise<UserRecord | null> {
    const key = usernameOrEmail.trim().toLowerCase();
    const doc = await UserModel.findOne({
      $or: [{ usernameLower: key }, { emailLower: key }],
    }).lean();
    if (!doc) return null;
    return {
      userId: doc.userId,
      username: doc.username,
      email: doc.email,
      passwordHash: doc.passwordHash,
      roles: doc.roles,
      createdAt: doc.createdAt.toISOString(),
      lastLoginAt: doc.lastLoginAt.toISOString(),
    };
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const doc = await UserModel.findOne({ userId }).lean();
    if (!doc) return null;
    return {
      userId: doc.userId,
      username: doc.username,
      email: doc.email,
      passwordHash: doc.passwordHash,
      roles: doc.roles,
      createdAt: doc.createdAt.toISOString(),
      lastLoginAt: doc.lastLoginAt.toISOString(),
    };
  }

  async touchUserLogin(userId: string): Promise<void> {
    await UserModel.updateOne({ userId }, { $set: { lastLoginAt: new Date() } });
  }

  async isUserBanned(playerId: string): Promise<boolean> {
    const now = new Date();
    const ban = await BanModel.findOne({
      playerId,
      active: true,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    }).lean();
    return ban !== null;
  }

  async getProfile(playerId: string): Promise<ProfileRecord | null> {
    const doc = await PlayerProfileModel.findOne({ playerId }).lean();
    if (!doc) return null;
    return {
      playerId: doc.playerId,
      callsign: doc.callsign,
      avatarPreset: doc.avatarPreset,
      bio: doc.bio,
      preferredCamera: doc.preferredCamera,
      region: doc.region,
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  async updateProfile(
    playerId: string,
    patch: Partial<
      Pick<ProfileRecord, "callsign" | "avatarPreset" | "bio" | "preferredCamera" | "region">
    >,
  ): Promise<ProfileRecord | null> {
    const doc = await PlayerProfileModel.findOneAndUpdate(
      { playerId },
      { $set: { ...patch, updatedAt: new Date() } },
      { returnDocument: "after" },
    ).lean();
    if (!doc) return null;
    if (patch.callsign) {
      await RankingModel.updateOne({ playerId }, { $set: { callsign: patch.callsign } });
    }
    return {
      playerId: doc.playerId,
      callsign: doc.callsign,
      avatarPreset: doc.avatarPreset,
      bio: doc.bio,
      preferredCamera: doc.preferredCamera,
      region: doc.region,
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  async getStatistics(playerId: string): Promise<StatisticsRecord | null> {
    const doc = await PlayerStatisticsModel.findOne({ playerId }).lean();
    if (!doc) return null;
    return {
      playerId: doc.playerId,
      matchesPlayed: doc.matchesPlayed,
      wins: doc.wins,
      kills: doc.kills,
      deaths: doc.deaths,
      headshots: doc.headshots,
      damageDealt: doc.damageDealt,
      topTenFinishes: doc.topTenFinishes,
      rating: doc.rating,
      tier: computeRankTier(doc.rating),
    };
  }

  async getInventory(playerId: string): Promise<InventoryRecord | null> {
    const doc = await InventoryModel.findOne({ playerId }).lean();
    if (!doc) return null;
    return {
      playerId: doc.playerId,
      ownedItems: doc.ownedItems,
      equippedHelmet: doc.equippedHelmet,
      equippedVest: doc.equippedVest,
      equippedCamo: doc.equippedCamo,
      equippedPrimarySkin: doc.equippedPrimarySkin,
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  async updateInventory(
    playerId: string,
    patch: Partial<
      Pick<
        InventoryRecord,
        "equippedHelmet" | "equippedVest" | "equippedCamo" | "equippedPrimarySkin"
      >
    >,
  ): Promise<InventoryRecord | null> {
    const doc = await InventoryModel.findOneAndUpdate(
      { playerId },
      { $set: { ...patch, updatedAt: new Date() } },
      { returnDocument: "after" },
    ).lean();
    if (!doc) return null;
    return {
      playerId: doc.playerId,
      ownedItems: doc.ownedItems,
      equippedHelmet: doc.equippedHelmet,
      equippedVest: doc.equippedVest,
      equippedCamo: doc.equippedCamo,
      equippedPrimarySkin: doc.equippedPrimarySkin,
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  async recordMatch(input: {
    readonly matchId?: string;
    readonly mode: string;
    readonly mapId: string;
    readonly winnerId: string;
    readonly winnerName: string;
    readonly durationSeconds: number;
    readonly playerCount: number;
    readonly participants: readonly MatchParticipantInput[];
  }): Promise<MatchSummaryRecord> {
    const trimmedMatchId = input.matchId?.trim();
    const matchId = trimmedMatchId && trimmedMatchId.length > 0 ? trimmedMatchId : randomUUID();
    const endedAt = new Date();
    await MatchModel.create({
      matchId,
      mode: input.mode,
      mapId: input.mapId,
      winnerId: input.winnerId,
      winnerName: input.winnerName,
      durationSeconds: input.durationSeconds,
      playerCount: input.playerCount,
      endedAt,
    });

    for (const p of input.participants) {
      await MatchPlayerModel.updateOne(
        { matchId, playerId: p.playerId },
        {
          $set: {
            callsign: p.callsign,
            placement: p.placement,
            kills: p.kills,
            deaths: p.deaths,
            damageDealt: p.damageDealt,
            survivedSeconds: p.survivedSeconds,
          },
        },
        { upsert: true },
      );

      const won = p.placement === 1 ? 1 : 0;
      const topTen = p.placement <= 10 ? 1 : 0;
      const ratingDelta = won * 28 + p.kills * 6 + (topTen ? 8 : -6);
      const updatedStats = await PlayerStatisticsModel.findOneAndUpdate(
        { playerId: p.playerId },
        {
          $inc: {
            matchesPlayed: 1,
            wins: won,
            kills: p.kills,
            deaths: p.deaths,
            headshots: p.headshots,
            damageDealt: p.damageDealt,
            topTenFinishes: topTen,
            rating: ratingDelta,
          },
          $set: { updatedAt: endedAt },
        },
        { returnDocument: "after" },
      ).lean();

      if (updatedStats) {
        const clamped = Math.max(800, updatedStats.rating);
        await RankingModel.updateOne(
          { playerId: p.playerId },
          {
            $set: {
              callsign: p.callsign,
              rating: clamped,
              tier: computeRankTier(clamped),
              wins: updatedStats.wins,
              kills: updatedStats.kills,
              updatedAt: endedAt,
            },
          },
          { upsert: true },
        );
      }
    }

    return {
      matchId,
      mode: input.mode,
      mapId: input.mapId,
      winnerId: input.winnerId,
      winnerName: input.winnerName,
      durationSeconds: input.durationSeconds,
      playerCount: input.playerCount,
      endedAt: endedAt.toISOString(),
    };
  }

  async listMatches(limit: number, playerId?: string): Promise<readonly MatchSummaryRecord[]> {
    if (playerId) {
      const mp = await MatchPlayerModel.find({ playerId }).sort({ _id: -1 }).limit(limit).lean();
      const ids = mp.map((m) => m.matchId);
      const docs = await MatchModel.find({ matchId: { $in: ids } })
        .sort({ endedAt: -1 })
        .limit(limit)
        .lean();
      return docs.map((d) => ({
        matchId: d.matchId,
        mode: d.mode,
        mapId: d.mapId,
        winnerId: d.winnerId,
        winnerName: d.winnerName,
        durationSeconds: d.durationSeconds,
        playerCount: d.playerCount,
        endedAt: d.endedAt.toISOString(),
      }));
    }
    const docs = await MatchModel.find().sort({ endedAt: -1 }).limit(limit).lean();
    return docs.map((d) => ({
      matchId: d.matchId,
      mode: d.mode,
      mapId: d.mapId,
      winnerId: d.winnerId,
      winnerName: d.winnerName,
      durationSeconds: d.durationSeconds,
      playerCount: d.playerCount,
      endedAt: d.endedAt.toISOString(),
    }));
  }

  async listRankings(
    limit: number,
    offset: number,
  ): Promise<{ readonly rankings: readonly RankingEntry[]; readonly total: number }> {
    const [docs, total] = await Promise.all([
      RankingModel.find().sort({ rating: -1, kills: -1 }).skip(offset).limit(limit).lean(),
      RankingModel.countDocuments(),
    ]);
    return {
      rankings: docs.map((d, i) => ({
        rank: offset + i + 1,
        playerId: d.playerId,
        callsign: d.callsign,
        season: d.season,
        tier: d.tier,
        rating: d.rating,
        wins: d.wins,
        kills: d.kills,
      })),
      total,
    };
  }

  async createReport(input: {
    readonly reporterId: string;
    readonly targetPlayerId: string;
    readonly matchId: string;
    readonly reason: string;
    readonly details: string;
  }): Promise<ReportRecord> {
    const reportId = randomUUID();
    const createdAt = new Date();
    await ReportModel.create({
      reportId,
      reporterId: input.reporterId,
      targetPlayerId: input.targetPlayerId,
      matchId: input.matchId,
      reason: input.reason,
      details: input.details,
      status: "open",
      createdAt,
    });
    return {
      reportId,
      reporterId: input.reporterId,
      targetPlayerId: input.targetPlayerId,
      matchId: input.matchId,
      reason: input.reason,
      details: input.details,
      status: "open",
      createdAt: createdAt.toISOString(),
    };
  }

  async close(): Promise<void> {
    if (mongoose.connection.readyState !== mongoose.ConnectionStates.disconnected) {
      await mongoose.disconnect();
    }
  }
}

export async function createDataStore(
  env: ApiServerEnv,
  log: { warn: (msg: string) => void; info: (msg: string) => void },
): Promise<DataStore> {
  if (env.NODE_ENV === "test") {
    return new InMemoryDataStore();
  }

  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 2000,
    });
    const store = new MongoDataStore();
    await store.seedDefaultConfigs();
    log.info(`Connected to MongoDB (${env.MONGODB_URI})`);
    return store;
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    log.warn(`MongoDB unavailable (${detail}); falling back to in-memory data store for local dev`);
    return new InMemoryDataStore();
  }
}
