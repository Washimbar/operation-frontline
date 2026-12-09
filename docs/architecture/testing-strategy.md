# Testing Strategy

Status: **Proposed (Phase 0)**.

## Test pyramid

| Level       | Tool                                            | Location                                      | Scope                                                                                                                                                                       | Runs in CI                                      |
| ----------- | ----------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Unit        | Vitest                                          | co-located `src/**/*.test.ts` in each package | pure simulation (movement, weapons, combat, game modes), validation schemas, utilities                                                                                      | every PR                                        |
| Integration | Vitest                                          | `apps/*/test/` and `tests/integration/`       | API routes with Fastify `inject` + `mongodb-memory-server` (replica set) + Redis (container in CI); Colyseus rooms via `@colyseus/testing`                                  | every PR                                        |
| Multiplayer | Vitest + simulated clients                      | `tests/multiplayer/`                          | prediction/reconciliation convergence, reconnection, unauthorized message rejection, interest management correctness                                                        | every PR (short), nightly (long)                |
| E2E         | Playwright                                      | `tests/e2e/`                                  | web client boot, engine init (WebGL2 in headless Chromium with SwiftShader), menus, join match against local servers                                                        | every PR (smoke), nightly (full, multi-browser) |
| Security    | Vitest + scripted fuzzers                       | `tests/security/`                             | malformed/oversized messages, replayed tickets, auth abuse, IDOR, rate limits                                                                                               | every PR                                        |
| Performance | custom benchmarks (Vitest bench)                | `tests/performance/`                          | server tick cost per player count, serialization size, client frame timing (Playwright traces)                                                                              | nightly / on demand                             |
| Load        | headless Node bot clients using `@colyseus/sdk` | `tests/load/`                                 | 8 / 16 / 32 / 64 players per room, N rooms per process; measures tick duration, CPU, memory, bandwidth, latency, disconnects; network shaping (latency/loss) where possible | on demand / pre-release                         |

## Principles

- **Simulation is tested without rendering.** Because `game-core`/`game-player`/`game-combat` are pure, almost all gameplay logic is unit-testable in Node with a fixed clock and seeded RNG.
- **Golden-path determinism tests:** feeding the same input sequence to client prediction and server simulation must produce identical state (within float tolerance).
- **No flaky timers:** fake clocks (`test-utils`) for tick loops; real timers only in load tests.
- **Coverage targets (initial):** ≥ 80 % lines for pure simulation packages and API services; coverage is a signal, not a gate, outside those packages.
- **A phase is not complete if any required test fails.** Reports include actual command output summaries.

## Required test inventory (mapped to phases)

| Requirement                                                                 | Phase                        |
| --------------------------------------------------------------------------- | ---------------------------- |
| Engine initialization, scene lifecycle                                      | 2                            |
| Camera switching, movement, collision                                       | 3                            |
| Weapon firing, reloading, ammunition, hit detection, damage, death, respawn | 4 (local), 7 (authoritative) |
| Authentication, database persistence                                        | 5                            |
| Multiplayer synchronization, reconnection, unauthorized message rejection   | 6–7                          |
| Team balancing, match completion                                            | 8                            |
| Load: 32 players                                                            | 11                           |
| Load: 64 players                                                            | 12                           |

## Performance measurement reporting

Every performance result records: commit SHA, hardware (CPU, RAM, GPU), OS, Node/browser version, player/bot count, network profile (latency/jitter/loss), duration, and raw metrics (p50/p95/p99).
