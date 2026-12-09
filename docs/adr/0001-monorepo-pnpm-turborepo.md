# ADR-0001: Monorepo with pnpm workspaces and Turborepo

- Status: Proposed
- Date: 2026-12-10

## Context

Clients (web, desktop, mobile), servers (game, API) and an admin panel must share gameplay logic, protocol definitions, types and configuration without duplication. The stack mandates pnpm workspaces and Turborepo.

## Decision

- Single repository, pnpm workspaces (`apps/*`, `packages/*`), package scope `@frontline/*`.
- Internal packages referenced with `workspace:*`.
- Turborepo orchestrates `build`, `lint`, `typecheck`, `test` with dependency-aware caching; remote cache is optional and off by default (no paid services).
- TypeScript project references + a strict `tsconfig.base.json`.
- Internal packages are consumed as **source TS through package `exports`** during development (Vite/Vitest resolve TS directly) and compiled for Node apps (`tsc` / bundler) at build time. Final choice of internal-package build strategy confirmed in Phase 1.
- Workspaces are created only when they contain real code.

## Consequences

- One PR can atomically change protocol, server and client.
- Turborepo caching keeps CI fast as package count grows.
  − Requires discipline on dependency boundaries (enforced by ADR-0003 lint rules).

## Alternatives considered

- Nx: more features, heavier; not mandated.
- Polyrepo: version skew between client/server protocol is unacceptable for a real-time game.
