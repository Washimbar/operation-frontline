# Operation Frontline — System Architecture

Status: **Proposed (Phase 0)** — awaiting maintainer approval.
Last updated: 2026-12-10

This document is the top-level architecture reference. Detailed designs live in:

| Topic                               | Document                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------- |
| Technology versions & compatibility | [technology-compatibility.md](./technology-compatibility.md)                           |
| Multiplayer / networking            | [../networking/multiplayer-architecture.md](../networking/multiplayer-architecture.md) |
| Database (MongoDB + Redis)          | [../database/database-architecture.md](../database/database-architecture.md)           |
| Security & anti-cheat               | [../security/security-architecture.md](../security/security-architecture.md)           |
| Testing strategy                    | [testing-strategy.md](./testing-strategy.md)                                           |
| Development commands                | [development-commands.md](./development-commands.md)                                   |
| Phase 1 acceptance criteria         | [phase-1-acceptance-criteria.md](./phase-1-acceptance-criteria.md)                     |
| Architecture Decision Records       | [../adr/](../adr/)                                                                     |

---

## 1. System context

```mermaid
flowchart LR
  subgraph Clients
    W["Web client (React + Babylon.js)"]
    D["Desktop (Electron shell)"]
    M["Mobile (Capacitor shell)"]
    A["Admin panel (React)"]
  end
  subgraph Backend
    API["api-server (Fastify, REST /api/v1)"]
    GS["game-server x N (Colyseus rooms, 30 Hz sim)"]
  end
  MDB[("MongoDB replica set")]
  R[("Redis")]
  W & D & M -- "HTTPS REST" --> API
  W & D & M -- "WSS (Colyseus)" --> GS
  A -- "HTTPS REST (admin role)" --> API
  API --> MDB
  API --> R
  GS -- "presence / room driver / rate limits" --> R
  GS -- "match results (internal, idempotent)" --> API
```

Key properties:

- **Desktop and mobile shells wrap the same web client build.** Gameplay code exists once; shells provide platform adapters only.
- **The game server never talks to MongoDB.** It reports durable results to the API server through an authenticated, idempotent internal endpoint (see [ADR-0007](../adr/0007-game-server-persistence-boundary.md)). This keeps database latency out of the simulation tick.
- **Redis is coordination only** (presence, room allocation, matchmaking queues, rate limits, short-lived cache). It is never the authority for combat state.

## 2. Layered package architecture

Packages are split by _runtime dependency_, not by feature buzzword. The most important rule: **simulation packages are pure TypeScript and must not import Babylon.js, React, DOM APIs, Colyseus, Mongoose or Node built-ins.** They run identically in the browser (prediction) and in Node (authority).

```mermaid
flowchart TD
  subgraph L0["L0 — Foundations (pure)"]
    ST[shared-types]
    GC[game-config]
    SV[shared-validation]
  end
  subgraph L1["L1 — Simulation (pure, deterministic-ish, fixed step)"]
    CORE[game-core]
    PHY[game-physics]
    ENT[game-entities]
    PL[game-player]
    WP[game-weapons]
    CB[game-combat]
  end
  subgraph L2["L2 — Protocol & networking"]
    PR[game-protocol]
    NET[game-network]
  end
  subgraph L3["L3 — Presentation (browser only)"]
    REN[game-renderer]
    CAM[game-camera]
    ANI[game-animation]
    AUD[game-audio]
    UI[ui-components]
  end
  subgraph Apps
    WEB[web-client]
    GSV[game-server]
    APIS[api-server]
    ADM[admin-panel]
    DSK[desktop-client]
    MOB[mobile-client]
  end
  L0 --> L1 --> L2
  L1 --> L3
  L2 --> WEB
  L3 --> WEB
  L1 & PR --> GSV
  L0 --> APIS
  UI --> ADM
  WEB --> DSK & MOB
```

### Package responsibilities and allowed dependencies

| Package             | Responsibility                                                                                                                                      | May depend on                                          | Must NOT depend on          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------- |
| `shared-types`      | Branded IDs, enums (Team, GameModeId, WeaponCategory), DTO types shared by API & clients                                                            | —                                                      | anything                    |
| `game-config`       | Typed, versioned gameplay configuration (weapons, movement, modes, maps) + defaults                                                                 | shared-types                                           | runtime libs                |
| `shared-validation` | Zod schemas for **untrusted HTTP input** and config files                                                                                           | shared-types, game-config, zod                         | Babylon, Colyseus, Mongoose |
| `game-core`         | Fixed-timestep loop, minimal vector math, entity registry, system scheduler, event bus, `GameMode` interface, seeded RNG                            | shared-types, game-config                              | Babylon, DOM, Node APIs     |
| `game-physics`      | Kinematic character controller (capsule vs. static colliders), raycasts, broadphase (BVH/grid) used **identically by client prediction and server** | game-core                                              | Babylon, Havok              |
| `game-entities`     | Entity/component definitions (Transform, Health, Armor, Inventory, Team)                                                                            | game-core                                              | Babylon                     |
| `game-player`       | Player input command model, movement state machine (walk/sprint/crouch/jump/dead)                                                                   | game-core, game-physics, game-entities                 | Babylon                     |
| `game-weapons`      | Weapon state machine (fire, reload, switch, ADS, spread, recoil pattern) driven by `WeaponConfig`                                                   | game-core, game-config                                 | Babylon                     |
| `game-combat`       | Hitscan resolution, damage/armor model, death/respawn rules, kill events, lag-compensation history                                                  | game-core, game-physics, game-weapons, game-entities   | Babylon                     |
| `game-protocol`     | Message type IDs, input command encoding, Colyseus `Schema` state classes, protocol version                                                         | shared-types, `@colyseus/schema`                       | Babylon, Node APIs          |
| `game-network`      | Client side: Colyseus SDK wrapper, prediction buffer, reconciliation, interpolation buffer, clock sync, diagnostics                                 | game-protocol, game-player, game-core, `@colyseus/sdk` | Babylon, React              |
| `game-renderer`     | Babylon engine bootstrap (WebGPU→WebGL2 fallback), scene lifecycle, lighting, materials, asset loading, quality presets, Havok (cosmetic physics)   | game-core, game-config, `@babylonjs/*`                 | React, Colyseus             |
| `game-camera`       | `CameraController` interface, FPS & TPS controllers, transitions                                                                                    | game-renderer                                          | React                       |
| `game-animation`    | Skeletal animation state graphs driven by player state                                                                                              | game-renderer, game-player                             | React                       |
| `game-audio`        | Spatial audio, sound banks                                                                                                                          | game-renderer                                          | React                       |
| `ui-components`     | React components & design tokens shared by web-client and admin-panel                                                                               | react                                                  | Babylon                     |
| `test-utils`        | Fixtures, fake clocks, simulated clients, Mongo memory server helpers                                                                               | any (dev only)                                         | — (never a prod dependency) |

The rules will be enforced in Phase 1 with ESLint `no-restricted-imports` per package plus a dependency-graph check in CI (see [ADR-0003](../adr/0003-pure-simulation-packages.md)).

### Incremental creation

The full repository tree in the master prompt is the _target_. Packages are created only when a phase gives them real code (e.g. `game-audio` is not created in Phase 1). Proposed creation schedule:

| Phase | New workspaces                                                                                                                                                                            |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | root tooling, `shared-types`, `game-config`, `shared-validation`, `game-core`, `test-utils`, `apps/web-client` (shell), `apps/api-server` (health only), `apps/game-server` (health only) |
| 2     | `game-renderer`                                                                                                                                                                           |
| 3     | `game-physics`, `game-entities`, `game-player`, `game-camera`, `game-animation` (basic)                                                                                                   |
| 4     | `game-weapons`, `game-combat`, `game-audio` (basic)                                                                                                                                       |
| 5     | API modules, Mongo/Redis infra                                                                                                                                                            |
| 6     | `game-protocol`, `game-network`                                                                                                                                                           |
| 9     | `ui-components`, `apps/admin-panel`                                                                                                                                                       |
| 10    | `apps/desktop-client`, `apps/mobile-client`                                                                                                                                               |

## 3. Client runtime architecture (React ↔ Babylon boundary)

```mermaid
flowchart LR
  subgraph React["React (UI thread, low frequency)"]
    Screens["Screens: menus, lobby, settings"]
    HUD["HUD / scoreboard"]
  end
  subgraph Facade["GameClient facade (plain TS)"]
    CMD["Commands: start(), pause(), setCamera(), applySettings()"]
    STORE["Observable UI store (throttled 10-20 Hz)"]
  end
  subgraph Engine["Engine runtime (per frame)"]
    LOOP["Fixed-step sim loop (prediction)"]
    NETC["game-network"]
    RENDER["game-renderer + camera + animation + audio"]
    INPUT["Input adapters (keyboard/mouse, touch, gamepad)"]
  end
  Screens -- commands --> CMD
  HUD -- useSyncExternalStore --> STORE
  CMD --> LOOP
  INPUT --> LOOP
  LOOP <--> NETC
  LOOP --> RENDER
  LOOP -- "snapshot (throttled)" --> STORE
```

- React owns one `<canvas>` host component and never re-renders per frame.
- The `GameClient` facade is the **only** API React sees. It exposes commands and a subscribable, throttled UI state snapshot (ammo, health, score, kill-feed events). No Babylon objects leak into React.
- Input is gathered by platform adapters into an `InputCommand` per simulation tick; the same command feeds local prediction and is sent to the server.
- Camera mode is a presentation concern: switching FPS↔TPS swaps the active `CameraController` and visibility of first-person arms vs. full body — it never touches `game-player` state.

## 4. Simulation model

- **Fixed timestep 30 Hz** (`dt = 33.33 ms`) on server and in client prediction. Rendering runs at display rate and interpolates.
- **Commands in, state out.** Clients send `InputCommand { seq, tick, moveX, moveY, yaw, pitch, buttons }`. The server applies validated commands to its authoritative simulation.
- **Shared code path.** `game-player.applyInput(state, cmd, world, config)` is the exact function used by both prediction and authority, so misprediction only arises from latency/other entities, not from divergent logic.
- **Authoritative movement does not depend on Havok.** Havok (WASM) remains the client physics engine for cosmetic/visual physics (ragdolls, debris, props). Gameplay-relevant collision uses the shared kinematic controller in `game-physics`. Rationale and trade-offs in [ADR-0004](../adr/0004-authoritative-movement-physics.md). **This needs explicit approval.**
- **Game modes** implement a `GameMode` interface in `game-core` (`onPlayerJoin`, `onKill`, `onTick`, `checkEndCondition`, `assignTeam`, `getSpawnPoint`), so Free-For-All / Capture Point can be added without touching the room or simulation core.

## 5. Configuration-driven gameplay

- All tunables (weapons, movement speeds, tick rates, respawn timers, team sizes) live in `game-config` as typed objects with a `version`.
- The server loads config at room creation (defaults, overridable from the `gameConfigs` collection via the API in later phases) and sends the **public subset** to clients for prediction/presentation. The server copy is authoritative for damage, fire rate, ammo.
- Config files are validated with Zod at load time; invalid config fails fast at startup.

## 6. Horizontal scaling model

- `api-server`: stateless; scale horizontally behind a load balancer.
- `game-server`: many independent processes; each hosts multiple rooms. Colyseus `RedisPresence` + `RedisDriver` give cross-process room discovery and seat reservation. Matches never span processes.
- Graceful shutdown: on `SIGTERM` a game-server stops accepting new rooms, lets running matches finish (bounded drain timeout), flushes match results, then exits.
- Scalability claims (32 / 64 players) will only be made with load-test evidence (Phases 11–12).

## 7. Cross-cutting concerns

| Concern          | Approach                                                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Logging          | `pino` structured JSON logs, request/room correlation IDs                                                                                      |
| Metrics          | `prom-client` (`/metrics`): tick duration histogram, rooms, CCU, bytes in/out, message rejects                                                 |
| Tracing          | OpenTelemetry SDK on API server (HTTP + Mongo); game-server traces only around non-tick operations (room lifecycle) to avoid per-tick overhead |
| Config / secrets | Env vars validated with Zod at boot; no secrets in client bundles; `.env.example` only in repo                                                 |
| Errors           | Typed domain errors → RFC 9457 problem+json on the API                                                                                         |
| Versioning       | Conventional Commits, SemVer per app; `protocolVersion` checked on room join                                                                   |
