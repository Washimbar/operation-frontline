import { createOutpostArena } from "@frontline/game-entities";
import { describe, expect, it } from "vitest";

import { PerformanceMonitor, TacticalArenaRenderer, createBabylonEngine } from "./index.js";

describe("game-renderer", () => {
  it("initializes NullEngine, builds tactical arena scene, switches quality, and disposes cleanly", () => {
    const { engine, backend } = createBabylonEngine(null, "medium");
    expect(backend).toBe("null");

    const arena = createOutpostArena();
    const renderer = new TacticalArenaRenderer(engine, arena, "medium");
    expect(renderer.getQualityPreset()).toBe("medium");

    renderer.applyQualityPreset("ultra");
    expect(renderer.getQualityPreset()).toBe("ultra");

    renderer.spawnTracer({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 10 });
    renderer.stepEffects(0.2);

    renderer.dispose();
    engine.dispose();
  });

  it("tracks FPS and frame time", () => {
    const monitor = new PerformanceMonitor();
    monitor.recordFrame(16.67);
    monitor.recordFrame(16.67);
    const snap = monitor.getSnapshot();
    expect(snap.fps).toBe(60);
  });
});
