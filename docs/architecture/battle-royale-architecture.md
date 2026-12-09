# Operation Frontline — Battle Royale Architecture & Migration Plan

Status: **Proposed (Phase 0 — Battle Royale Specification)** · Last updated: 2026-12-10

This document extends [README.md](./README.md) for the **100-player Battle Royale** specification while **preserving 100% of the existing working monorepo** (16 workspaces, 36 passing unit/integration tests, playable 3D tactical arena).

---

## 1. Existing Repository Audit Summary

The repository is **not empty** (3 commits on `main`, latest `884eef3`). It already contains a tested, strictly-layered monorepo:

- **Apps (3):** `apps/web-client` (Vite 8 + React 19 + Babylon.js 9 playable 3D arena), `apps/api-server` (Fastify 5 + Zod + Helmet + CORS), `apps/game-server` (Colyseus 0.18 + WebSocketTransport)
- **Packages (13):** `shared-types`, `game-config`, `shared-validation`, `game-core`, `game-physics`, `game-entities`, `game-player`, `game-weapons`, `game-combat`, `game-renderer`, `game-camera`, `game-audio`, `test-utils`
- **Tooling & Governance:** pnpm 10.26, Turborepo 2.11, TypeScript 6.0.3 (strict), ESLint 10 (enforcing ADR-0003/0007 import boundaries), Prettier, Vitest 5 (36/36 passing), Playwright Chromium (1/1 passing), Dockerfiles + `docker-compose.dev.yml`, GitHub Actions CI, Apache-2.0 `LICENSE`, `NOTICE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `GOVERNANCE.md`, `THIRD_PARTY_NOTICES.md`, `ASSET_LICENSES.md`.

### Reusable vs. Missing for Battle Royale

| Existing Component                                                              | Reuse Status             | Required Battle Royale Extension                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo, CI, lint, Docker, governance                                          | **Reuse as-is**          | Extend ESLint boundary rules to new L1 packages (`game-terrain`, `game-inventory`, `game-loot`, `game-safe-zone`, `game-vehicles`, `game-modes`)                                                                                    |
| `game-core`, `game-physics`, `shared-types`, `game-config`, `shared-validation` | **Reuse & extend**       | Add `prone`, `swimming`, `falling`, `parachuting`, `in_vehicle` states; Solo/Duo/Squad mode IDs; loot/safe-zone/vehicle configs                                                                                                     |
| `game-player`, `game-weapons`, `game-combat`                                    | **Reuse & extend**       | Add prone stance, helmet slot, knockdown/revive state, projectile ballistics (later phase), consumables/grenades                                                                                                                    |
| `game-renderer`, `game-camera`, `game-audio`                                    | **Reuse & extend**       | Add chunked heightmap terrain, LOD/instancing, aircraft/parachute visuals, safe-zone cylinder shader, vehicle rigs, TPP camera anti-peek evaluation                                                                                 |
| `apps/api-server`, `apps/game-server`                                           | **Reuse & extend**       | Add MongoDB/Mongoose modules + Redis + Auth (Phase 5), Colyseus BR rooms + interest management (Phase 6–8)                                                                                                                          |
| **Missing packages**                                                            | **Create incrementally** | `game-terrain`, `game-inventory`, `game-loot`, `game-safe-zone`, `game-vehicles`, `game-modes`, `game-protocol`, `game-network`, `game-animation`, `ui-components`, `apps/desktop-client`, `apps/mobile-client`, `apps/admin-panel` |

## 2. Battle Royale Match Lifecycle State Machine

Explicit server-authoritative states (validated transitions only):

```mermaid
stateDiagram-v2
  [*] --> waiting_lobby
  waiting_lobby --> countdown : minPlayersReached
  countdown --> aircraft_boarding : timerZero
  aircraft_boarding --> deployment : flightStarted
  deployment --> active_combat : allLandedOrForcedEject
  active_combat --> match_ending : oneSquadOrPlayerRemaining
  match_ending --> completed : resultsPersisted
  waiting_lobby --> cancelled : timeoutInsufficientPlayers
  completed --> [*]
  cancelled --> [*]
```

Per-player sub-states inside a match: `lobby` → `in_aircraft` → `freefall` → `parachuting` → `active` ⇄ `in_vehicle` → (`knocked` ⇄ `active` in Duo/Squad) → `eliminated` → `spectating`.

## 3. Package Layering (Updated for Battle Royale)

- **L0 Foundations (pure):** `shared-types`, `game-config`, `shared-validation`
- **L1 Simulation (pure TS — zero Babylon/React/Colyseus/Mongoose/DOM/Node imports):**
  - Existing: `game-core`, `game-physics`, `game-entities`, `game-player`, `game-weapons`, `game-combat`
  - New (added in their respective phases): `game-terrain` (heightfield queries & chunk index), `game-inventory`, `game-loot`, `game-safe-zone`, `game-vehicles`, `game-modes`
- **L2 Protocol & Networking:** `game-protocol`, `game-network`
- **L3 Presentation (browser/Babylon/React):** `game-renderer`, `game-camera`, `game-animation`, `game-audio`, `ui-components`

## 4. MongoDB Schema Additions (Battle Royale)

Extends [database-architecture.md](../database/database-architecture.md) without breaking existing collections:

- `matches`: add `winnerPlayerId` (for Solo), `maxPlayers` (up to 100), `startTime`, `endTime`.
- `matchPlayers`: add `squadId`, `placement` (1..100), `eliminatedAt`; compound index `{ matchId: 1, placement: 1 }`.
- `gameConfigs`: add `lootConfiguration`, `safeZoneConfiguration`, `vehicleConfiguration`.
- Supporting security collections retained: `refreshTokens`, `auditLogs`, `appeals`, `migrations`.

## 5. 100-Player Scalability Risks & Mitigation Plan

Running 100 players in a single Node.js Colyseus room introduces distinct bottlenecks that **must be measured, never assumed**:

1. **State serialization & bandwidth ($O(N^2)$ trap):** Broadcasting 100 players to 100 clients at 20 Hz = 200,000 entity updates/sec. **Mitigation:** Spatial grid + `@colyseus/schema` v5 `StateView` capping each client's active relevance set to nearby players/vehicles/loot (target ≤ 25–35 active entities per client), tiered update rates (20 Hz close, 5–10 Hz mid, 1 Hz distant/minimap).
2. **Server tick CPU (33.3 ms budget at 30 Hz):** 100 players × kinematic collision + raycasts + vehicles + safe-zone checks. **Mitigation:** Spatial hash grid for broadphase, zero-allocation hot loops, throttled interest recomputation (every 3–5 ticks), 1 game-server process per vCPU, target p99 tick < 15 ms.
3. **WebSocket/TCP head-of-line blocking:** Under mobile 4G/5G packet loss, TCP retransmissions stall state patches. **Mitigation:** Compact quantized snapshots, adaptive client interpolation, and formal transport benchmark (WebSocket vs. WebTransport / WebRTC DataChannels) before claiming 100-player mobile stability (see [ADR-0011](../adr/0011-battle-royale-100-player-scalability.md)).
4. **Loot entity count:** An island with 3,000+ loot items cannot live in a flat replicated array. **Mitigation:** Chunk-indexed static/spawned loot tables streamed per client chunk via delta messages only when entering a chunk.
5. **Mobile WebView memory & GPU limits (Capacitor):** iOS WKWebView and mid-range Android devices cap GPU memory (~512 MB–1 GB) and throttle thermally. **Mitigation:** Chunked terrain/building streaming, aggressive LOD + mesh instancing, KTX2/Basis texture compression, mobile-first Low/Medium presets, and early Phase 15 hardware profiling before locking in Capacitor vs. native shell alternatives.
6. **Voice chat separation:** Real-time squad voice must NOT traverse Colyseus WebSockets; evaluate WebRTC SFU (e.g., LiveKit / mediasoup) separately ([ADR-0013](../adr/0013-voice-chat-separate-infrastructure.md)).

## 6. Incremental Migration Path (Preserving Existing Work)

Because Phases 1–4's core foundation is already implemented and tested in commit `884eef3`:

- **Option A (Recommended — Preserve & Align):** Treat existing commit `884eef3` as a verified baseline for Phases 1–4, run a focused **Phase 1B / Alignment** step only for Battle Royale deltas (update ESLint rules for new BR L1 packages, add `prone` + `PlayerInput` schema alignment + BR config types), and then proceed cleanly through **Phase 5 (Backend & MongoDB)** → **Phase 6 (Colyseus Multiplayer)** → **Phase 7–19**.
- **Option B (Strict Phase-by-Phase Delta):** Walk Phases 1, 2, 3, 4 strictly in order as additive deltas on top of the existing code (no deletion/rewrites): Phase 1 adds BR package lint rules & config types; Phase 2 adds `game-terrain` heightmap prototype; Phase 3 adds `prone` + swimming/falling states; Phase 4 adds helmet/knockdown primitives; then Phase 5+.

Both options preserve every working file and test. Maintainer approval selects Option A or Option B.
