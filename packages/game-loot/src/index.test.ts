import { SeededRng } from "@frontline/game-core";
import { describe, expect, it } from "vitest";

import { findNearestLoot, spawnWorldLoot, tryCollectLoot } from "./index.js";

describe("game-loot", () => {
  it("spawns loot on land, enforces pickup range, and prevents double collection", () => {
    const items = spawnWorldLoot(
      new SeededRng(99),
      () => 2,
      () => false,
      10,
      40,
    );
    expect(items.length).toBe(10);
    const first = items[0];
    expect(first).toBeDefined();
    if (!first) return;

    // Out of range fails
    expect(tryCollectLoot({ x: 999, y: 2, z: 999 }, first.id, items, 3)).toBeNull();

    // In range succeeds once
    const nearest = findNearestLoot(first.position, items, 3);
    expect(nearest?.id).toBe(first.id);
    expect(tryCollectLoot(first.position, first.id, items, 3)?.id).toBe(first.id);
    expect(tryCollectLoot(first.position, first.id, items, 3)).toBeNull();
  });
});

