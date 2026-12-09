# ADR-0014: Preserve Existing Monorepo Baseline for Battle Royale Evolution

- Status: Proposed
- Date: 2026-12-10

## Context

Commit `884eef3` already implements a clean, tested 16-workspace monorepo (Phases 1–4 foundation: tooling, CI, Docker, governance, pure simulation packages, Babylon.js 9 arena, FPS/TPS cameras, 3 weapons, hitscan combat, and playable web client).

## Decision

- Preserve all 16 working workspaces and 36 passing tests.
- Evolve Operation Frontline into a 100-player Battle Royale through additive, phase-gated extensions rather than rewriting or deleting working code.

## Consequences

- Zero wasted engineering effort; playable 3D testbed stays green throughout every phase.
  − Existing Outpost Sector 7 arena remains available as the Training Ground / combat test map alongside the future Battle Royale island.
