import { asWeaponId } from "@frontline/shared-types";
import { describe, expect, it } from "vitest";

import { DEFAULT_SIMULATION_CONFIG, DEFAULT_WEAPONS, findWeaponConfig } from "./index.js";

describe("game-config", () => {
  it("provides the three initial weapon categories", () => {
    const categories = DEFAULT_WEAPONS.map((w) => w.category);
    expect(categories).toEqual(["assault_rifle", "pistol", "sniper_rifle"]);
  });

  it("finds weapons by ID", () => {
    const rifle = findWeaponConfig(asWeaponId("ar-m41"));
    expect(rifle?.name).toBe("M41 Tactical Carbine");
    expect(findWeaponConfig(asWeaponId("unknown"))).toBeUndefined();
  });

  it("configures a 30 Hz simulation tick rate", () => {
    expect(DEFAULT_SIMULATION_CONFIG.tickRateHz).toBe(30);
    expect(DEFAULT_SIMULATION_CONFIG.movement.sprintSpeed).toBeGreaterThan(
      DEFAULT_SIMULATION_CONFIG.movement.walkSpeed,
    );
  });
});
