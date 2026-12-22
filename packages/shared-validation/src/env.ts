import { z } from "zod";

const LogLevelSchema = z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]);
const NodeEnvSchema = z.enum(["development", "test", "staging", "production"]);

export const ApiServerEnvSchema = z.object({
  NODE_ENV: NodeEnvSchema.default("development"),
  LOG_LEVEL: LogLevelSchema.default("info"),
  API_HOST: z.string().min(1).default("0.0.0.0"),
  API_PORT: z.coerce.number().int().min(0).max(65535).default(3001),
  API_CORS_ORIGIN: z.string().min(1).default("http://localhost:5173"),
  MONGODB_URI: z.string().default("mongodb://127.0.0.1:27017/operation_frontline"),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  JWT_SECRET: z.string().min(16).default("operation-frontline-dev-jwt-secret-change-in-prod"),
  GAME_WS_URL: z.string().default("ws://localhost:2567"),
});

export type ApiServerEnv = z.infer<typeof ApiServerEnvSchema>;

export const GameServerEnvSchema = z.object({
  NODE_ENV: NodeEnvSchema.default("development"),
  LOG_LEVEL: LogLevelSchema.default("info"),
  GAME_HOST: z.string().min(1).default("0.0.0.0"),
  GAME_PORT: z.coerce.number().int().min(0).max(65535).default(2567),
  JWT_SECRET: z.string().min(16).default("operation-frontline-dev-jwt-secret-change-in-prod"),
});

export type GameServerEnv = z.infer<typeof GameServerEnvSchema>;

export function validateEnv<TSchema extends z.ZodType>(
  schema: TSchema,
  rawEnv: Record<string, string | undefined>,
): z.infer<TSchema> {
  const result = schema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}
