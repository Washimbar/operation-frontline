import type { Vec3Like } from "@frontline/shared-types";

import type { DeploymentState } from "../index.js";
import type { ParachutePhase } from "../parachute/ParachuteState.js";

export type AirdropStage =
  | "AircraftBoarding"
  | "AircraftFlying"
  | "RampOpening"
  | "ReadyToJump"
  | "Jumping"
  | "Freefall"
  | "ParachuteDeploying"
  | "ParachuteInflating"
  | "ParachuteGliding"
  | "Landing"
  | "Landed";

export interface AircraftRouteConfig {
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly altitude: number;
  readonly durationSeconds: number;
  readonly rampOpenProgress: number;
  readonly jumpReadyProgress: number;
  readonly forceEjectProgress: number;
}

export interface AircraftPose {
  readonly position: Vec3Like;
  readonly yaw: number;
  readonly progress: number;
  readonly active: boolean;
  readonly rampOpen: boolean;
  readonly jumpAllowed: boolean;
  readonly forceEject: boolean;
}

export const DEFAULT_SOLSTICE_AIRCRAFT_ROUTE: AircraftRouteConfig = {
  startX: -460,
  startZ: -460,
  endX: 460,
  endZ: 460,
  altitude: 145,
  durationSeconds: 32,
  rampOpenProgress: 0.05,
  jumpReadyProgress: 0.08,
  forceEjectProgress: 0.9,
};

/**
 * Deterministically evaluates the transport aircraft position, heading, ramp state,
 * and jump window from normalized flight progress in [0, 1].
 */
export function evaluateAircraftRoute(
  route: AircraftRouteConfig,
  rawProgress: number,
): AircraftPose {
  const progress = Math.max(0, Math.min(1, rawProgress));
  const dx = route.endX - route.startX;
  const dz = route.endZ - route.startZ;
  const yaw = Math.atan2(dx, dz);
  const x = route.startX + dx * progress;
  const z = route.startZ + dz * progress;

  return {
    position: { x, y: route.altitude, z },
    yaw,
    progress,
    active: progress < 1,
    rampOpen: progress >= route.rampOpenProgress,
    jumpAllowed: progress >= route.jumpReadyProgress && progress < 1,
    forceEject: progress >= route.forceEjectProgress,
  };
}

/**
 * Computes the world-space spawn point directly aft of the open C-130 rear cargo ramp.
 */
export function getRearRampExitPosition(aircraftPos: Vec3Like, yaw: number): Vec3Like {
  const forwardX = Math.sin(yaw);
  const forwardZ = Math.cos(yaw);
  return {
    x: aircraftPos.x - forwardX * 13.5,
    y: aircraftPos.y - 2.2,
    z: aircraftPos.z - forwardZ * 13.5,
  };
}

/**
 * Resolves the unified high-level AirdropStage from player deployment state,
 * parachute phase, and aircraft flight progress.
 */
export function resolveAirdropStage(
  deploymentState: DeploymentState,
  parachutePhase: ParachutePhase,
  aircraftProgress: number,
  route: AircraftRouteConfig = DEFAULT_SOLSTICE_AIRCRAFT_ROUTE,
  jumpExitTimerSeconds = 0,
): AirdropStage {
  if (deploymentState === "ground") {
    return "Landed";
  }
  if (deploymentState === "aircraft") {
    if (aircraftProgress < 0.02) return "AircraftBoarding";
    if (aircraftProgress < route.rampOpenProgress) return "AircraftFlying";
    if (aircraftProgress < route.jumpReadyProgress) return "RampOpening";
    return "ReadyToJump";
  }
  if (deploymentState === "freefall") {
    return jumpExitTimerSeconds > 0 ? "Jumping" : "Freefall";
  }
  switch (parachutePhase) {
    case "DEPLOYING":
      return "ParachuteDeploying";
    case "INFLATING":
      return "ParachuteInflating";
    case "LANDING":
      return "Landing";
    case "LANDED":
      return "Landed";
    default:
      return "ParachuteGliding";
  }
}

