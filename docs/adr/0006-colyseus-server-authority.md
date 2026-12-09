# ADR-0006: Colyseus server-authoritative rooms with schema StateView interest management

- Status: Proposed
- Date: 2026-12-10

## Context

Colyseus is mandated. Version 0.18 (`@colyseus/core`) with `@colyseus/schema` 5 supports binary delta patches and per-client `StateView` filtering. The client SDK is `@colyseus/sdk` 0.18 (`colyseus.js` is legacy 0.16).

## Decision

- One room per match; fixed 30 Hz simulation via `setSimulationInterval`; patch rate configurable (initially 20 Hz).
- Clients send input commands with sequence numbers only; server applies them through the shared simulation (ADR-0003).
- Replicated state defined once in `game-protocol` as schema classes; private per-player fields and out-of-relevance enemies excluded via `StateView`.
- Discrete events (kill feed, hit confirmations, sounds) sent as broadcast/targeted messages, not state.
- Multi-process scaling with `@colyseus/redis-presence` + `@colyseus/redis-driver`.
- `protocolVersion` checked at join; mismatches rejected with an upgrade prompt.

## Consequences

- Built-in room lifecycle, matchmaking primitives, reconnection, delta encoding.
  − WebSocket/TCP transport (head-of-line blocking) — mitigations and future evaluation documented in `docs/networking/multiplayer-architecture.md` §9.
  − StateView recomputation must be throttled for 64 players (measured in Phase 12).
