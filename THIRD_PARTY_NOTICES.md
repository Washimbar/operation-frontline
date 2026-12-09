# Third-Party Notices

Operation Frontline uses open-source dependencies verified by `pnpm check:licenses`.

## Direct Dependencies (Phase 1)

| Package                                                               | License    | Purpose                             |
| --------------------------------------------------------------------- | ---------- | ----------------------------------- |
| `fastify`                                                             | MIT        | REST API framework                  |
| `@fastify/cors`                                                       | MIT        | CORS middleware                     |
| `@fastify/helmet`                                                     | MIT        | Security headers                    |
| `fastify-type-provider-zod`                                           | MIT        | Zod validation & typing for Fastify |
| `@colyseus/core`                                                      | MIT        | Multiplayer room server             |
| `@colyseus/ws-transport`                                              | MIT        | WebSocket transport for Colyseus    |
| `pino`                                                                | MIT        | Structured JSON logging             |
| `zod`                                                                 | MIT        | Runtime schema validation           |
| `react`, `react-dom`                                                  | MIT        | Web UI framework                    |
| `vite`, `@vitejs/plugin-react`                                        | MIT        | Web client bundler/dev server       |
| `typescript`                                                          | Apache-2.0 | Language & type checker             |
| `turbo`                                                               | MIT        | Monorepo task runner                |
| `vitest`                                                              | MIT        | Unit & integration test runner      |
| `@playwright/test`                                                    | Apache-2.0 | Browser E2E test runner             |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-config-prettier` | MIT        | Linting & layer enforcement         |
| `prettier`                                                            | MIT        | Code formatting                     |
| `@commitlint/cli`, `@commitlint/config-conventional`                  | MIT        | Commit message linting              |
| `tsx`                                                                 | MIT        | TypeScript execution in dev         |

Full transitive license verification is enforced in CI via `scripts/check-licenses.mjs`.
