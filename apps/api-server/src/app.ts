import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { ApiServerEnv } from "@frontline/shared-validation";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";

import { MatchmakingService } from "./cache/matchmaking.js";
import { createDataStore } from "./db/store.js";
import { registerV1Routes } from "./routes/v1.js";

export async function buildApiServer(env: ApiServerEnv): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
    },
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet);
  await app.register(cors, {
    origin: env.API_CORS_ORIGIN === "*" ? true : env.API_CORS_ORIGIN.split(","),
    credentials: true,
  });
  await app.register(rateLimit, {
    max: env.NODE_ENV === "test" ? 1000 : 120,
    timeWindow: "1 minute",
  });

  const store = await createDataStore(env, app.log);
  const matchmaking = await MatchmakingService.create(env, app.log);

  app.addHook("onClose", async () => {
    await Promise.all([store.close(), matchmaking.close()]);
  });

  app.get("/health", () => ({
    status: "ok",
    service: "api-server",
    timestamp: new Date().toISOString(),
  }));

  app.get("/ready", () => ({
    status: "ready",
    service: "api-server",
    storage: store.backend,
    cache: matchmaking.backend,
  }));

  registerV1Routes(app, { env, store, matchmaking });

  return app;
}
