import { describe, expect, it } from "vitest";

import {
  IslandTerrain,
  SOLSTICE_ISLAND_CONFIG,
  TerrainChunkManager,
  selectTerrainChunkLod,
} from "./index.js";

describe("game-terrain (Phase 1 — 1.2 km chunked island)", () => {
  it("provides deterministic elevation above water inland and below water past coast", () => {
    const terrainA = new IslandTerrain();
    const terrainB = new IslandTerrain();
    expect(terrainA.getHeightAt(0, 0)).toBe(terrainB.getHeightAt(0, 0));
    expect(terrainA.getHeightAt(125, -210)).toBe(terrainB.getHeightAt(125, -210));
    expect(terrainA.getHeightAt(0, 0)).toBeGreaterThan(2.0);
    expect(terrainA.isWater(0, 0)).toBe(false);

    const oceanEdge = terrainA.config.halfExtent - 10;
    expect(terrainA.isWater(oceanEdge, 0)).toBe(true);
    expect(terrainA.getBiomeAt(oceanEdge, 0)).toBe("water");
  });

  it("changes terrain deterministically when given a different seed", () => {
    const a = new IslandTerrain({ ...SOLSTICE_ISLAND_CONFIG, seed: 1001 });
    const b = new IslandTerrain({ ...SOLSTICE_ISLAND_CONFIG, seed: 2002 });
    expect(a.getHeightAt(185, 110)).not.toBe(b.getHeightAt(185, 110));
  });

  it("maintains seamless elevation continuity across 256m chunk boundaries", () => {
    const terrain = new IslandTerrain();
    const eps = 1e-4;
    for (const sample of [-256, 0, 256]) {
      const left = terrain.getHeightAt(sample - eps, 80);
      const right = terrain.getHeightAt(sample + eps, 80);
      expect(Math.abs(left - right)).toBeLessThan(0.01);
    }
  });

  it("maps world coordinates to 256m chunks and streams/updates LODs via TerrainChunkManager", () => {
    const terrain = new IslandTerrain();
    expect(terrain.getChunkCoord(10, -5)).toEqual({ cx: 0, cz: -1 });
    expect(terrain.getChunkCoord(300, 300)).toEqual({ cx: 1, cz: 1 });

    expect(selectTerrainChunkLod(120)).toBe(0);
    expect(selectTerrainChunkLod(450)).toBe(1);
    expect(selectTerrainChunkLod(800)).toBe(2);
    expect(selectTerrainChunkLod(1500)).toBeNull();

    const manager = new TerrainChunkManager(terrain.config);
    expect(manager.getTotalChunkCount()).toBeGreaterThanOrEqual(25);

    const first = manager.update(0, 0);
    expect(first.toLoad.length).toBeGreaterThan(0);
    expect(first.active.some((c) => c.lod === 0)).toBe(true);

    const moved = manager.update(550, 550);
    expect(moved.toUpdateLod.length + moved.toLoad.length + moved.toUnload.length).toBeGreaterThan(
      0,
    );
  });
});
