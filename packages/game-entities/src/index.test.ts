import { describe, expect, it } from "vitest";

import { createOutpostArena } from "./index.js";

describe("game-entities", () => {
  it("builds Outpost Sector 7 with matching colliders and bot spawns", () => {
    const arena = createOutpostArena();
    expect(arena.colliders.length).toBe(arena.blocks.length);
    expect(arena.botSpawns.length).toBeGreaterThanOrEqual(4);
  });
});
