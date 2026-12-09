import { describe, expect, it } from "vitest";

import { IslandTerrain } from "./index.js";

describe("game-terrain", () => {
  it("provides deterministic elevation above water inland and below water past coast", () => {
    const terrain = new IslandTerrain();
    const centerA = terrain.getHeightAt(0, 0);
    const centerB = terrain.getHeightAt(0, 0);
    expect(centerA).toBe(centerB);
    expect(centerA).toBeGreaterThan(0.5);
    expect(terrain.isWater(0, 0)).toBe(false);

    expect(terrain.isWater(145, 0)).toBe(true);
    expect(terrain.getBiomeAt(145, 0)).toBe("water");
  });

  it("maps world coordinates to spatial chunks", () => {
    const terrain = new IslandTerrain();
    expect(terrain.getChunkCoord(10, -5)).toEqual({ cx: 0, cz: -1 });
  });
});

