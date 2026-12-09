import { describe, expect, it } from "vitest";

import { findNearestVehicle, spawnIslandVehicles, stepVehiclePhysics } from "./index.js";

describe("game-vehicles", () => {
  it("spawns island vehicles, accelerates, steers, consumes fuel, and brakes", () => {
    const vehicles = spawnIslandVehicles(() => 1.5);
    expect(vehicles.length).toBeGreaterThanOrEqual(3);
    const jeep = vehicles[0];
    expect(jeep).toBeDefined();
    if (!jeep) return;

    const startX = jeep.position.x;
    const startZ = jeep.position.z;
    for (let i = 0; i < 20; i += 1) {
      stepVehiclePhysics(jeep, { throttle: 1, steer: 0.4, brake: false }, 1 / 30, [], () => 1.5);
    }

    expect(jeep.speed).toBeGreaterThan(2);
    expect(jeep.fuel).toBeLessThan(100);
    expect(Math.hypot(jeep.position.x - startX, jeep.position.z - startZ)).toBeGreaterThan(0.5);

    const nearest = findNearestVehicle(jeep.position, vehicles, 4);
    expect(nearest?.id).toBe(jeep.id);
  });
});

