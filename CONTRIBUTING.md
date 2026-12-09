# Contributing to Operation Frontline

Thank you for your interest in contributing to Operation Frontline!

## Licensing & Developer Certificate of Origin (DCO)

- Source code contributions are licensed under **Apache-2.0**.
- Documentation under `docs/` is licensed under **CC BY 4.0**.
- Game assets must be original or compatibly open-licensed and recorded in [ASSET_LICENSES.md](./ASSET_LICENSES.md).
- Every commit must include a DCO sign-off line (`git commit -s`), certifying you have the right to submit the contribution.

## Development Workflow

1. Install Node.js 24 LTS and enable pnpm (`corepack enable`).
2. Run `pnpm install`.
3. Create a branch (`feat/<topic>`, `fix/<topic>`, `docs/<topic>`).
4. Follow [Conventional Commits](https://www.conventionalcommits.org/).
5. Before opening a PR, run `pnpm verify` (`format:check`, `lint`, `typecheck`, `test`, `build`, `check:licenses`).

## Architectural Rules

- Pure simulation packages (`game-core`, `game-physics`, `game-entities`, `game-player`, `game-weapons`, `game-combat`) must not import Babylon.js, React, Colyseus, Mongoose, DOM globals, or `node:*` APIs.
- `game-server` must never connect to MongoDB directly.
- Never hardcode secrets or add copyrighted/unlicensed assets.
