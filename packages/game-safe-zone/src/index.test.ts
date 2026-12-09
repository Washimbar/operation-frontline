import { SeededRng } from "@frontline/game-core";
import { describe, expect, it } from "vitest";

import { SafeZoneController } from "./index.js";

describe("game-safe-zone", () => {
  it("transitions deterministically from waiting to shrinking and applies outside checks", () => {
    const zone = new SafeZoneController(100, new SeededRng(42), [
      { targetRadius: 50, waitSeconds: 5, shrinkSeconds: 10, damagePerSecond: 3 },
      { targetRadius: 0, waitSeconds: 2, shrinkSeconds: 5, damagePerSecond: 10 },
    ]);

    expect(zone.getSnapshot().stage).toBe("waiting");
    expect(zone.isInside({ x: 0, z: 0 })).toBe(true);
    expect(zone.isInside({ x: 120, z: 0 })).toBe(false);

    zone.step(5);
    expect(zone.getSnapshot().stage).toBe("shrinking");

    zone.step(5);
    expect(zone.getSnapshot().currentRadius).toBeCloseTo(75, 4);

    zone.step(5);
    expect(zone.getSnapshot().currentRadius).toBeCloseTo(50, 4);
    expect(zone.getSnapshot().phaseIndex).toBe(2);
  });
});

