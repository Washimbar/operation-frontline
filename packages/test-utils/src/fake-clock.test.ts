import { describe, expect, it } from "vitest";

import { FakeClock, createTestRng } from "./index.js";

describe("test-utils", () => {
  it("advances fake clock deterministically", () => {
    const clock = new FakeClock(1000);
    expect(clock.now()).toBe(1000);
    expect(clock.advance(50)).toBe(1050);
    expect(() => clock.advance(-1)).toThrow(RangeError);
  });

  it("creates a deterministic test RNG", () => {
    expect(createTestRng(7).nextFloat()).toBe(createTestRng(7).nextFloat());
  });
});
