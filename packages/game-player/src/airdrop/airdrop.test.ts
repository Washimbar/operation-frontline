import { describe, expect, it } from "vitest";

import {
  DEFAULT_SOLSTICE_AIRCRAFT_ROUTE,
  evaluateAircraftRoute,
  getRearRampExitPosition,
  resolveAirdropStage,
} from "./AirdropState.js";

describe("AirdropState & AircraftRoute", () => {
  it("evaluates deterministic aircraft route poses and ramp/jump thresholds", () => {
    const start = evaluateAircraftRoute(DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, 0);
    expect(start.position).toEqual({ x: -460, y: 145, z: -460 });
    expect(start.rampOpen).toBe(false);
    expect(start.jumpAllowed).toBe(false);

    const mid = evaluateAircraftRoute(DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, 0.5);
    expect(mid.position.x).toBeCloseTo(0, 3);
    expect(mid.position.z).toBeCloseTo(0, 3);
    expect(mid.rampOpen).toBe(true);
    expect(mid.jumpAllowed).toBe(true);
    expect(mid.forceEject).toBe(false);

    const end = evaluateAircraftRoute(DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, 1);
    expect(end.active).toBe(false);
    expect(end.forceEject).toBe(true);
  });

  it("spawns jumpers behind the open rear cargo ramp and resolves full stage progression", () => {
    const pose = evaluateAircraftRoute(DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, 0.5);
    const exit = getRearRampExitPosition(pose.position, pose.yaw);
    expect(exit.x).toBeLessThan(pose.position.x);
    expect(exit.z).toBeLessThan(pose.position.z);
    expect(exit.y).toBeLessThan(pose.position.y);

    expect(resolveAirdropStage("aircraft", "AIRCRAFT", 0.01)).toBe("AircraftBoarding");
    expect(resolveAirdropStage("aircraft", "AIRCRAFT", 0.03)).toBe("AircraftFlying");
    expect(resolveAirdropStage("aircraft", "AIRCRAFT", 0.06)).toBe("RampOpening");
    expect(resolveAirdropStage("aircraft", "AIRCRAFT", 0.25)).toBe("ReadyToJump");
    expect(
      resolveAirdropStage("freefall", "FREEFALL", 0.28, DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, 0.35),
    ).toBe("Jumping");
    expect(resolveAirdropStage("freefall", "FREEFALL", 0.3)).toBe("Freefall");
    expect(resolveAirdropStage("parachuting", "DEPLOYING", 0.35)).toBe("ParachuteDeploying");
    expect(resolveAirdropStage("parachuting", "INFLATING", 0.4)).toBe("ParachuteInflating");
    expect(resolveAirdropStage("parachuting", "GLIDING", 0.45)).toBe("ParachuteGliding");
    expect(resolveAirdropStage("parachuting", "LANDING", 0.5)).toBe("Landing");
    expect(resolveAirdropStage("ground", "LANDED", 0.6)).toBe("Landed");
  });
});

