# ADR-0007: Game server does not access MongoDB; idempotent result reporting to API

- Status: Proposed
- Date: 2026-12-10

## Context

Database operations must stay outside the real-time tick, and game-simulation must be separate from account services.

## Decision

- `game-server` has **no MongoDB connection**. Player identity/team/loadout arrives in the signed room ticket; configuration is loaded at room creation from the API (cached in Redis) or bundled defaults.
- At match end the room posts a `MatchResult` (matchId, mode, map, timings, per-player stats, winner) to `POST /internal/v1/matches/{matchId}/result` with a service credential.
- The API persists it in a single MongoDB transaction; the operation is **idempotent by `matchId`**.
- Delivery: async (outside the tick), exponential backoff retries; if the API is unreachable, results are spooled to local disk and retried on restart/drain. Loss requires both API outage and pod disk loss — acceptable for MVP, revisited in Phase 13 (possible Redis Streams/queue).

## Consequences

- Tick loop isolated from DB latency; game servers are stateless with respect to persistence and easy to scale.
- Single owner of data integrity (API).
  − Additional internal endpoint and service authentication to secure.
