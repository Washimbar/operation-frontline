import type { MovementConfig } from "@frontline/game-config";
import { type Aabb, moveKinematicCapsule } from "@frontline/game-physics";
import type { PlayerId, TeamId, Vec3Like } from "@frontline/shared-types";

export interface PlayerInputCommand {
  readonly seq: number;
  readonly moveX: number; // -1..1 (right positive)
  readonly moveZ: number; // -1..1 (forward positive)
  readonly yaw: number; // radians
  readonly pitch: number; // radians
  readonly jump: boolean;
  readonly sprint: boolean;
  readonly crouch: boolean;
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
  sprinting: boolean;
  aiming: boolean;
  health: number;
  readonly maxHealth: number;
  armor: number;
  readonly maxArmor: number;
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
    sprinting: false,
    aiming: false,
    health: 100,
    maxHealth: 100,
    armor: 50,
    maxArmor: 50,
    alive: true,
    respawnTimer: 0,
  };
}

export function getPlayerEyePosition(state: PlayerState, config: MovementConfig): Vec3Like {
  const height = state.crouching ? config.crouchHeight : config.standingHeight;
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
): void {
  if (!state.alive) {
    return;
  }

  state.yaw = input.yaw;
  state.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, input.pitch));
  state.crouching = input.crouch;
  state.aiming = input.aim;
  state.sprinting = input.sprint && !input.crouch && !input.aim && input.moveZ > 0.1;

  // Normalize horizontal input
  let ix = Math.max(-1, Math.min(1, input.moveX));
  let iz = Math.max(-1, Math.min(1, input.moveZ));
  const inputLen = Math.hypot(ix, iz);
  if (inputLen > 1) {
    ix /= inputLen;
    iz /= inputLen;
  }

  let speed = config.walkSpeed;
  if (state.crouching) {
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
  if (state.grounded && input.jump && !state.crouching) {
    vy = config.jumpVelocity;
    state.grounded = false;
  } else {
    vy -= config.gravity * dtSeconds;
  }

  const height = state.crouching ? config.crouchHeight : config.standingHeight;
  const result = moveKinematicCapsule(
    state.position,
    { x: vx * dtSeconds, y: vy * dtSeconds, z: vz * dtSeconds },
    config.capsuleRadius,
    height,
    colliders,
  );

  state.position = result.position;
  state.grounded = result.grounded;
  state.velocity = {
    x: vx,
    y: result.grounded && vy < 0 ? 0 : result.hitCeiling && vy > 0 ? 0 : vy,
    z: vz,
  };
}
