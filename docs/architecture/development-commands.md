# Development Commands

Status: **Active (Phase 1)**.

## Prerequisites

- Node.js 24 LTS
- pnpm (version pinned via the root `packageManager` field; enable with `corepack enable`)
- Docker Desktop / Docker Engine (for MongoDB, Redis and container builds)

## Root scripts (Turborepo-orchestrated)

| Command                                    | Purpose                                                      |
| ------------------------------------------ | ------------------------------------------------------------ |
| `pnpm install`                             | Install all workspace dependencies                           |
| `pnpm dev`                                 | Run web-client, api-server and game-server in watch mode     |
| `pnpm build`                               | Build all packages and apps (cached by Turborepo)            |
| `pnpm lint`                                | ESLint across the workspace (includes import-boundary rules) |
| `pnpm format` / `pnpm format:check`        | Prettier write / check                                       |
| `pnpm typecheck`                           | `tsc --noEmit` per workspace (project references)            |
| `pnpm test`                                | Vitest unit + integration tests                              |
| `pnpm test:e2e`                            | Playwright tests                                             |
| `pnpm verify`                              | lint + typecheck + test + build (what CI runs)               |
| `pnpm infra:up` / `pnpm infra:down`        | `docker compose` for MongoDB (replica set) + Redis           |
| `pnpm --filter @frontline/<name> <script>` | Run a script in one workspace                                |

## Conventions

- Workspace package scope: `@frontline/*` (e.g. `@frontline/game-core`).
- Conventional Commits (`feat(game-core): ...`), enforced by commitlint in CI (Phase 1 proposal).
- Branches: `main` protected; feature branches `feat/...`, `fix/...`, `chore/...`.
