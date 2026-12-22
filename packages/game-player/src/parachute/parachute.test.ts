import { describe, expect, it } from "vitest";

import { stepParachutePhysics } from "./ParachutePhysics.js";
import { createInitialParachuteState } from "./ParachuteState.js";

describe("ParachutePhysics", () => {
  it("transitions smoothly through freefall -> deploying -> inflating -> gliding -> landing", () => {
    const flight = createInitialParachuteState();
    flight.phase = "FREEFALL";
    let pos = { x: 0, y: 120, z: 0 };
    let vel = { x: 0, y: -12, z: 0 };

    // 1. Freefall accelerates downward
    const f1 = stepParachutePhysics(
      pos,
      vel,
      flight,
      { moveX: 0, moveZ: 0, yaw: 0, deployRequested: false, dive: false },
      0.5,
      () => 0,
    );
    expect(flight.phase).toBe("FREEFALL");
    expect(f1.velocity.y).toBeLessThan(-18);
    pos = f1.position;
    vel = f1.velocity;

    // 2. Manual Space deploy starts DEPLOYING stage
    const d1 = stepParachutePhysics(
      pos,
      vel,
      flight,
      { moveX: 0, moveZ: 1, yaw: 0, deployRequested: true, dive: false },
      0.1,
      () => 0,
    );
    expect(d1.justDeployed).toBe(true);
    expect(flight.phase).toBe("DEPLOYING");
    pos = d1.position;
    vel = d1.velocity;

    // 3. Advance through deployment + inflation into stable GLIDING
    const seenPhases = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const step = stepParachutePhysics(
        pos,
        vel,
        flight,
        { moveX: 0.5, moveZ: 1, yaw: 0, deployRequested: false, dive: false },
        0.1,
        () => 0,
      );
      pos = step.position;
      vel = step.velocity;
      seenPhases.add(flight.phase);
      if (seenPhases.has("GLIDING")) {
        break;
      }
    }
    expect(seenPhases.has("INFLATING")).toBe(true);
    expect(seenPhases.has("GLIDING")).toBe(true);
    expect(flight.inflation).toBe(1);
    expect(Math.abs(vel.y)).toBeLessThan(8);
    expect(flight.bankRad).toBeLessThan(0); // banking into right turn

    // 4. Touchdown triggers LANDED cleanly
    const landed = stepParachutePhysics(
      { x: pos.x, y: 0.2, z: pos.z },
      vel,
      flight,
      { moveX: 0, moveZ: -1, yaw: 0, deployRequested: false, dive: false },
      0.2,
      () => 0,
    );
    expect(landed.justLanded).toBe(true);
    expect(landed.grounded).toBe(true);
    expect(landed.deploymentState).toBe("ground");
    expect(flight.phase).toBe("LANDED");
  });
});

