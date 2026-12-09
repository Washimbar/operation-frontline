import { NullEngine, Scene } from "@babylonjs/core";
import { describe, expect, it } from "vitest";

import {
  AssetManager,
  EMPTY_ASSET_MANIFEST,
  type GameAssetManifest,
  collectManifestUrls,
} from "./assets.js";

describe("AssetManager & manifest", () => {
  it("collects only non-null unique asset URLs from a manifest", () => {
    expect(collectManifestUrls(EMPTY_ASSET_MANIFEST)).toEqual([]);

    const custom: GameAssetManifest = {
      version: "0.2.0",
      characters: { soldier: "/assets/characters/soldier.glb" },
      weapons: { assault_rifle: "/assets/weapons/m41.glb", pistol: null, sniper_rifle: null },
      vehicles: { jeep: "/assets/vehicles/jeep.glb", buggy: null },
      buildings: { concrete: "/assets/maps/bunker.glb", steel: "/assets/maps/bunker.glb" },
      audio: { assault_rifle: "/assets/audio/m41.ogg" },
    };

    expect(collectManifestUrls(custom)).toEqual([
      "/assets/characters/soldier.glb",
      "/assets/weapons/m41.glb",
      "/assets/vehicles/jeep.glb",
      "/assets/maps/bunker.glb",
    ]);
  });

  it("handles empty manifest preload cleanly without network errors", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const manager = new AssetManager(scene);

    let progressCalls = 0;
    await manager.preloadManifest(EMPTY_ASSET_MANIFEST, (p) => {
      progressCalls += 1;
      expect(p).toEqual({ loaded: 0, total: 0 });
    });

    expect(progressCalls).toBe(1);
    expect(manager.getCachedCount()).toBe(0);

    manager.dispose();
    scene.dispose();
    engine.dispose();
  });
});

