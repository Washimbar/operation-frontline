import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import type { ApiServerEnv } from "@frontline/shared-validation";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";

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
    origin: env.API_CORS_ORIGIN,
    credentials: true,
  });

  app.get("/health", () => ({
    status: "ok",
    service: "api-server",
    timestamp: new Date().toISOString(),
  }));

  app.get("/ready", () => ({
    status: "ready",
    service: "api-server",
  }));

  return app;
}
