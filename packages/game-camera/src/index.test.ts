import { NullEngine, Scene } from "@babylonjs/core";
import { DEFAULT_MOVEMENT_CONFIG } from "@frontline/game-config";
import { createPlayerState } from "@frontline/game-player";
import { asPlayerId } from "@frontline/shared-types";
import { describe, expect, it } from "vitest";

import { CameraManager } from "./index.js";

describe("game-camera", () => {
  it("switches between FPS and TPS without mutating player state", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const player = createPlayerState(asPlayerId("p1"), "alpha", { x: 2, y: 0, z: -5 });
    player.yaw = 0.4;

    const manager = new CameraManager({
      scene,
      getPlayer: () => player,
      getMovementConfig: () => DEFAULT_MOVEMENT_CONFIG,
      getWorldColliders: () => [],
      getRecoilPitchRad: () => 0,
      getAdsFovRad: () => 0.9,
    });

    expect(manager.getMode()).toBe("fps");
    manager.update(0.016);
    expect(manager.toggleMode()).toBe("tps");
    manager.update(0.016);

    expect(player.position).toEqual({ x: 2, y: 0, z: -5 });
    expect(player.yaw).toBe(0.4);

    scene.dispose();
    engine.dispose();
  });
});
