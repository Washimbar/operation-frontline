import { DEFAULT_MOVEMENT_CONFIG } from "@frontline/game-config";
import { createPlayerState, stepPlayerMovement } from "@frontline/game-player";
import type { PlayerSnapshot } from "@frontline/game-protocol";
import { asPlayerId } from "@frontline/shared-types";
import { describe, expect, it } from "vitest";

import { ClientPredictor, RemotePlayerInterpolator } from "./index.js";

function makeSnap(id: string, x: number, z: number, yaw = 0): PlayerSnapshot {
  return {
    id,
    name: id,
    teamId: "solo",
    isBot: false,
    x,
    y: 0,
    z,
    vx: 5,
    vy: 0,
    vz: 0,
    yaw,
    pitch: 0,
    health: 100,
    maxHealth: 100,
    armor: 50,
    maxArmor: 100,
    alive: true,
    grounded: true,
    crouching: false,
    prone: false,
    sprinting: false,
    aiming: false,
    reloading: false,
    weaponIndex: 0,
    weaponCategory: "assault_rifle",
    ammoInMag: 30,
    reserveAmmo: 120,
    kills: 0,
    deaths: 0,
    placement: 0,
    lastProcessedSeq: 0,
    deploymentState: "landed",
    hitFlash: 0,
    medkits: 1,
    energyDrinks: 2,
    boostLevel: 0,
  };
}

describe("game-network", () => {
  it("smoothly interpolates remote player snapshots across render delay", () => {
    const interp = new RemotePlayerInterpolator(100);
    interp.pushSnapshot(makeSnap("p2", 0, 0, 0), 1000);
    interp.pushSnapshot(makeSnap("p2", 10, 0, Math.PI / 2), 1100);

    // At now=1150 ms, renderTime=1050 ms -> exact midpoint
    const sampled = interp.sampleAll(1150);
    expect(sampled).toHaveLength(1);
    expect(sampled[0]?.position.x).toBeCloseTo(5, 3);
    expect(sampled[0]?.yaw).toBeCloseTo(Math.PI / 4, 3);
  });

  it("reconciles predicted player position against authoritative server state", () => {
    const predictor = new ClientPredictor();
    const player = createPlayerState(asPlayerId("p1"), "alpha", { x: 0, y: 0, z: 0 });
    const cmd = {
      seq: 1,
      moveX: 0,
      moveZ: 1,
      yaw: 0,
      pitch: 0,
      jump: false,
      sprint: false,
      crouch: false,
      prone: false,
      fire: false,
      aim: false,
      reload: false,
    };

    const dt = 1 / 30;
    const seq1 = predictor.recordInput(cmd, dt);
    stepPlayerMovement(player, cmd, dt, DEFAULT_MOVEMENT_CONFIG, []);
    predictor.recordInput({ ...cmd, seq: 2 }, dt);
    stepPlayerMovement(player, { ...cmd, seq: 2 }, dt, DEFAULT_MOVEMENT_CONFIG, []);

    // Server confirms seq1 slightly shifted due to lag -> predictor replays seq2 and converges
    predictor.reconcile(player, { x: 0, y: 0, z: 3.5 }, { x: 0, y: 0, z: 0 }, true, seq1, []);
    expect(predictor.getStats().pendingCount).toBe(1);
    expect(predictor.getStats().correctionsApplied).toBe(1);
    expect(player.position.z).toBeGreaterThan(3.0);
  });
});
