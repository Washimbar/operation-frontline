import { describe, expect, it } from "vitest";

import { resolveAnimationState } from "./index.js";

describe("game-animation", () => {
  it("resolves standing, sprinting, crouching, prone, parachute, and dead states", () => {
    expect(
      resolveAnimationState({
        alive: true,
        deploymentState: "ground",
        grounded: true,
        crouching: false,
        prone: false,
        sprinting: false,
        horizontalSpeed: 0,
      }),
    ).toBe("idle");

    expect(
      resolveAnimationState({
        alive: true,
        deploymentState: "ground",
        grounded: true,
        crouching: false,
        prone: false,
        sprinting: true,
        horizontalSpeed: 6.5,
      }),
    ).toBe("sprint");

    expect(
      resolveAnimationState({
        alive: true,
        deploymentState: "ground",
        grounded: true,
        crouching: true,
        prone: false,
        sprinting: false,
        horizontalSpeed: 2,
      }),
    ).toBe("crouch_walk");

    expect(
      resolveAnimationState({
        alive: true,
        deploymentState: "ground",
        grounded: true,
        crouching: false,
        prone: true,
        sprinting: false,
        horizontalSpeed: 0,
      }),
    ).toBe("prone_idle");

    expect(
      resolveAnimationState({
        alive: true,
        deploymentState: "parachuting",
        grounded: false,
        crouching: false,
        prone: false,
        sprinting: false,
        horizontalSpeed: 4,
      }),
    ).toBe("parachute");

    expect(
      resolveAnimationState({
        alive: false,
        deploymentState: "ground",
        grounded: true,
        crouching: false,
        prone: false,
        sprinting: false,
        horizontalSpeed: 0,
      }),
    ).toBe("dead");
  });
});

