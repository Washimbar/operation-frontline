import { DEFAULT_SIMULATION_CONFIG, DEFAULT_WEAPONS } from "@frontline/game-config";
import type { ApiServerEnv } from "@frontline/shared-validation";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import {
  type AuthTokenPayload,
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyAuthToken,
  verifyPassword,
} from "../auth/security.js";
import type { MatchmakingService } from "../cache/matchmaking.js";
import type { DataStore } from "../db/store.js";

const RegisterBodySchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(
      /^[a-zA-Z0-9_-]+$/,
      "Username may only contain letters, digits, underscores, and hyphens",
    ),
  email: z.email().max(120),
  password: z.string().min(8).max(128),
  callsign: z.string().trim().min(2).max(24).optional(),
});

const LoginBodySchema = z.object({
  usernameOrEmail: z.string().trim().min(2).max(120),
  password: z.string().min(1).max(128),
});

const RefreshBodySchema = z.object({
  refreshToken: z.string().min(10).max(2048),
});

const UpdateProfileBodySchema = z.object({
  callsign: z.string().trim().min(2).max(24).optional(),
  avatarPreset: z.string().trim().min(2).max(40).optional(),
  bio: z.string().trim().max(160).optional(),
  preferredCamera: z.enum(["fps", "tps"]).optional(),
  region: z.enum(["global", "na", "eu", "asia", "sa"]).optional(),
});

const UpdateInventoryBodySchema = z.object({
  equippedHelmet: z.string().trim().min(2).max(48).optional(),
  equippedVest: z.string().trim().min(2).max(48).optional(),
  equippedCamo: z.string().trim().min(2).max(48).optional(),
  equippedPrimarySkin: z.string().trim().min(2).max(48).optional(),
});

const RecordMatchBodySchema = z.object({
  matchId: z.string().trim().min(1).max(64).optional(),
  mode: z.enum(["battle_royale", "tdm"]).default("battle_royale"),
  mapId: z.string().trim().min(1).max(64).default("solstice-island"),
  winnerId: z.string().max(64).default(""),
  winnerName: z.string().max(40).default(""),
  durationSeconds: z.number().min(0).max(7200).default(0),
  playerCount: z.number().int().min(1).max(100).default(1),
  participants: z
    .array(
      z.object({
        playerId: z.string().min(1).max(64),
        callsign: z.string().min(1).max(32),
        placement: z.number().int().min(1).max(100),
        kills: z.number().int().min(0).max(100),
        deaths: z.number().int().min(0).max(100).default(0),
        headshots: z.number().int().min(0).max(100).default(0),
        damageDealt: z.number().min(0).max(100000).default(0),
        survivedSeconds: z.number().min(0).max(7200).default(0),
      }),
    )
    .min(1)
    .max(100),
});

const MatchmakingJoinBodySchema = z.object({
  callsign: z.string().trim().min(2).max(24).optional(),
  mode: z.enum(["battle_royale", "tdm"]).default("battle_royale"),
  region: z.enum(["global", "na", "eu", "asia", "sa"]).default("global"),
});

const ReportBodySchema = z.object({
  targetPlayerId: z.string().trim().min(1).max(64),
  matchId: z.string().trim().max(64).default(""),
  reason: z.enum(["cheating", "harassment", "griefing", "exploit", "other"]),
  details: z.string().trim().max(500).default(""),
});

const RankingsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});

const MatchesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  playerId: z.string().trim().min(1).max(64).optional(),
});

function extractBearerToken(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

async function requireAuth(
  req: FastifyRequest,
  reply: FastifyReply,
  secret: string,
): Promise<AuthTokenPayload | null> {
  const token = extractBearerToken(req);
  if (!token) {
    await reply.code(401).send({ error: "Missing Authorization Bearer token" });
    return null;
  }
  const payload = await verifyAuthToken(token, secret, "access");
  if (!payload) {
    await reply.code(401).send({ error: "Invalid or expired access token" });
    return null;
  }
  return payload;
}

export function registerV1Routes(
  app: FastifyInstance,
  deps: {
    readonly env: ApiServerEnv;
    readonly store: DataStore;
    readonly matchmaking: MatchmakingService;
  },
): void {
  const { env, store, matchmaking } = deps;
  const server = app.withTypeProvider<ZodTypeProvider>();

  // ── Auth ────────────────────────────────────────────────────────────────
  server.post(
    "/api/v1/auth/register",
    { schema: { body: RegisterBodySchema } },
    async (req, reply) => {
      const { username, email, password, callsign } = req.body;
      const passwordHash = await hashPassword(password);
      try {
        const created = await store.createUser({
          username,
          email,
          passwordHash,
          ...(callsign !== undefined ? { callsign } : {}),
        });
        const [accessToken, refreshToken] = await Promise.all([
          signAccessToken(
            created.user.userId,
            created.user.username,
            created.user.roles,
            env.JWT_SECRET,
          ),
          signRefreshToken(
            created.user.userId,
            created.user.username,
            created.user.roles,
            env.JWT_SECRET,
          ),
        ]);
        return await reply.code(201).send({
          user: {
            userId: created.user.userId,
            username: created.user.username,
            email: created.user.email,
            roles: created.user.roles,
            createdAt: created.user.createdAt,
          },
          profile: created.profile,
          stats: created.stats,
          inventory: created.inventory,
          accessToken,
          refreshToken,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "";
        if (msg === "DUPLICATE_USERNAME") {
          return reply.code(409).send({ error: "Username is already registered" });
        }
        if (msg === "DUPLICATE_EMAIL") {
          return reply.code(409).send({ error: "Email is already registered" });
        }
        throw err;
      }
    },
  );

  server.post("/api/v1/auth/login", { schema: { body: LoginBodySchema } }, async (req, reply) => {
    const { usernameOrEmail, password } = req.body;
    const user = await store.findUserByLogin(usernameOrEmail);
    if (!user) {
      return reply.code(401).send({ error: "Invalid credentials" });
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return reply.code(401).send({ error: "Invalid credentials" });
    }
    if (await store.isUserBanned(user.userId)) {
      return reply.code(403).send({ error: "Account is currently suspended" });
    }

    await store.touchUserLogin(user.userId);
    const [profile, stats, inventory, accessToken, refreshToken] = await Promise.all([
      store.getProfile(user.userId),
      store.getStatistics(user.userId),
      store.getInventory(user.userId),
      signAccessToken(user.userId, user.username, user.roles, env.JWT_SECRET),
      signRefreshToken(user.userId, user.username, user.roles, env.JWT_SECRET),
    ]);

    return reply.send({
      user: {
        userId: user.userId,
        username: user.username,
        email: user.email,
        roles: user.roles,
        createdAt: user.createdAt,
      },
      profile,
      stats,
      inventory,
      accessToken,
      refreshToken,
    });
  });

  server.post(
    "/api/v1/auth/refresh",
    { schema: { body: RefreshBodySchema } },
    async (req, reply) => {
      const payload = await verifyAuthToken(req.body.refreshToken, env.JWT_SECRET, "refresh");
      if (!payload) {
        return reply.code(401).send({ error: "Invalid or expired refresh token" });
      }
      const user = await store.findUserById(payload.sub);
      if (!user) {
        return reply.code(401).send({ error: "Account no longer exists" });
      }
      const [accessToken, refreshToken] = await Promise.all([
        signAccessToken(user.userId, user.username, user.roles, env.JWT_SECRET),
        signRefreshToken(user.userId, user.username, user.roles, env.JWT_SECRET),
      ]);
      return reply.send({ accessToken, refreshToken });
    },
  );

  server.get("/api/v1/auth/me", async (req, reply) => {
    const auth = await requireAuth(req, reply, env.JWT_SECRET);
    if (!auth) return;
    const [user, profile, stats, inventory] = await Promise.all([
      store.findUserById(auth.sub),
      store.getProfile(auth.sub),
      store.getStatistics(auth.sub),
      store.getInventory(auth.sub),
    ]);
    if (!user) {
      return reply.code(404).send({ error: "User not found" });
    }
    return reply.send({
      user: {
        userId: user.userId,
        username: user.username,
        email: user.email,
        roles: user.roles,
        createdAt: user.createdAt,
      },
      profile,
      stats,
      inventory,
    });
  });

  // ── Profiles & Statistics ───────────────────────────────────────────────
  server.get(
    "/api/v1/profiles/:playerId",
    { schema: { params: z.object({ playerId: z.string().min(1).max(64) }) } },
    async (req, reply) => {
      const [profile, stats] = await Promise.all([
        store.getProfile(req.params.playerId),
        store.getStatistics(req.params.playerId),
      ]);
      if (!profile) {
        return reply.code(404).send({ error: "Player profile not found" });
      }
      return reply.send({ profile, stats });
    },
  );

  server.patch(
    "/api/v1/profiles/me",
    { schema: { body: UpdateProfileBodySchema } },
    async (req, reply) => {
      const auth = await requireAuth(req, reply, env.JWT_SECRET);
      if (!auth) return;
      const patch: Partial<{
        callsign: string;
        avatarPreset: string;
        bio: string;
        preferredCamera: "fps" | "tps";
        region: string;
      }> = {};
      if (req.body.callsign !== undefined) patch.callsign = req.body.callsign;
      if (req.body.avatarPreset !== undefined) patch.avatarPreset = req.body.avatarPreset;
      if (req.body.bio !== undefined) patch.bio = req.body.bio;
      if (req.body.preferredCamera !== undefined) {
        patch.preferredCamera = req.body.preferredCamera;
      }
      if (req.body.region !== undefined) patch.region = req.body.region;
      const profile = await store.updateProfile(auth.sub, patch);
      if (!profile) {
        return reply.code(404).send({ error: "Profile not found" });
      }
      return reply.send({ profile });
    },
  );

  server.get(
    "/api/v1/statistics/:playerId",
    { schema: { params: z.object({ playerId: z.string().min(1).max(64) }) } },
    async (req, reply) => {
      const stats = await store.getStatistics(req.params.playerId);
      if (!stats) {
        return reply.code(404).send({ error: "Statistics not found" });
      }
      return reply.send({ stats });
    },
  );

  // ── Inventory ───────────────────────────────────────────────────────────
  server.get("/api/v1/inventory/me", async (req, reply) => {
    const auth = await requireAuth(req, reply, env.JWT_SECRET);
    if (!auth) return;
    const inventory = await store.getInventory(auth.sub);
    if (!inventory) {
      return reply.code(404).send({ error: "Inventory not found" });
    }
    return reply.send({ inventory });
  });

  server.patch(
    "/api/v1/inventory/me",
    { schema: { body: UpdateInventoryBodySchema } },
    async (req, reply) => {
      const auth = await requireAuth(req, reply, env.JWT_SECRET);
      if (!auth) return;
      const current = await store.getInventory(auth.sub);
      if (!current) {
        return reply.code(404).send({ error: "Inventory not found" });
      }
      const owned = new Set(current.ownedItems);
      const patch: Record<string, string> = {};
      for (const field of [
        "equippedHelmet",
        "equippedVest",
        "equippedCamo",
        "equippedPrimarySkin",
      ] as const) {
        const val = req.body[field];
        if (val !== undefined) {
          if (!owned.has(val)) {
            return reply.code(400).send({ error: `Item '${val}' is not owned by this operator` });
          }
          patch[field] = val;
        }
      }
      const inventory = await store.updateInventory(auth.sub, patch);
      return reply.send({ inventory });
    },
  );

  // ── Rankings & Matches ──────────────────────────────────────────────────
  server.get(
    "/api/v1/rankings",
    { schema: { querystring: RankingsQuerySchema } },
    async (req, reply) => {
      const data = await store.listRankings(req.query.limit, req.query.offset);
      return reply.send(data);
    },
  );

  server.get(
    "/api/v1/matches",
    { schema: { querystring: MatchesQuerySchema } },
    async (req, reply) => {
      const matches = await store.listMatches(req.query.limit, req.query.playerId);
      return reply.send({ matches });
    },
  );

  server.post(
    "/api/v1/matches",
    { schema: { body: RecordMatchBodySchema } },
    async (req, reply) => {
      const auth = await requireAuth(req, reply, env.JWT_SECRET);
      if (!auth) return;
      const match = await store.recordMatch({
        ...(req.body.matchId !== undefined ? { matchId: req.body.matchId } : {}),
        mode: req.body.mode,
        mapId: req.body.mapId,
        winnerId: req.body.winnerId,
        winnerName: req.body.winnerName,
        durationSeconds: req.body.durationSeconds,
        playerCount: req.body.playerCount,
        participants: req.body.participants,
      });
      const stats = await store.getStatistics(auth.sub);
      return reply.code(201).send({ match, stats });
    },
  );

  // ── Matchmaking (Redis-backed with memory fallback) ─────────────────────
  server.post(
    "/api/v1/matchmaking/join",
    { schema: { body: MatchmakingJoinBodySchema } },
    async (req, reply) => {
      const token = extractBearerToken(req);
      const auth = token ? await verifyAuthToken(token, env.JWT_SECRET, "access") : null;
      const playerId = auth?.sub ?? `guest-${req.ip}-${Date.now()}`;
      const profile = auth ? await store.getProfile(auth.sub) : null;
      const callsign = req.body.callsign ?? profile?.callsign ?? auth?.username ?? "Operator";
      const ticket = await matchmaking.joinQueue({
        playerId,
        callsign,
        mode: req.body.mode,
        region: req.body.region,
      });
      return reply.send({ ticket });
    },
  );

  server.post("/api/v1/matchmaking/leave", async (req, reply) => {
    const auth = await requireAuth(req, reply, env.JWT_SECRET);
    if (!auth) return;
    const left = await matchmaking.leaveQueue(auth.sub);
    return reply.send({ left });
  });

  server.get("/api/v1/matchmaking/status", async (req, reply) => {
    const auth = await requireAuth(req, reply, env.JWT_SECRET);
    if (!auth) return;
    const ticket = await matchmaking.getStatus(auth.sub);
    return reply.send({ status: ticket ? ticket.status : "idle", ticket });
  });

  // ── Abuse Reports & Game Configuration ──────────────────────────────────
  server.post("/api/v1/reports", { schema: { body: ReportBodySchema } }, async (req, reply) => {
    const auth = await requireAuth(req, reply, env.JWT_SECRET);
    if (!auth) return;
    const report = await store.createReport({
      reporterId: auth.sub,
      targetPlayerId: req.body.targetPlayerId,
      matchId: req.body.matchId,
      reason: req.body.reason,
      details: req.body.details,
    });
    return reply.code(201).send({ report });
  });

  server.get("/api/v1/config", () => ({
    weapons: DEFAULT_WEAPONS,
    simulation: DEFAULT_SIMULATION_CONFIG,
    gameWsUrl: env.GAME_WS_URL,
    storageBackend: store.backend,
    cacheBackend: matchmaking.backend,
  }));
}
