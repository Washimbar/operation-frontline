# Security & Anti-Cheat Architecture

Status: **Proposed (Phase 0)**. Implemented incrementally: auth (Phase 5), network validation (Phase 6–7), anti-cheat and hardening (Phase 13).

## 1. Threat model (summary)

| Asset          | Threat                                                                  | Primary control                                                                                |
| -------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Accounts       | credential stuffing, brute force, token theft                           | Argon2id, rate limits, short-lived access tokens, rotating refresh tokens with reuse detection |
| Match fairness | speed hack, teleport, fire-rate/ammo/damage manipulation, aimbot        | server authority, shared config server-side, movement constraints, behavioral monitoring       |
| Game servers   | packet flooding, oversized/malformed messages, unauthorized room access | message size/rate limits, typed guards, signed room tickets, connection limits                 |
| API            | injection, mass assignment, IDOR, abuse                                 | Zod validation (strict objects), ownership checks, RBAC, rate limiting                         |
| Secrets        | leakage into client bundles / repo                                      | env-only secrets, CI secret scanning, no `VITE_` prefixed secrets                              |
| Moderation     | false positives, abuse of power                                         | evidence-based enforcement, audit logs, appeals, role separation                               |

## 2. Authentication

- **Passwords**: Argon2id (`argon2` package), initial parameters per OWASP guidance (m = 19 MiB, t = 2, p = 1), benchmarked on target hardware; parameters stored in the hash string to allow rehash-on-login upgrades.
- **Access token**: JWT signed with EdDSA (Ed25519) via `jose`; lifetime 10 min; claims `sub`, `roles`, `sid`, `aud=api`; kept in memory on the client.
- **Refresh token**: opaque 256-bit random; only its SHA-256 hash stored in `refreshTokens`; lifetime 30 days; **rotated on every use**; reuse of an already-rotated token revokes the entire token family.
  - Web: `HttpOnly; Secure; SameSite=Strict` cookie scoped to `/api/v1/auth`, with CSRF protection on refresh.
  - Desktop/mobile: platform secure storage adapter (Keychain / Keystore / Electron `safeStorage`).
- **Room ticket**: JWT (60 s, `aud=game`, `matchId`, `playerId`, `team`, `jti`), verified in Colyseus `onAuth` with the API's public key; `jti` single-use enforced with Redis `SETNX`.
- **Service-to-service**: game-server → API uses a separate service credential (mTLS or signed service JWT) on `/internal/*` routes not exposed publicly.

## 3. Authorization

RBAC roles: `player`, `moderator`, `admin` (later `developer`). Route-level guards plus resource ownership checks (e.g. a player may only modify their own profile). Admin endpoints are additionally restricted by network policy in production.

## 4. Real-time (game server) protections

- Server owns: positions, velocities, health, armor, ammo, cooldowns, hit detection, damage, teams, timer, score.
- Inputs are intents only (`move`, `look`, `buttons`). Every input is checked for: finite numbers, ranges, monotonically increasing `seq`, tick within acceptance window (replay / time-shift rejection), per-client message rate (token bucket), max message bytes (Colyseus `maxPayload` + per-type limits).
- Movement: server simulates movement from inputs with the shared controller → speed/teleport hacks are structurally impossible; additionally flag sustained input-rate anomalies (time manipulation).
- Shooting: validate alive, weapon owned & equipped, ammo > 0, fire-rate cooldown (server clock), shot origin derived from server state (eye height), direction normalized, target alive & enemy, line of sight against static geometry, lag-compensation rewind clamped.
- Violations increment per-session counters → graded response: drop message → kick → flag for review. Never auto-ban on a single heuristic.

## 5. Anti-cheat & moderation process

1. **Detection**: server-side statistical signals (headshot ratio outliers, reaction-time distributions, snap angles, impossible tracking), player reports.
2. **Evidence**: flags store references to compact evidence (relevant input/shot logs for the match window), not raw per-tick history for every match.
3. **Review**: moderators review evidence in the admin panel; all actions recorded in `auditLogs`.
4. **Enforcement**: temporary or permanent bans with reason and expiry.
5. **Appeal**: players can appeal; a different moderator reviews.

## 6. API hardening

- Zod `strict()` schemas for every body/query/param; unknown fields rejected (prevents mass assignment).
- `@fastify/helmet`, CORS allow-list per environment, `@fastify/rate-limit` backed by Redis, body size limits.
- Uniform auth error messages; account lockout/backoff on repeated failures; email enumeration-resistant flows.
- Problem+JSON errors without stack traces in production.

## 7. Supply chain & secrets

- `pnpm` lockfile committed; CI uses `--frozen-lockfile`.
- Dependency review / `pnpm audit` and license checks in CI; Dependabot (or Renovate) for updates.
- Secret scanning (GitHub) and `.env` files git-ignored; `.env.example` documents variables without values.
- Client bundles are checked in CI for accidental secret-like strings.

## 8. Transport

- TLS everywhere outside local development: HTTPS for API, WSS for game servers (TLS terminated at the load balancer / ingress).
- HSTS on the API domain.
