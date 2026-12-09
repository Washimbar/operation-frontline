# ADR-0003: Pure, renderer-independent simulation packages

- Status: Proposed
- Date: 2026-12-10

## Context

Client-side prediction is only accurate if the client runs the _same_ movement/weapon logic as the server. The server runs in Node without a GPU or DOM. Requirements also demand separation of gameplay from rendering and networking.

## Decision

- `game-core`, `game-physics`, `game-entities`, `game-player`, `game-weapons`, `game-combat` are **pure TypeScript**: no imports of `@babylonjs/*`, `react`, `@colyseus/*`, `mongoose`, DOM globals or `node:*` modules.
- They use a small internal math module (`Vec3`, `Quat`-lite, ray/capsule/AABB helpers) instead of Babylon math types; presentation code converts at the boundary.
- Systems are plain functions/classes operating on explicit state, with dependencies injected (clock, RNG, config, collision world) for testability.
- Enforcement: per-package ESLint `no-restricted-imports` / `no-restricted-globals`, plus a CI test that fails on forbidden imports.

## Consequences

- Identical logic on client and server; unit-testable in Node without rendering.
- Server bundle stays small.
  − Some duplication of math utilities that Babylon already provides; conversion cost at the presentation boundary (negligible per frame).

## Alternatives

- Use Babylon `NullEngine` on the server: ties authority to a rendering engine, heavier per room, harder to test; rejected.
