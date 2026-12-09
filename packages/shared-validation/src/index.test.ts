import { DEFAULT_SIMULATION_CONFIG, DEFAULT_WEAPONS } from "@frontline/game-config";
import { describe, expect, it } from "vitest";

import {
  ApiServerEnvSchema,
  GameServerEnvSchema,
  SimulationConfigSchema,
  WeaponConfigSchema,
  validateEnv,
} from "./index.js";

describe("shared-validation", () => {
  it("validates all default weapon configs", () => {
    for (const weapon of DEFAULT_WEAPONS) {
      expect(() => WeaponConfigSchema.parse(weapon)).not.toThrow();
    }
  });

  it("rejects unknown fields on weapon config (strict mode)", () => {
    const withExtra = { ...DEFAULT_WEAPONS[0], cheatMultiplier: 99 };
    expect(() => WeaponConfigSchema.parse(withExtra)).toThrow();
  });

  it("validates the default simulation config", () => {
    expect(() => SimulationConfigSchema.parse(DEFAULT_SIMULATION_CONFIG)).not.toThrow();
  });

  it("rejects patchRateHz greater than tickRateHz", () => {
    const invalid = { ...DEFAULT_SIMULATION_CONFIG, tickRateHz: 20, patchRateHz: 30 };
    expect(() => SimulationConfigSchema.parse(invalid)).toThrow(/patchRateHz/);
  });

  it("parses valid API and game server env with defaults", () => {
    const apiEnv = validateEnv(ApiServerEnvSchema, {});
    expect(apiEnv.API_PORT).toBe(3001);
    expect(apiEnv.NODE_ENV).toBe("development");

    const gameEnv = validateEnv(GameServerEnvSchema, { GAME_PORT: "3000" });
    expect(gameEnv.GAME_PORT).toBe(3000);
  });

  it("throws a clear error on invalid env", () => {
    expect(() => validateEnv(ApiServerEnvSchema, { API_PORT: "not-a-port" })).toThrow(
      /Invalid environment configuration/,
    );
  });
});
