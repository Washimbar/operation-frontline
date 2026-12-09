import { ApiServerEnvSchema, validateEnv } from "@frontline/shared-validation";

import { buildApiServer } from "./app.js";

async function main(): Promise<void> {
  const env = validateEnv(ApiServerEnvSchema, process.env);
  const app = await buildApiServer(env);

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down api-server");
    await app.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });

  await app.listen({ host: env.API_HOST, port: env.API_PORT });
}

main().catch((err: unknown) => {
  console.error("Failed to start api-server:", err);
  process.exit(1);
});
