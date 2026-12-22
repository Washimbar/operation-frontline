import type { Vec3Like } from "@frontline/shared-types";

import {
  DEFAULT_PARACHUTE_PHYSICS_CONFIG,
  type ParachuteFlightState,
  type ParachutePhysicsConfig,
} from "./ParachuteState.js";

export interface ParachuteStepInput {
  readonly moveX: number; // -1..1 (A/D)
  readonly moveZ: number; // -1..1 (S brake / W forward)
  readonly yaw: number;
  readonly deployRequested: boolean;
  readonly dive: boolean; // Shift
}

export interface ParachuteStepResult {
  readonly position: Vec3Like;
  readonly velocity: Vec3Like;
  readonly grounded: boolean;
  readonly deploymentState: "freefall" | "parachuting" | "ground";
  readonly justDeployed: boolean;
  readonly justInflated: boolean;
  readonly justLanded: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Pure deterministic aerodynamic parachute simulation shared by client prediction
 * and authoritative server validation.
 */
export function stepParachutePhysics(
  position: Vec3Like,
  velocity: Vec3Like,
  flight: ParachuteFlightState,
  input: ParachuteStepInput,
  dtSeconds: number,
  getGroundY: (x: number, z: number) => number,
  config: ParachutePhysicsConfig = DEFAULT_PARACHUTE_PHYSICS_CONFIG,
): ParachuteStepResult {
  const groundY = getGroundY(position.x, position.z);
  const altitude = Math.max(0, position.y - groundY);
  const ix = clamp(input.moveX, -1, 1);
  const iz = clamp(input.moveZ, -1, 1);

  let justDeployed = false;
  let justInflated = false;
  let justLanded = false;

  if (flight.phase === "AIRCRAFT" || flight.phase === "LANDED") {
    flight.phase = "FREEFALL";
    flight.stageTimer = 0;
    flight.inflation = 0;
  }

  // Trigger manual or safety-altitude deployment from freefall
  if (
    flight.phase === "FREEFALL" &&
    (input.deployRequested || altitude <= config.autoDeployAltitude)
  ) {
    flight.phase = "DEPLOYING";
    flight.stageTimer = 0;
    flight.inflation = 0;
    justDeployed = true;
  }

  // Advance deployment -> inflation -> gliding -> landing flare state machine
  if (flight.phase === "DEPLOYING") {
    flight.stageTimer += dtSeconds;
    if (flight.stageTimer >= config.deployDurationSeconds) {
      flight.phase = "INFLATING";
      flight.stageTimer = 0;
    }
  } else if (flight.phase === "INFLATING") {
    flight.stageTimer += dtSeconds;
    flight.inflation = clamp(flight.stageTimer / config.inflateDurationSeconds, 0, 1);
    if (flight.inflation >= 1) {
      flight.phase = "GLIDING";
      flight.stageTimer = 0;
      justInflated = true;
    }
  } else if (flight.phase === "GLIDING" && altitude <= config.flareAltitude) {
    flight.phase = "LANDING";
    flight.flareActive = true;
  }

  // Compute target vertical descent speed based on aerodynamic state
  let targetFallSpeed: number;
  if (flight.phase === "FREEFALL" || flight.phase === "DEPLOYING") {
    const maxFreefall = input.dive ? config.freefallDiveSpeed : config.freefallTerminalSpeed;
    const currentFall = Math.max(0, -velocity.y);
    targetFallSpeed = Math.min(maxFreefall, currentFall + config.freefallGravity * dtSeconds);
  } else if (flight.phase === "INFLATING") {
    // Smooth aerodynamic canopy braking curve during inflation
    const t = flight.inflation * flight.inflation;
    const freefall = Math.max(config.glideDescentSpeed, -velocity.y);
    targetFallSpeed = freefall * (1 - t) + config.glideDescentSpeed * t;
  } else {
    const braking = iz < -0.25 || flight.phase === "LANDING";
    flight.flareActive = braking;
    if (braking) {
      targetFallSpeed = config.brakeDescentSpeed;
    } else if (input.dive) {
      targetFallSpeed = config.diveDescentSpeed;
    } else {
      targetFallSpeed = config.glideDescentSpeed;
    }
  }

  // Horizontal steering + canopy forward lift + gentle ambient wind
  const forwardX = Math.sin(input.yaw);
  const forwardZ = Math.cos(input.yaw);
  const rightX = Math.cos(input.yaw);
  const rightZ = -Math.sin(input.yaw);

  let horizVx: number;
  let horizVz: number;
  if (flight.phase === "FREEFALL" || flight.phase === "DEPLOYING") {
    const steer = input.dive ? 18 : 13;
    horizVx = (forwardX * iz + rightX * ix) * steer;
    horizVz = (forwardZ * iz + rightZ * ix) * steer;
  } else {
    // Ram-air canopy always has natural forward airspeed, increased by W / reduced by S brake
    const forwardBias = iz < -0.25 ? 0.25 : 0.62 + Math.max(0, iz) * 0.52 + (input.dive ? 0.28 : 0);
    const fwdSpeed = config.glideForwardSpeed * forwardBias;
    const latSpeed = ix * config.glideSteerSpeed;
    horizVx = forwardX * fwdSpeed + rightX * latSpeed + config.wind.x;
    horizVz = forwardZ * fwdSpeed + rightZ * latSpeed + config.wind.z;
  }

  // Smooth aerodynamic banking & pitch response
  const targetBank = -ix * (flight.phase === "FREEFALL" ? 0.35 : 0.28);
  const targetPitch = flight.flareActive ? -0.18 : input.dive ? 0.22 : iz * 0.14;
  const blend = Math.min(1, dtSeconds * 6);
  flight.bankRad += (targetBank - flight.bankRad) * blend;
  flight.pitchRad += (targetPitch - flight.pitchRad) * blend;

  const nx = position.x + horizVx * dtSeconds;
  const nz = position.z + horizVz * dtSeconds;
  const ny = position.y - targetFallSpeed * dtSeconds;
  const nextGround = getGroundY(nx, nz);

  if (ny <= nextGround) {
    flight.phase = "LANDED";
    flight.inflation = 0;
    flight.bankRad = 0;
    flight.pitchRad = 0;
    flight.flareActive = false;
    justLanded = true;
    return {
      position: { x: nx, y: nextGround, z: nz },
      velocity: { x: 0, y: 0, z: 0 },
      grounded: true,
      deploymentState: "ground",
      justDeployed,
      justInflated,
      justLanded,
    };
  }

  return {
    position: { x: nx, y: ny, z: nz },
    velocity: { x: horizVx, y: -targetFallSpeed, z: horizVz },
    grounded: false,
    deploymentState: flight.phase === "FREEFALL" ? "freefall" : "parachuting",
    justDeployed,
    justInflated,
    justLanded,
  };
}
