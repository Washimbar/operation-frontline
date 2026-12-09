import { describe, expect, it } from "vitest";

import { FixedTimestepLoop } from "./fixed-timestep.js";

describe("FixedTimestepLoop", () => {
  it("executes deterministic fixed steps and exposes interpolation alpha", () => {
    const loop = new FixedTimestepLoop({ tickRateHz: 20, maxFrameDeltaSeconds: 0.25 });
    const ticks: number[] = [];

    const first = loop.advance(0.125, (_dt, tick) => {
      ticks.push(tick);
    });

    expect(first.stepsExecuted).toBe(2);
    expect(first.currentTick).toBe(2);
    expect(first.alpha).toBeCloseTo(0.5, 6);
    expect(ticks).toEqual([1, 2]);
  });

  it("clamps large frame deltas to prevent spiral of death", () => {
    const loop = new FixedTimestepLoop({ tickRateHz: 30, maxFrameDeltaSeconds: 0.1 });
    const result = loop.advance(5.0, () => {
      // no-op
    });
    expect(result.stepsExecuted).toBe(3);
  });

  it("rejects invalid options and negative deltas", () => {
    expect(() => new FixedTimestepLoop({ tickRateHz: 0, maxFrameDeltaSeconds: 0.1 })).toThrow(
      RangeError,
    );
    const loop = new FixedTimestepLoop({ tickRateHz: 30, maxFrameDeltaSeconds: 0.1 });
    expect(() => loop.advance(-0.01, () => undefined)).toThrow(RangeError);
  });
});
