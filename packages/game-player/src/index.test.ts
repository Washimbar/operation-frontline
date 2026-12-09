import { DEFAULT_MOVEMENT_CONFIG } from "@frontline/game-config";
import { createBoxAabb } from "@frontline/game-physics";
import { asPlayerId } from "@frontline/shared-types";
import { describe, expect, it } from "vitest";

import {
  type PlayerInputCommand,
  createPlayerState,
  getPlayerEyePosition,
  stepPlayerMovement,
} from "./index.js";

function makeInput(overrides: Partial<PlayerInputCommand> = {}): PlayerInputCommand {
  return {
    seq: 1,
    moveX: 0,
    moveZ: 0,
    yaw: 0,
    pitch: 0,
    jump: false,
    sprint: false,
    crouch: false,
    fire: false,
    aim: false,
    reload: false,
    ...overrides,
  };
}

describe("game-player", () => {
  it("moves faster while sprinting than walking and slower while crouching", () => {
    const dt = 1 / 30;
    const walkPlayer = createPlayerState(asPlayerId("p1"), "alpha", { x: 0, y: 0, z: 0 });
    const sprintPlayer = createPlayerState(asPlayerId("p2"), "alpha", { x: 0, y: 0, z: 0 });
    const crouchPlayer = createPlayerState(asPlayerId("p3"), "alpha", { x: 0, y: 0, z: 0 });

    stepPlayerMovement(walkPlayer, makeInput({ moveZ: 1 }), dt, DEFAULT_MOVEMENT_CONFIG, []);
    stepPlayerMovement(
      sprintPlayer,
      makeInput({ moveZ: 1, sprint: true }),
      dt,
      DEFAULT_MOVEMENT_CONFIG,
      [],
    );
    stepPlayerMovement(
      crouchPlayer,
      makeInput({ moveZ: 1, crouch: true }),
      dt,
      DEFAULT_MOVEMENT_CONFIG,
      [],
    );

    expect(sprintPlayer.position.z).toBeGreaterThan(walkPlayer.position.z);
    expect(walkPlayer.position.z).toBeGreaterThan(crouchPlayer.position.z);
    expect(getPlayerEyePosition(crouchPlayer, DEFAULT_MOVEMENT_CONFIG).y).toBeLessThan(
      getPlayerEyePosition(walkPlayer, DEFAULT_MOVEMENT_CONFIG).y,
    );
  });

  it("jumps and stops at static colliders", () => {
    const player = createPlayerState(asPlayerId("p1"), "alpha", { x: 0, y: 0, z: 0 });
    const wall = createBoxAabb("w", { x: 0, y: 1, z: 1 }, { x: 4, y: 2, z: 1 });
    stepPlayerMovement(
      player,
      makeInput({ moveZ: 1, jump: true }),
      1 / 30,
      DEFAULT_MOVEMENT_CONFIG,
      [wall],
    );
    expect(player.position.y).toBeGreaterThan(0);
    expect(player.position.z).toBeLessThanOrEqual(0.16);
  });
});
