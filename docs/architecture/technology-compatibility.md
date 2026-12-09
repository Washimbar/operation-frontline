# Technology Compatibility & Version Verification

Status: **Proposed (Phase 0)**. Verified against the npm registry on **2026-12-10** (`npm view <pkg> version license engines peerDependencies`).
Versions are re-verified at the start of each phase before installation; exact versions will be pinned through `pnpm-lock.yaml`.

## Local toolchain (audited)

| Tool    | Found             | Required                                               | Status                                                             |
| ------- | ----------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| Node.js | 24.12.0           | `>=24 <25` (Active LTS)                                | OK                                                                 |
| pnpm    | 10.26.0           | pinned via `packageManager`                            | OK (pnpm 12.28.0 is latest — see open decision)                    |
| npm     | 11.6.2            | —                                                      | OK                                                                 |
| git     | 2.46.1            | —                                                      | OK                                                                 |
| Docker  | **not installed** | Docker Engine / Desktop for Mongo, Redis, image builds | **Blocker for local container verification** (CI can still verify) |

## Mandatory stack — latest stable on registry

| Package                                                   | Latest                               | License    | Notes                                                                          |
| --------------------------------------------------------- | ------------------------------------ | ---------- | ------------------------------------------------------------------------------ |
| `@babylonjs/core`, `@babylonjs/loaders`, `@babylonjs/gui` | 9.39.0                               | Apache-2.0 | ES modules, tree-shakable; WebGPU + WebGL2                                     |
| `@babylonjs/havok`                                        | 1.3.14                               | MIT        | WASM; client cosmetic physics                                                  |
| `colyseus` (meta) / `@colyseus/core`                      | 0.18.12 / 0.18.30                    | MIT        | engines `node >= 22`; peer `zod ^4.1.12`, `@colyseus/schema ^5.0.8`            |
| `@colyseus/schema`                                        | 5.0.53                               | MIT        | `StateView` per-client filtering → interest management                         |
| `@colyseus/sdk`                                           | 0.18.10                              | MIT        | **Use this**, not `colyseus.js` (0.16.x, legacy)                               |
| `@colyseus/ws-transport`                                  | 0.18.5                               | MIT        | WebSocket transport                                                            |
| `@colyseus/redis-presence` / `@colyseus/redis-driver`     | 0.18.6 / 0.18.7                      | MIT        | multi-process scaling                                                          |
| `@colyseus/testing`                                       | 0.18.6                               | MIT        | room integration tests                                                         |
| `fastify`                                                 | 5.12.8                               | MIT        | chosen API framework ([ADR-0005](../adr/0005-fastify-over-nestjs.md))          |
| `fastify-type-provider-zod`                               | 7.0.0                                | MIT        | peer `fastify ^5.5`, `zod >=4.1.5`, `@fastify/swagger >=9.5.1`                 |
| `@fastify/swagger`                                        | 9.9.6                                | MIT        | OpenAPI docs                                                                   |
| `mongoose`                                                | 9.13.3                               | MIT        | engines `node >= 20.19`                                                        |
| `ioredis`                                                 | 6.1.1                                | MIT        | Redis client (matches Colyseus Redis packages)                                 |
| `zod`                                                     | 4.6.7                                | MIT        | satisfies Colyseus peer range                                                  |
| `react` / `react-dom`                                     | 19.3.1                               | MIT        |                                                                                |
| `vite` / `@vitejs/plugin-react`                           | 8.4.2 / 6.3.1                        | MIT        | engines `node ^20.19 \|\| >=22.12`                                             |
| `typescript`                                              | **6.0.3 (pinned)** — 7.0.2 is latest | Apache-2.0 | see below                                                                      |
| `turbo`                                                   | 2.11.14                              | MIT        |                                                                                |
| `vitest`                                                  | 5.1.2                                | MIT        | engines `node ^22.12 \|\| ^24`; peer `vite ^6 \|\| ^7 \|\| ^8`                 |
| `@playwright/test`                                        | 1.65.2                               | Apache-2.0 |                                                                                |
| `eslint` / `typescript-eslint`                            | 10.16.0 / 8.75.0                     | MIT        | `typescript-eslint` peer: `typescript >=4.8.4 <6.1.0`                          |
| `prettier`                                                | 3.10.2                               | MIT        |                                                                                |
| `argon2`                                                  | 0.45.2                               | MIT        | Argon2id, prebuilt binaries ([ADR-0008](../adr/0008-authentication-tokens.md)) |
| `jose`                                                    | 6.3.1                                | MIT        | JWT (EdDSA)                                                                    |
| `pino`                                                    | 10.4.0                               | MIT        | logging                                                                        |
| `prom-client`                                             | 15.1.3                               | Apache-2.0 | Prometheus metrics                                                             |
| `@opentelemetry/sdk-node`                                 | 0.302.0                              | Apache-2.0 | 0.x versioning (API stable, SDK experimental packages)                         |
| `mongodb-memory-server`                                   | 12.0.0                               | MIT        | DB integration tests (replica-set mode for transactions)                       |
| `electron` / `electron-builder`                           | 45.7.0 / 26.18.0                     | MIT        | Phase 10 — re-verify then                                                      |
| `@capacitor/core` / `@capacitor/cli`                      | 9.1.1                                | MIT        | Phase 10 — re-verify then                                                      |

All licenses are permissive (MIT / Apache-2.0) and compatible with an Apache-2.0 project. They will be recorded in `THIRD_PARTY_NOTICES.md` in Phase 1 (and regenerated by a license-check script in CI).

## Compatibility findings

1. **TypeScript 7 vs. typescript-eslint.** TypeScript 7.0 (native/Go port) is the registry `latest`, but `typescript-eslint@8.75.0` declares `typescript <6.1.0`. Typed linting is a project requirement, so we **pin TypeScript `~6.0.3`** and revisit when typescript-eslint supports 7.x ([ADR-0002](../adr/0002-toolchain-versions.md)).
2. **Colyseus client package.** `colyseus.js` is stuck at 0.16.x; the 0.18 client is `@colyseus/sdk`. Server and client must share the same `@colyseus/schema` major (5.x).
3. **Colyseus HTTP layer.** `@colyseus/core` 0.18 lists `express` as an _optional_ peer. The game-server will expose only health/metrics endpoints and is a separate process from the Fastify API server, so we do not need to embed Colyseus into Fastify.
4. **Node engine floor.** Strictest constraints: Colyseus `>=22`, Vitest `^22.12 || ^24`. Node 24 LTS satisfies all.
5. **Havok on the server.** `@babylonjs/havok` is WASM and technically loads in Node, but authoritative movement will use the shared kinematic controller instead (see [ADR-0004](../adr/0004-authoritative-movement-physics.md)).
6. **WebGPU.** Babylon 9 supports WebGPU with automatic WebGL2 fallback; WebGPU availability on Safari/iOS and Android WebViews must be detected at runtime, never assumed.
7. **Docker missing locally.** Phase 1 compose files can be authored and validated in GitHub Actions, but cannot be run on this machine until Docker is installed.

## Open decisions for approval

- pnpm **10.26** (installed, proven with Turborepo 2.x) vs. upgrading to **pnpm 12.28**. Recommendation: pin 10.26 for Phase 1, evaluate 12.x in a dedicated chore PR.
- TypeScript pin to 6.0.x (recommended) vs. 7.x without type-aware lint rules.
