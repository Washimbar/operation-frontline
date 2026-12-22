import http from "node:http";
import type { AddressInfo } from "node:net";

import {
  createEndpoint,
  createRouter,
  defineRoom,
  defineServer,
  type Server,
} from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { DEFAULT_SIMULATION_CONFIG } from "@frontline/game-config";
import type { GameServerEnv } from "@frontline/shared-validation";
import pino, { type Logger } from "pino";

import { BattleRoyaleRoom } from "./rooms/BattleRoyaleRoom.js";

export interface GameServerInstance {
  readonly logger: Logger;
  readonly httpServer: http.Server;
  readonly colyseus: Server;
  start(): Promise<{ host: string; port: number }>;
  stop(): Promise<void>;
}

export function createGameServer(env: GameServerEnv): GameServerInstance {
  const logger = pino({ level: env.LOG_LEVEL, name: "game-server" });
  const httpServer = http.createServer();
  const transport = new WebSocketTransport({ server: httpServer });

  const routes = createRouter({
    health: createEndpoint("/health", { method: "GET" }, () =>
      Promise.resolve({
        status: "ok",
        service: "game-server",
        tickRateHz: DEFAULT_SIMULATION_CONFIG.tickRateHz,
        timestamp: new Date().toISOString(),
      }),
    ),
  });

  const colyseus = defineServer({
    rooms: {
      battle_royale: defineRoom(BattleRoyaleRoom, {
        jwtSecret: env.JWT_SECRET,
      }),
    },
    routes,
    transport,
    greet: false,
    gracefullyShutdown: false,
  });

  return {
    logger,
    httpServer,
    colyseus,
    async start() {
      await colyseus.listen(env.GAME_PORT, env.GAME_HOST);
      const addr = httpServer.address() as AddressInfo | null;
      const port = addr?.port ?? env.GAME_PORT;
      logger.info({ host: env.GAME_HOST, port }, "game-server listening");
      return { host: env.GAME_HOST, port };
    },
    async stop() {
      logger.info("Shutting down game-server");
      await colyseus.gracefullyShutdown(false);
    },
  };
}
