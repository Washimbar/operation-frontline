import { ApiServerEnvSchema, validateEnv } from "@frontline/shared-validation";
import { describe, expect, it } from "vitest";

import { buildApiServer } from "./app.js";

describe("api-server", () => {
  it("responds 200 on /health and /ready and closes gracefully", async () => {
    const env = validateEnv(ApiServerEnvSchema, {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      API_PORT: "0",
    });
    const app = await buildApiServer(env);

    try {
      const health = await app.inject({ method: "GET", url: "/health" });
      expect(health.statusCode).toBe(200);
      expect(health.json<{ status: string; service: string }>()).toMatchObject({
        status: "ok",
        service: "api-server",
      });

      const ready = await app.inject({ method: "GET", url: "/ready" });
      expect(ready.statusCode).toBe(200);
      expect(ready.json<{ status: string }>()).toMatchObject({ status: "ready" });
    } finally {
      await app.close();
    }
  });

  it("rejects invalid environment configuration", () => {
    expect(() => validateEnv(ApiServerEnvSchema, { API_PORT: "-5" })).toThrow(
      /Invalid environment configuration/,
    );
  });
});
