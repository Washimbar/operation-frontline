# Multiplayer Architecture

Status: **Proposed (Phase 0)**. Implementation starts in Phase 6; combat authority in Phase 7.

## 1. Goals and non-goals

Goals: server-authoritative simulation, responsive local movement (prediction + reconciliation), smooth remote players (interpolation), fair hit registration (lag compensation), bandwidth that scales sub-linearly via interest management, independent horizontally scalable match servers.

Non-goals (for now): peer-to-peer, deterministic lockstep, UDP/WebTransport transport (evaluated later, see §9).

## 2. Topology

- One Colyseus **room = one match**. A room never spans processes.
- Each `game-server` process hosts several rooms. Rooms are discovered and seats reserved through `RedisPresence` + `RedisDriver`.
- Players obtain a **room ticket** from `api-server` (matchmaking) and present it to Colyseus `onAuth`. The game server never queries MongoDB.

```mermaid
sequenceDiagram
  participant C as Client
  participant API as api-server
  participant R as Redis
  participant GS as game-server
  C->>API: POST /api/v1/matchmaking/queue (access token)
  API->>R: enqueue (sorted set by rating/region)
  API-->>C: queued
  Note over API,R: matchmaker worker forms match, picks room/process via Colyseus driver
  API-->>C: matchFound { roomId, wsUrl, roomTicket (60s JWT) }
  C->>GS: WSS join(roomId, { ticket, protocolVersion })
  GS->>GS: onAuth: verify ticket signature, aud, exp, jti (replay via Redis SETNX)
  GS-->>C: joined + initial state
  loop every tick (33 ms)
    C->>GS: InputCommand(seq, tick, ...)
    GS-->>C: state patch (filtered by StateView) + ack(lastProcessedSeq)
  end
  GS->>API: POST /internal/v1/matches/{matchId}/result (service token, idempotent)
```

## 3. Tick model

| Parameter                      | Initial value                                                      | Configurable        |
| ------------------------------ | ------------------------------------------------------------------ | ------------------- |
| Simulation rate                | 30 Hz                                                              | yes (`game-config`) |
| State patch (replication) rate | 20 Hz (tunable 10–30)                                              | yes                 |
| Client input send rate         | every sim tick, batched with last 2–3 commands for loss resilience | yes                 |
| Interpolation delay            | ~100 ms (2 patches) adaptive to jitter                             | yes                 |
| Max input buffer per player    | 8 ticks                                                            | yes                 |

The server loop uses `room.setSimulationInterval` at the fixed step; per-tick work is measured and exported as a Prometheus histogram (`game_tick_duration_ms`). Budget: p99 < 10 ms per room at 32 players on reference hardware (to be measured, Phase 11).

## 4. Messages

Client → server messages are small, typed and versioned in `game-protocol`:

| Type           | Payload                                                                                            | Validation                                                          |
| -------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `input`        | `seq:u32, tick:u32, move:(i8,i8), yaw:f32, pitch:f32, buttons:u16` (+ redundant previous commands) | size cap, finite numbers, range clamps, monotonic `seq`, rate limit |
| `fire`         | folded into `buttons` + view angles of that tick                                                   | server derives origin from its own state                            |
| `switchWeapon` | slot index                                                                                         | ownership check                                                     |
| `chat` (later) | text                                                                                               | length, rate, moderation                                            |
| `ping`         | client timestamp                                                                                   | rate limit                                                          |

Hot-path validation uses hand-written guards (no allocation-heavy parsing per message); Zod is reserved for HTTP and config. Messages over the size limit or failing validation are dropped and counted; repeated violations disconnect the client and emit an audit event.

## 5. State replication & interest management

- Authoritative state is expressed as `@colyseus/schema` v5 classes in `game-protocol` (`MatchState`, `PlayerState`, `TeamState`). Colyseus sends binary delta patches.
- **Interest management** uses schema `StateView`: each client view contains (a) its own full private state (ammo, reserve, cooldowns), (b) teammates, (c) enemies within a relevance set computed every N ticks from a spatial grid: distance threshold + potential visibility (PVS / coarse occlusion from map data) + recently-heard (gunfire radius). Private fields (ammo of other players) are never sent.
- Quantization: positions to cm (i32 or f32), angles to 16-bit, to reduce patch size.
- Scoreboard / match data (low frequency) is shared state visible to all.

### Bandwidth estimate (to be verified, not a claim)

Assume ~24 bytes per changed remote player per patch at 20 Hz:

| Players | Visible remote players         | Downstream per client  |
| ------- | ------------------------------ | ---------------------- |
| 32      | 31 (worst case, no culling)    | ≈ 15 KB/s (≈ 120 kbps) |
| 64      | 63 (worst case)                | ≈ 30 KB/s (≈ 240 kbps) |
| 64      | ~20 (with interest management) | ≈ 10 KB/s              |

Actual numbers will be measured with the load-test harness (Phase 11–12) and reported with environment details.

## 6. Client-side prediction & reconciliation

1. Each tick the client samples input → `InputCommand{seq}` → stores it in a ring buffer → applies it locally with the shared `applyInput` → sends it.
2. Server patches include `lastProcessedSeq` and the authoritative local player state.
3. On patch: reset local player to authoritative state, drop acknowledged commands, **re-simulate** remaining unacknowledged commands.
4. If corrected error is small, smooth the visual offset over ~100 ms; if large (teleport/respawn), snap.
5. Weapons: client predicts muzzle flash/recoil/ammo counter visually; server is authoritative for ammo, cooldowns and hits. Mispredicted hits are never shown as confirmed kills; hit markers come from server events.

## 7. Remote interpolation

Remote entities are rendered `interpDelay` in the past by interpolating between buffered snapshots keyed by server tick. Limited extrapolation (≤ 1 patch) on packet loss, then hold. Clock offset is estimated with periodic ping exchanges (NTP-style, median filtered).

## 8. Lag compensation (Phase 7, after basic authority is verified)

- Server keeps a ring buffer (≈ 1 s) of hitbox poses per player per tick.
- A shot command carries the client's `tick` and its interpolation view tick; the server rewinds targets to that tick (clamped to `maxRewindMs`, e.g. 200 ms), performs the ray test against rewound hitboxes **and** current static geometry, then restores.
- Fairness limits: max rewind, no rewind through walls, shooter's own position validated against authoritative state.

## 9. Transport evaluation

Colyseus 0.18 uses **WebSocket over TCP**. This is _not_ equivalent to UDP:

- Head-of-line blocking: one lost TCP segment stalls all later messages until retransmitted, causing bursty latency under packet loss.
- No unreliable/unordered channel: stale inputs/snapshots are still delivered.
- Mitigations: small frequent messages, redundant inputs, Nagle disabled (`TCP_NODELAY`, default in `ws`), server-side input buffering, adaptive interpolation delay.
- Future options (only after measurement): WebTransport/HTTP3 datagrams (browser support varies, Safari limited), WebRTC DataChannels (complex NAT/infra). Any migration requires an ADR with measured evidence.

## 10. Disconnects & reconnection

- `onLeave(client, consented)`: if not consented, `allowReconnection(client, graceSeconds)` (e.g. 20 s). The player's entity is frozen/invulnerable-or-removed per mode rules; seat is held.
- Reconnect reuses the Colyseus reconnection token stored client-side (platform storage adapter). Mobile background/foreground lifecycle triggers reconnect.
- After grace expiry: player is removed, `matchPlayers.disconnected = true` in the final result.

## 11. Scaling

- Rooms per process tuned by measured CPU per room; processes pinned 1 per vCPU.
- Room allocation via Colyseus driver selects least-loaded process; matchmaking region-aware.
- `SIGTERM` → stop new rooms → drain → flush results → exit.
- 32-player and 64-player capacity tested separately; claims only with data.
