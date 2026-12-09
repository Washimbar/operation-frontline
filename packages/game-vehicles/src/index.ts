import { vec3Distance } from "@frontline/game-core";
import { type Aabb, moveKinematicCapsule } from "@frontline/game-physics";
import type { PlayerId, Vec3Like } from "@frontline/shared-types";

export type VehicleKind = "jeep" | "buggy";

export interface VehicleState {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly label: string;
  position: Vec3Like;
  yaw: number;
  speed: number;
  readonly maxSpeed: number;
  readonly acceleration: number;
  readonly turnRate: number;
  health: number;
  readonly maxHealth: number;
  fuel: number;
  readonly maxFuel: number;
  driverId: PlayerId | null;
}

export interface VehicleInput {
  readonly throttle: number; // -1..1
  readonly steer: number; // -1..1
  readonly brake: boolean;
}

export function spawnIslandVehicles(getGroundY: (x: number, z: number) => number): VehicleState[] {
  const specs: readonly {
    id: string;
    kind: VehicleKind;
    label: string;
    x: number;
    z: number;
    yaw: number;
  }[] = [
    { id: "veh-jeep-1", kind: "jeep", label: "4x4 Tactical Jeep", x: -12, z: -22, yaw: 0.3 },
    { id: "veh-buggy-1", kind: "buggy", label: "Dune Buggy", x: 26, z: -18, yaw: -0.6 },
    { id: "veh-jeep-2", kind: "jeep", label: "4x4 Tactical Jeep", x: -28, z: 18, yaw: 2.1 },
    { id: "veh-buggy-2", kind: "buggy", label: "Dune Buggy", x: 30, z: 22, yaw: -2.4 },
  ];

  return specs.map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    position: { x: s.x, y: getGroundY(s.x, s.z), z: s.z },
    yaw: s.yaw,
    speed: 0,
    maxSpeed: s.kind === "buggy" ? 24 : 20,
    acceleration: s.kind === "buggy" ? 13 : 10,
    turnRate: s.kind === "buggy" ? 2.1 : 1.7,
    health: s.kind === "jeep" ? 600 : 380,
    maxHealth: s.kind === "jeep" ? 600 : 380,
    fuel: 100,
    maxFuel: 100,
    driverId: null,
  }));
}

export function findNearestVehicle(
  playerPos: Vec3Like,
  vehicles: readonly VehicleState[],
  maxRange = 4.2,
): VehicleState | null {
  let best: VehicleState | null = null;
  let bestDist = maxRange;
  for (const v of vehicles) {
    if (v.health <= 0) continue;
    const dist = vec3Distance(playerPos, v.position);
    if (dist <= bestDist) {
      bestDist = dist;
      best = v;
    }
  }
  return best;
}

export function stepVehiclePhysics(
  vehicle: VehicleState,
  input: VehicleInput,
  dtSeconds: number,
  colliders: readonly Aabb[],
  getGroundY: (x: number, z: number) => number = () => 0,
): void {
  if (vehicle.health <= 0) {
    vehicle.speed = 0;
    return;
  }

  const hasFuel = vehicle.fuel > 0;
  const throttle = hasFuel ? Math.max(-1, Math.min(1, input.throttle)) : 0;
  const steer = Math.max(-1, Math.min(1, input.steer));

  if (input.brake) {
    const brakeDecel = 22 * dtSeconds;
    if (Math.abs(vehicle.speed) <= brakeDecel) {
      vehicle.speed = 0;
    } else {
      vehicle.speed -= Math.sign(vehicle.speed) * brakeDecel;
    }
  } else if (Math.abs(throttle) > 0.05) {
    vehicle.speed += throttle * vehicle.acceleration * dtSeconds;
    vehicle.fuel = Math.max(0, vehicle.fuel - Math.abs(throttle) * 1.15 * dtSeconds);
  } else {
    // Natural rolling drag
    const drag = 5.5 * dtSeconds;
    if (Math.abs(vehicle.speed) <= drag) {
      vehicle.speed = 0;
    } else {
      vehicle.speed -= Math.sign(vehicle.speed) * drag;
    }
  }

  vehicle.speed = Math.max(-vehicle.maxSpeed * 0.45, Math.min(vehicle.maxSpeed, vehicle.speed));

  if (Math.abs(vehicle.speed) > 0.25) {
    const steerScale = Math.min(1, Math.abs(vehicle.speed) / 5);
    const dirSign = vehicle.speed >= 0 ? 1 : -1;
    vehicle.yaw += steer * vehicle.turnRate * steerScale * dirSign * dtSeconds;
  }

  const dx = Math.sin(vehicle.yaw) * vehicle.speed * dtSeconds;
  const dz = Math.cos(vehicle.yaw) * vehicle.speed * dtSeconds;
  const nextFloorY = getGroundY(vehicle.position.x + dx, vehicle.position.z + dz);

  const moved = moveKinematicCapsule(
    vehicle.position,
    { x: dx, y: nextFloorY - vehicle.position.y, z: dz },
    1.35,
    1.7,
    colliders,
    nextFloorY,
  );

  // Dampen speed if blocked by obstacle
  const actualDist = Math.hypot(
    moved.position.x - vehicle.position.x,
    moved.position.z - vehicle.position.z,
  );
  const intendedDist = Math.hypot(dx, dz);
  if (intendedDist > 0.01 && actualDist < intendedDist * 0.4) {
    vehicle.speed *= 0.25;
  }

  vehicle.position = moved.position;
}
