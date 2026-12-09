import { describe, expect, it } from "vitest";

import {
  VEC3_ZERO,
  vec3,
  vec3Add,
  vec3Cross,
  vec3Distance,
  vec3Dot,
  vec3Length,
  vec3Lerp,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "./vec3.js";

describe("vec3", () => {
  it("supports basic arithmetic", () => {
    const a = vec3(1, 2, 3);
    const b = vec3(4, -2, 1);
    expect(vec3Add(a, b)).toEqual({ x: 5, y: 0, z: 4 });
    expect(vec3Sub(a, b)).toEqual({ x: -3, y: 4, z: 2 });
    expect(vec3Scale(a, 2)).toEqual({ x: 2, y: 4, z: 6 });
  });

  it("computes length, distance, normalization, dot, cross, and lerp", () => {
    expect(vec3Length(vec3(3, 4, 0))).toBe(5);
    expect(vec3Distance(vec3(0, 0, 0), vec3(0, 3, 4))).toBe(5);
    expect(vec3Normalize(VEC3_ZERO)).toEqual(VEC3_ZERO);
    expect(vec3Length(vec3Normalize(vec3(3, 4, 0)))).toBeCloseTo(1, 6);
    expect(vec3Dot(vec3(1, 0, 0), vec3(0, 1, 0))).toBe(0);
    expect(vec3Cross(vec3(1, 0, 0), vec3(0, 1, 0))).toEqual({ x: 0, y: 0, z: 1 });
    expect(vec3Lerp(vec3(0, 0, 0), vec3(10, 20, 30), 0.5)).toEqual({ x: 5, y: 10, z: 15 });
  });
});
