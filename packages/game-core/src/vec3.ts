import type { Vec3Like } from "@frontline/shared-types";

export const VEC3_ZERO: Vec3Like = Object.freeze({ x: 0, y: 0, z: 0 });
export const VEC3_UP: Vec3Like = Object.freeze({ x: 0, y: 1, z: 0 });

export function vec3(x: number, y: number, z: number): Vec3Like {
  return { x, y, z };
}

export function vec3Add(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vec3Sub(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vec3Scale(v: Vec3Like, scalar: number): Vec3Like {
  return { x: v.x * scalar, y: v.y * scalar, z: v.z * scalar };
}

export function vec3LengthSq(v: Vec3Like): number {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

export function vec3Length(v: Vec3Like): number {
  return Math.sqrt(vec3LengthSq(v));
}

export function vec3Normalize(v: Vec3Like): Vec3Like {
  const len = vec3Length(v);
  if (len === 0) {
    return VEC3_ZERO;
  }
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function vec3Dot(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vec3Cross(a: Vec3Like, b: Vec3Like): Vec3Like {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vec3Distance(a: Vec3Like, b: Vec3Like): number {
  return vec3Length(vec3Sub(a, b));
}

export function vec3Lerp(a: Vec3Like, b: Vec3Like, t: number): Vec3Like {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}
