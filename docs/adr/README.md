# Architecture Decision Records

Format: lightweight MADR (Context → Decision → Consequences → Alternatives). Status values: `Proposed`, `Accepted`, `Superseded by ADR-XXXX`, `Rejected`.

| ADR                                                    | Title                                                                                          | Status   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | -------- |
| [0001](./0001-monorepo-pnpm-turborepo.md)              | Monorepo with pnpm workspaces and Turborepo                                                    | Accepted |
| [0002](./0002-toolchain-versions.md)                   | Toolchain versions (Node 24 LTS, TypeScript 6.0 pin)                                           | Accepted |
| [0003](./0003-pure-simulation-packages.md)             | Pure, renderer-independent simulation packages                                                 | Accepted |
| [0004](./0004-authoritative-movement-physics.md)       | Shared kinematic controller for authoritative movement; Havok for client-side cosmetic physics | Accepted |
| [0005](./0005-fastify-over-nestjs.md)                  | Fastify (not NestJS) for the API server                                                        | Accepted |
| [0006](./0006-colyseus-server-authority.md)            | Colyseus server-authoritative rooms with schema StateView interest management                  | Accepted |
| [0007](./0007-game-server-persistence-boundary.md)     | Game server does not access MongoDB; idempotent result reporting to API                        | Accepted |
| [0008](./0008-authentication-tokens.md)                | Argon2id, short-lived JWT access tokens, rotating refresh tokens, room tickets                 | Accepted |
| [0009](./0009-licensing.md)                            | Apache-2.0 code, CC BY 4.0 docs, separately licensed assets                                    | Accepted |
| [0010](./0010-web-first-client-shells.md)              | Web-first client wrapped by Electron and Capacitor                                             | Accepted |
| [0011](./0011-battle-royale-100-player-scalability.md) | 100-Player Battle Royale scalability & transport evaluation                                    | Accepted |
| [0012](./0012-large-island-terrain-streaming.md)       | Large-island heightmap terrain & chunk streaming                                               | Accepted |
| [0013](./0013-voice-chat-separate-infrastructure.md)   | Squad voice chat separate from Colyseus                                                        | Accepted |
| [0014](./0014-battle-royale-incremental-migration.md)  | Preserve existing monorepo baseline for Battle Royale evolution                                | Accepted |
| [0011](./0011-battle-royale-100-player-scalability.md) | 100-Player Battle Royale scalability & transport evaluation                                    | Accepted |
| [0012](./0012-large-island-terrain-streaming.md)       | Large-island heightmap terrain & chunk streaming                                               | Accepted |
| [0013](./0013-voice-chat-separate-infrastructure.md)   | Squad voice chat separate from Colyseus                                                        | Accepted |
| [0014](./0014-battle-royale-incremental-migration.md)  | Preserve existing monorepo baseline for Battle Royale evolution                                | Accepted |

New ADRs use the next number and are added to this table in the same PR.
