# Operation Frontline

Original open-source cross-platform 3D multiplayer tactical shooter built with Babylon.js, TypeScript, React, Colyseus, Fastify, MongoDB, and Redis.

## Prerequisites

- **Node.js** 24 LTS (`.nvmrc`)
- **pnpm** 10.26.0 (`corepack enable`)
- **Docker** (optional for Phase 1; required from Phase 5 for local MongoDB replica set & Redis)

## Quick Start

```bash
pnpm install
cp .env.example .env
pnpm verify
```

Run apps in development mode:

```bash
pnpm dev
```

## Workspace Scripts

| Command                             | Description                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm dev`                          | Run `web-client`, `api-server`, and `game-server` in watch mode                                  |
| `pnpm build`                        | Build all packages and apps (Turborepo cached)                                                   |
| `pnpm lint`                         | ESLint across the workspace (enforces package layer boundaries)                                  |
| `pnpm format:check`                 | Check formatting with Prettier                                                                   |
| `pnpm typecheck`                    | Strict TypeScript checks across all workspaces                                                   |
| `pnpm test`                         | Run Vitest unit and integration tests                                                            |
| `pnpm test:e2e`                     | Run Playwright browser smoke tests                                                               |
| `pnpm check:licenses`               | Verify all installed dependencies use approved open-source licenses                              |
| `pnpm verify`                       | Full verification suite (`format:check`, `lint`, `typecheck`, `test`, `build`, `check:licenses`) |
| `pnpm infra:up` / `pnpm infra:down` | Start / stop local MongoDB (replica set) and Redis via Docker Compose                            |

## Documentation

- [System Architecture](docs/architecture/README.md)
- [Architecture Decision Records](docs/adr/README.md)
- [Multiplayer Architecture](docs/networking/multiplayer-architecture.md)
- [Database Architecture](docs/database/database-architecture.md)
- [Security Architecture](docs/security/security-architecture.md)
- [Testing Strategy](docs/architecture/testing-strategy.md)

## Licensing

- Source code: [Apache-2.0](LICENSE)
- Documentation (`docs/`): CC BY 4.0
- Game assets: documented individually in [ASSET_LICENSES.md](ASSET_LICENSES.md)
