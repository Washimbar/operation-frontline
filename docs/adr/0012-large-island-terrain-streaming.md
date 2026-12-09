# ADR-0012: Large-Island Heightmap Terrain & Chunk Streaming

- Status: Proposed
- Date: 2026-12-10

## Context

A Battle Royale island (e.g. 2 km × 2 km to 4 km × 4 km) with hills, beaches, rivers, roads, and compounds cannot be loaded as a single monolithic high-detail mesh on mobile browsers/WebViews, and the authoritative server needs fast, deterministic ground-height queries without Babylon.js.

## Decision

- Create `packages/game-terrain` (pure TypeScript, L1 simulation) providing deterministic heightmap sampling (`getHeightAt(x, z)`, `getNormalAt(x, z)`), biome/surface queries (land vs. water for swimming), and spatial chunk indexing.
- Both server simulation and client renderer consume the same heightmap/chunk manifest.
- Client (`game-renderer`) streams terrain chunks and compound props around the player using LOD tiers, instanced foliage/rocks, frustum culling, and bounded LRU disposal to stay within mobile memory budgets.

## Consequences

- Server and client agree exactly on terrain elevation and water depth.
- Mobile RAM usage stays bounded as map size grows.
  − Requires a disciplined map/chunk authoring pipeline.
