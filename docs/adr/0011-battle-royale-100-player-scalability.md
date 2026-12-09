# ADR-0011: 100-Player Battle Royale Scalability & Transport Evaluation

- Status: Proposed
- Date: 2026-12-10

## Context

The target match size increased from 32–64 players to **100 simultaneous players** on a large island with loot, vehicles, and safe zones. Colyseus 0.18 runs over WebSocket (TCP).

## Decision

- Progress strictly through measured load-test milestones: **8 → 16 → 32 → 64 → 100** simulated clients.
- Use spatial-grid interest management (`StateView`) + tiered replication frequencies (near/mid/far) + chunk-streamed loot so per-client bandwidth stays bounded regardless of total match size.
- Benchmark Colyseus WebSocket under simulated mobile packet loss (1–5%) and jitter at 64 and 100 players (Phases 16–17). If TCP head-of-line blocking prevents acceptable latency, author a dedicated transport migration ADR (evaluating WebTransport or WebRTC DataChannels) backed by measured data.
- Never claim 100-player production readiness without repeatable load-test reports documenting hardware, CPU, memory, p99 tick time, bandwidth, and disconnect rate.

## Consequences

- Honest, evidence-driven scaling path.
  − Requires building a realistic headless bot load-test harness early (starting Phase 6/16).
