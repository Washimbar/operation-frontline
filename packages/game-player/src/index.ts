import type { MovementConfig } from "@frontline/game-config";
import { type Aabb, moveKinematicCapsule } from "@frontline/game-physics";
import type { PlayerId, TeamId, Vec3Like } from "@frontline/shared-types";

import { stepParachutePhysics } from "./parachute/ParachutePhysics.js";
import {
  type ParachuteFlightState,
  createInitialParachuteState,
} from "./parachute/ParachuteState.js";

export {
  DEFAULT_PARACHUTE_PHYSICS_CONFIG,
  type ParachuteFlightState,
  type ParachutePhase,
  type ParachutePhysicsConfig,
  type ParachuteWind,
  createInitialParachuteState,
} from "./parachute/ParachuteState.js";
export {
  type ParachuteStepInput,
  type ParachuteStepResult,
  stepParachutePhysics,
} from "./parachute/ParachutePhysics.js";
export {
  DEFAULT_SOLSTICE_AIRCRAFT_ROUTE,
  type AircraftPose,
  type AircraftRouteConfig,
  type AirdropStage,
  evaluateAircraftRoute,
  getRearRampExitPosition,
  resolveAirdropStage,
} from "./airdrop/AirdropState.js";

export type DeploymentState = "aircraft" | "freefall" | "parachuting" | "ground";

export interface PlayerInputCommand {
  readonly seq: number;
  readonly moveX: number; // -1..1 (right positive)
  readonly moveZ: number; // -1..1 (forward positive)
  readonly yaw: number; // radians
  readonly pitch: number; // radians
  readonly jump: boolean;
  readonly sprint: boolean;
  readonly crouch: boolean;
  readonly prone?: boolean;
  readonly fire: boolean;
  readonly aim: boolean;
  readonly reload: boolean;
}

export interface PlayerState {
  readonly id: PlayerId;
  readonly teamId: TeamId;
  position: Vec3Like;
  velocity: Vec3Like;
  yaw: number;
  pitch: number;
  grounded: boolean;
  crouching: boolean;
  prone: boolean;
  sprinting: boolean;
  aiming: boolean;
  deploymentState: DeploymentState;
  parachute: ParachuteFlightState;
  health: number;
  readonly maxHealth: number;
  armor: number;
  maxArmor: number;
  alive: boolean;
  respawnTimer: number;
}

const MAX_PITCH = (85 * Math.PI) / 180;

export function createPlayerState(
  id: PlayerId,
  teamId: TeamId,
  spawnPosition: Vec3Like,
): PlayerState {
  return {
    id,
    teamId,
    position: { ...spawnPosition },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    grounded: true,
    crouching: false,
    prone: false,
    sprinting: false,
    aiming: false,
    deploymentState: "ground",
    parachute: createInitialParachuteState(),
    health: 100,
    maxHealth: 100,
    armor: 50,
    maxArmor: 50,
    alive: true,
    respawnTimer: 0,
  };
}

export function getPlayerEyePosition(state: PlayerState, config: MovementConfig): Vec3Like {
  const height = state.prone ? 0.56 : state.crouching ? config.crouchHeight : config.standingHeight;
  return {
    x: state.position.x,
    y: state.position.y + height - 0.16,
    z: state.position.z,
  };
}

export function getLookDirection(yaw: number, pitch: number): Vec3Like {
  const cosPitch = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cosPitch,
    y: Math.sin(pitch),
    z: Math.cos(yaw) * cosPitch,
  };
}

export function stepPlayerMovement(
  state: PlayerState,
  input: PlayerInputCommand,
  dtSeconds: number,
  config: MovementConfig,
  colliders: readonly Aabb[],
  getGroundY: (x: number, z: number) => number = () => 0,
): void {
  if (!state.alive) {
    return;
  }

  state.yaw = input.yaw;
  state.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, input.pitch));

  if (state.deploymentState === "aircraft") {
    return;
  }

  // Freefall & Parachute aerodynamic simulation
  if (state.deploymentState === "freefall" || state.deploymentState === "parachuting") {
    const res = stepParachutePhysics(
      state.position,
      state.velocity,
      state.parachute,
      {
        moveX: input.moveX,
        moveZ: input.moveZ,
        yaw: state.yaw,
        deployRequested: input.jump && state.deploymentState === "freefall",
        dive: input.sprint,
      },
      dtSeconds,
      getGroundY,
    );
    state.position = res.position;
    state.velocity = res.velocity;
    state.grounded = res.grounded;
    state.deploymentState = res.deploymentState;
    return;
  }

  state.prone = Boolean(input.prone);
  state.crouching = !state.prone && input.crouch;
  state.aiming = input.aim;
  state.sprinting =
    input.sprint && !state.crouching && !state.prone && !input.aim && input.moveZ > 0.1;

  // Normalize horizontal input
  let ix = Math.max(-1, Math.min(1, input.moveX));
  let iz = Math.max(-1, Math.min(1, input.moveZ));
  const inputLen = Math.hypot(ix, iz);
  if (inputLen > 1) {
    ix /= inputLen;
    iz /= inputLen;
  }

  let speed = config.walkSpeed;
  if (state.prone) {
    speed = 1.45;
  } else if (state.crouching) {
    speed = config.crouchSpeed;
  } else if (state.sprinting) {
    speed = config.sprintSpeed;
  } else if (state.aiming) {
    speed = config.walkSpeed * 0.65;
  }

  // Forward vector in XZ plane from yaw (0 = +Z, PI/2 = +X)
  const forwardX = Math.sin(state.yaw);
  const forwardZ = Math.cos(state.yaw);
  const rightX = Math.cos(state.yaw);
  const rightZ = -Math.sin(state.yaw);

  const vx = (forwardX * iz + rightX * ix) * speed;
  const vz = (forwardZ * iz + rightZ * ix) * speed;

  let vy = state.velocity.y;
  if (state.grounded && input.jump && !state.crouching && !state.prone) {
    vy = config.jumpVelocity;
    state.grounded = false;
  } else {
    vy -= config.gravity * dtSeconds;
  }

  const height = state.prone ? 0.56 : state.crouching ? config.crouchHeight : config.standingHeight;
  const nextFloorY = getGroundY(
    state.position.x + vx * dtSeconds,
    state.position.z + vz * dtSeconds,
  );
  const result = moveKinematicCapsule(
    state.position,
    { x: vx * dtSeconds, y: vy * dtSeconds, z: vz * dtSeconds },
    config.capsuleRadius,
    height,
    colliders,
    nextFloorY,
  );

  state.position = result.position;
  state.grounded = result.grounded;
  state.velocity = {
    x: vx,
    y: result.grounded && vy < 0 ? 0 : result.hitCeiling && vy > 0 ? 0 : vy,
    z: vz,
  };
}
