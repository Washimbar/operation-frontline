import { vec3Add, vec3Scale } from "@frontline/game-core";
import type { Vec3Like } from "@frontline/shared-types";

export interface Aabb {
  readonly id: string;
  readonly min: Vec3Like;
  readonly max: Vec3Like;
}

export interface Ray {
  readonly origin: Vec3Like;
  readonly direction: Vec3Like;
}

export interface RayHit {
  readonly colliderId: string;
  readonly distance: number;
  readonly point: Vec3Like;
  readonly normal: Vec3Like;
}

export interface CapsuleMoveResult {
  readonly position: Vec3Like;
  readonly grounded: boolean;
  readonly hitCeiling: boolean;
}

export function createBoxAabb(id: string, center: Vec3Like, size: Vec3Like): Aabb {
  const hx = size.x * 0.5;
  const hy = size.y * 0.5;
  const hz = size.z * 0.5;
  return {
    id,
    min: { x: center.x - hx, y: center.y - hy, z: center.z - hz },
    max: { x: center.x + hx, y: center.y + hy, z: center.z + hz },
  };
}

export function raycastAabb(ray: Ray, box: Aabb, maxDistance: number): RayHit | null {
  let tMin = 0;
  let tMax = maxDistance;
  let hitAxis: "x" | "y" | "z" = "x";
  let hitSign = 1;

  const axes: readonly ("x" | "y" | "z")[] = ["x", "y", "z"];
  for (const axis of axes) {
    const o = ray.origin[axis];
    const d = ray.direction[axis];
    const minVal = box.min[axis];
    const maxVal = box.max[axis];

    if (Math.abs(d) < 1e-8) {
      if (o < minVal || o > maxVal) {
        return null;
      }
      continue;
    }

    const invD = 1 / d;
    let t1 = (minVal - o) * invD;
    let t2 = (maxVal - o) * invD;
    let sign = -1;

    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }

    if (t1 > tMin) {
      tMin = t1;
      hitAxis = axis;
      hitSign = sign;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return null;
    }
  }

  if (tMin < 0 || tMin > maxDistance) {
    return null;
  }

  const normal: Vec3Like = {
    x: hitAxis === "x" ? hitSign : 0,
    y: hitAxis === "y" ? hitSign : 0,
    z: hitAxis === "z" ? hitSign : 0,
  };

  return {
    colliderId: box.id,
    distance: tMin,
    point: vec3Add(ray.origin, vec3Scale(ray.direction, tMin)),
    normal,
  };
}

export function raycastWorld(
  ray: Ray,
  colliders: readonly Aabb[],
  maxDistance: number,
): RayHit | null {
  let closest: RayHit | null = null;
  for (const box of colliders) {
    const hit = raycastAabb(ray, box, closest ? closest.distance : maxDistance);
    if (hit && (!closest || hit.distance < closest.distance)) {
      closest = hit;
    }
  }
  return closest;
}

function overlapsAabb(
  px: number,
  py: number,
  pz: number,
  radius: number,
  height: number,
  box: Aabb,
): boolean {
  return (
    px + radius > box.min.x &&
    px - radius < box.max.x &&
    py + height > box.min.y &&
    py < box.max.y &&
    pz + radius > box.min.z &&
    pz - radius < box.max.z
  );
}

/**
 * Axis-separated kinematic capsule/cylinder-vs-AABB resolver with substepping
 * to prevent tunneling through thin walls on large deltas.
 * Position is the feet position (bottom center of the character).
 */
export function moveKinematicCapsule(
  position: Vec3Like,
  delta: Vec3Like,
  radius: number,
  height: number,
  colliders: readonly Aabb[],
  floorY = 0,
): CapsuleMoveResult {
  const maxStep = Math.max(0.05, radius * 0.5);
  const maxDelta = Math.max(Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z));
  const steps = Math.max(1, Math.ceil(maxDelta / maxStep));
  const stepDx = delta.x / steps;
  const stepDy = delta.y / steps;
  const stepDz = delta.z / steps;

  let x = position.x;
  let y = position.y;
  let z = position.z;
  let grounded = false;
  let hitCeiling = false;

  for (let s = 0; s < steps; s += 1) {
    // Move X
    x += stepDx;
    for (const box of colliders) {
      if (overlapsAabb(x, y, z, radius, height, box)) {
        if (stepDx > 0) {
          x = box.min.x - radius;
        } else if (stepDx < 0) {
          x = box.max.x + radius;
        }
      }
    }

    // Move Z
    z += stepDz;
    for (const box of colliders) {
      if (overlapsAabb(x, y, z, radius, height, box)) {
        if (stepDz > 0) {
          z = box.min.z - radius;
        } else if (stepDz < 0) {
          z = box.max.z + radius;
        }
      }
    }

    // Move Y
    y += stepDy;
    for (const box of colliders) {
      if (overlapsAabb(x, y, z, radius, height, box)) {
        if (stepDy <= 0) {
          y = box.max.y;
          grounded = true;
        } else {
          y = box.min.y - height;
          hitCeiling = true;
        }
      }
    }

    if (y <= floorY) {
      y = floorY;
      grounded = true;
    }
  }

  return {
    position: { x, y, z },
    grounded,
    hitCeiling,
  };
}
