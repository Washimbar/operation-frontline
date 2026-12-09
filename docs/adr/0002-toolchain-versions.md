# ADR-0002: Toolchain versions (Node 24 LTS, TypeScript 6.0 pin)

- Status: Proposed
- Date: 2026-12-10

## Context

Registry check (2026-12-10): TypeScript `latest` is 7.0.2 (native compiler). `typescript-eslint@8.75.0` declares peer `typescript >=4.8.4 <6.1.0`. Colyseus 0.18 requires Node ≥ 22; Vitest 5 requires Node ^22.12 or ^24. Local machine has Node 24.12.0 and pnpm 10.26.0.

## Decision

- Node.js **24 LTS** (`engines.node: ">=24 <25"`, `.nvmrc` = 24).
- TypeScript **~6.0.3** until typescript-eslint officially supports 7.x; then upgrade via a dedicated PR (optionally adopting the native compiler for `typecheck`).
- pnpm pinned through `packageManager` (recommend `pnpm@10.26.0`; pnpm 12 evaluated separately).
- Exact versions locked by `pnpm-lock.yaml`; Renovate/Dependabot proposes updates; every major upgrade requires green CI.

## Consequences

- Type-aware lint rules (no-floating-promises, strict-boolean-expressions, etc.) available — important for async server code.
  − Not on the newest compiler; slower type checking than TS 7 native.

## Alternatives

- TypeScript 7 with non-type-aware lint only: rejected — loses valuable safety checks.
- TypeScript 7 + `--force` peer override: rejected — unsupported configuration.
