import { GameServerEnvSchema, validateEnv } from "@frontline/shared-validation";
import { describe, expect, it } from "vitest";

import { createGameServer } from "./server.js";

describe("game-server", () => {
  it("boots, serves /health, and shuts down gracefully", async () => {
    const env = validateEnv(GameServerEnvSchema, {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      GAME_HOST: "127.0.0.1",
      GAME_PORT: "0",
    });

    const server = createGameServer(env);
    const { port } = await server.start();

    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      expect(response.status).toBe(200);
      const payload = (await response.json()) as {
        status: string;
        service: string;
        tickRateHz: number;
      };
      expect(payload).toMatchObject({
        status: "ok",
        service: "game-server",
        tickRateHz: 30,
      });
    } finally {
      await server.stop();
    }
  });
});
