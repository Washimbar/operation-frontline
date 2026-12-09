# ADR-0013: Squad Voice Chat Separate from Colyseus

- Status: Proposed
- Date: 2026-12-10

## Context

Squad mode requires real-time team voice chat (push-to-talk, mute, per-player volume, moderation). Routing audio packets through the authoritative Colyseus simulation server would consume simulation CPU and TCP bandwidth.

## Decision

- Keep real-time voice chat completely separate from Colyseus game servers.
- Issue short-lived squad voice tokens from `api-server` when a squad/match is formed.
- Evaluate an open-source WebRTC SFU (e.g., LiveKit or mediasoup) in a dedicated phase rather than transporting audio over game-state WebSockets.

## Consequences

- Protects simulation tick stability and keeps game-server bandwidth dedicated to gameplay.
  − Adds an independent voice service to deploy and monitor when voice is enabled.
