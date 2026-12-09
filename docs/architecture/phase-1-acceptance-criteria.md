# Phase 1 — Acceptance Criteria (Monorepo Foundation & Development Infrastructure)

Status: **Proposed (Phase 0)** — scope requires approval before implementation.

## Scope

In scope:

1. Root workspace: `package.json` (`packageManager`, `engines`), `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json` (strict), `.editorconfig`, `.gitignore`, `.nvmrc`, `.env.example`.
2. Tooling: ESLint 10 flat config with `typescript-eslint` (type-aware), import-boundary rules per layer, Prettier, Vitest workspace config, Playwright config, commitlint.
3. Initial workspaces **with real, tested code** (no empty modules):
   - `packages/shared-types` — branded IDs, `TeamId`, `GameModeId`, `WeaponCategory`.
   - `packages/game-config` — `WeaponConfig` type + assault rifle / pistol / sniper defaults, movement & tick config.
   - `packages/shared-validation` — Zod schemas validating `game-config` objects and env config.
   - `packages/game-core` — fixed-timestep accumulator, minimal `Vec3` math, typed event bus, seeded RNG, `GameMode` interface (no implementations yet).
   - `packages/test-utils` — fake clock helper.
   - `apps/web-client` — Vite + React 19 shell that renders a placeholder screen (no Babylon yet), with a Playwright smoke test.
   - `apps/api-server` — Fastify 5 app with Zod-validated env config, `GET /health` (liveness) and `GET /ready`, pino logging, graceful shutdown, `inject` tests. No database yet.
   - `apps/game-server` — Colyseus 0.18 server boot with health endpoint and graceful shutdown; no gameplay room yet (or a trivial echo room used only by a connection test).
4. Infrastructure: `infrastructure/docker/` Dockerfiles (api-server, game-server), `docker-compose.dev.yml` with MongoDB single-node replica set + Redis (services only, not used by code until Phase 5).
5. CI: `.github/workflows/ci.yml` — install (frozen lockfile), format check, lint, typecheck, test, build, Playwright smoke, Docker image build (no push).
6. Governance files: `LICENSE` (Apache-2.0), `NOTICE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `GOVERNANCE.md`, `CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`, `ASSET_LICENSES.md`, issue templates, PR template; docs licensed CC BY 4.0 (stated in `docs/README` / LICENSE notes).
7. Update `README.md` with setup instructions.

Out of scope: Babylon.js scene, gameplay, database models, authentication, multiplayer rooms, desktop/mobile shells.

## Acceptance criteria

| #    | Criterion                                                                                                                | Verification                              |
| ---- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| AC1  | `pnpm install --frozen-lockfile` succeeds on Node 24 from a clean clone                                                  | CI + local                                |
| AC2  | `pnpm lint` passes with zero errors; a deliberate forbidden import (e.g. `@babylonjs/core` in `game-core`) fails lint    | CI + boundary test fixture                |
| AC3  | `pnpm typecheck` passes in strict mode (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)              | CI                                        |
| AC4  | `pnpm test` passes; unit tests exist for fixed-step accumulator, event bus, RNG, Vec3, config validation, env validation | CI output                                 |
| AC5  | `pnpm build` produces artifacts for all workspaces; second run is a Turborepo cache hit                                  | local log                                 |
| AC6  | API server: `GET /health` → 200, invalid env → process exits with clear error, `SIGTERM` closes gracefully (tested)      | Vitest                                    |
| AC7  | Game server boots, exposes health, shuts down gracefully (tested)                                                        | Vitest                                    |
| AC8  | Web client builds and a Playwright smoke test loads the page in Chromium                                                 | CI                                        |
| AC9  | Docker images for api-server and game-server build in CI; compose file validates (`docker compose config`)               | CI (local blocked until Docker installed) |
| AC10 | GitHub Actions workflow runs all of the above on PRs and is green                                                        | GitHub                                    |
| AC11 | All dependencies are MIT/Apache-2.0/compatible and listed in `THIRD_PARTY_NOTICES.md`; license check script passes       | CI                                        |
| AC12 | Governance and license files present; README documents setup                                                             | review                                    |

## Definition of done

All ACs met (or explicitly marked blocked with reason, e.g. AC9 locally without Docker), completion report delivered in the standard A–R format, and explicit approval received before Phase 2.
