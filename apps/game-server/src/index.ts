import { GameServerEnvSchema, validateEnv } from "@frontline/shared-validation";

import { createGameServer } from "./server.js";

async function main(): Promise<void> {
  const env = validateEnv(GameServerEnvSchema, process.env);
  const instance = createGameServer(env);

  const shutdown = async (signal: string): Promise<void> => {
    instance.logger.info({ signal }, "Received shutdown signal");
    await instance.stop();
    process.exit(0);
  };

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });

  await instance.start();
}

main().catch((err: unknown) => {
  console.error("Failed to start game-server:", err);
  process.exit(1);
});
