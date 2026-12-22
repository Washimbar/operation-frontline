import { randomUUID } from "node:crypto";

import type { ApiServerEnv } from "@frontline/shared-validation";
import { Redis } from "ioredis";

export interface MatchmakingTicket {
  readonly ticketId: string;
  readonly playerId: string;
  readonly callsign: string;
  readonly mode: "battle_royale" | "tdm";
  readonly region: string;
  readonly status: "matched" | "queued";
  readonly queuePosition: number;
  readonly queueSize: number;
  readonly roomName: string;
  readonly wsUrl: string;
  readonly matchId: string;
  readonly createdAt: string;
}

export class MatchmakingService {
  readonly backend: "redis" | "memory";
  private readonly redis: Redis | null;
  private readonly gameWsUrl: string;
  private readonly memoryTickets = new Map<string, MatchmakingTicket>();
  private readonly memoryQueue = new Map<string, string[]>();

  private constructor(backend: "redis" | "memory", redis: Redis | null, gameWsUrl: string) {
    this.backend = backend;
    this.redis = redis;
    this.gameWsUrl = gameWsUrl;
  }

  static async create(
    env: ApiServerEnv,
    log: { warn: (msg: string) => void; info: (msg: string) => void },
  ): Promise<MatchmakingService> {
    if (env.NODE_ENV === "test") {
      return new MatchmakingService("memory", null, env.GAME_WS_URL);
    }

    const client = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      retryStrategy: () => null,
    });
    client.on("error", () => {
      // Handled by connect() catch fallback
    });

    try {
      await client.connect();
      await client.ping();
      log.info(`Connected to Redis matchmaking cache (${env.REDIS_URL})`);
      return new MatchmakingService("redis", client, env.GAME_WS_URL);
    } catch (err: unknown) {
      client.disconnect();
      const detail = err instanceof Error ? err.message : String(err);
      log.warn(`Redis unavailable (${detail}); using in-memory matchmaking queue for local dev`);
      return new MatchmakingService("memory", null, env.GAME_WS_URL);
    }
  }

  async joinQueue(input: {
    readonly playerId: string;
    readonly callsign: string;
    readonly mode: "battle_royale" | "tdm";
    readonly region: string;
  }): Promise<MatchmakingTicket> {
    const queueKey = `frontline:mm:queue:${input.mode}:${input.region}`;
    const ticketKey = `frontline:mm:ticket:${input.playerId}`;
    const nowMs = Date.now();
    const ticketId = randomUUID();
    const matchId = `solstice-${input.mode}-${input.region}`;

    let queuePosition: number;
    let queueSize: number;

    if (this.redis) {
      await this.redis.zadd(queueKey, nowMs, input.playerId);
      const [rank, total] = await Promise.all([
        this.redis.zrank(queueKey, input.playerId),
        this.redis.zcard(queueKey),
      ]);
      queuePosition = (rank ?? 0) + 1;
      queueSize = Math.max(1, total);
    } else {
      const list = this.memoryQueue.get(queueKey) ?? [];
      if (!list.includes(input.playerId)) {
        list.push(input.playerId);
      }
      this.memoryQueue.set(queueKey, list);
      queuePosition = list.indexOf(input.playerId) + 1;
      queueSize = list.length;
    }

    const ticket: MatchmakingTicket = {
      ticketId,
      playerId: input.playerId,
      callsign: input.callsign,
      mode: input.mode,
      region: input.region,
      status: "matched",
      queuePosition,
      queueSize,
      roomName: "battle_royale",
      wsUrl: this.gameWsUrl,
      matchId,
      createdAt: new Date(nowMs).toISOString(),
    };

    if (this.redis) {
      await this.redis.setex(ticketKey, 300, JSON.stringify(ticket));
    } else {
      this.memoryTickets.set(input.playerId, ticket);
    }

    return ticket;
  }

  async leaveQueue(playerId: string): Promise<boolean> {
    const ticketKey = `frontline:mm:ticket:${playerId}`;
    if (this.redis) {
      const raw = await this.redis.get(ticketKey);
      if (!raw) return false;
      const ticket = JSON.parse(raw) as MatchmakingTicket;
      const queueKey = `frontline:mm:queue:${ticket.mode}:${ticket.region}`;
      await Promise.all([this.redis.zrem(queueKey, playerId), this.redis.del(ticketKey)]);
      return true;
    }

    const ticket = this.memoryTickets.get(playerId);
    if (!ticket) return false;
    this.memoryTickets.delete(playerId);
    const queueKey = `frontline:mm:queue:${ticket.mode}:${ticket.region}`;
    const list = this.memoryQueue.get(queueKey);
    if (list) {
      this.memoryQueue.set(
        queueKey,
        list.filter((id) => id !== playerId),
      );
    }
    return true;
  }

  async getStatus(playerId: string): Promise<MatchmakingTicket | null> {
    if (this.redis) {
      const raw = await this.redis.get(`frontline:mm:ticket:${playerId}`);
      return raw ? (JSON.parse(raw) as MatchmakingTicket) : null;
    }
    return this.memoryTickets.get(playerId) ?? null;
  }

  async close(): Promise<void> {
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
    }
  }
}
