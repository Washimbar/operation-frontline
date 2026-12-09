import { describe, expect, it } from "vitest";

import { createBoxAabb, moveKinematicCapsule, raycastWorld } from "./index.js";

describe("game-physics", () => {
  it("hits the closest AABB along a ray", () => {
    const boxes = [
      createBoxAabb("far", { x: 0, y: 1, z: 10 }, { x: 2, y: 2, z: 2 }),
      createBoxAabb("near", { x: 0, y: 1, z: 5 }, { x: 2, y: 2, z: 2 }),
    ];
    const hit = raycastWorld(
      { origin: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: 0, z: 1 } },
      boxes,
      50,
    );
    expect(hit?.colliderId).toBe("near");
    expect(hit?.distance).toBeCloseTo(4, 5);
  });

  it("blocks kinematic capsule against walls and lands on top of boxes", () => {
    const wall = createBoxAabb("wall", { x: 0, y: 1, z: 3 }, { x: 4, y: 2, z: 1 });
    const blocked = moveKinematicCapsule({ x: 0, y: 0, z: 2 }, { x: 0, y: 0, z: 2 }, 0.35, 1.8, [
      wall,
    ]);
    expect(blocked.position.z).toBeCloseTo(2.15, 5);

    const landed = moveKinematicCapsule(
      { x: 0, y: 2.2, z: 3 },
      { x: 0, y: -0.5, z: 0 },
      0.35,
      1.8,
      [wall],
    );
    expect(landed.grounded).toBe(true);
    expect(landed.position.y).toBeCloseTo(2, 5);
  });
});
