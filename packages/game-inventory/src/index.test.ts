import { describe, expect, it } from "vitest";

import {
  createInitialInventory,
  getHelmetHeadshotReduction,
  getVestMaxArmor,
  tryAddMedkit,
  tryUseMedkit,
} from "./index.js";

describe("game-inventory", () => {
  it("heals player with medkits and respects capacity", () => {
    const inv = createInitialInventory();
    const player = { health: 40, maxHealth: 100, alive: true };
    expect(tryUseMedkit(inv, player)).toBe(true);
    expect(player.health).toBe(100);
    expect(inv.medkits).toBe(0);
    expect(tryUseMedkit(inv, player)).toBe(false);

    expect(tryAddMedkit(inv, 10)).toBe(true);
    expect(inv.medkits).toBe(inv.maxMedkits);
  });

  it("scales helmet mitigation and vest armor by gear tier", () => {
    expect(getHelmetHeadshotReduction(3)).toBeGreaterThan(getHelmetHeadshotReduction(1));
    expect(getVestMaxArmor(3)).toBe(100);
  });
});

