# Database Architecture (MongoDB + Redis)

Status: **Proposed (Phase 0)**. Implementation starts in Phase 5.

MongoDB is the **only** persistent database (via Mongoose with TypeScript). Redis is an ephemeral coordination/caching layer. PostgreSQL and Prisma are not used.

## 1. Ownership

- **Only `api-server` connects to MongoDB.** Mongoose models live in the API server's modules (`apps/api-server/src/modules/<module>/<module>.model.ts`). They are not a shared package, so the browser/game-server bundles never pull in Mongoose.
- The game server reports results through an internal endpoint (see [ADR-0007](../adr/0007-game-server-persistence-boundary.md)).
- MongoDB runs as a **replica set** in every environment (single-node replica set in development) so multi-document transactions are available.

## 2. Collections, keys and indexes

All documents have `createdAt`/`updatedAt` via Mongoose `timestamps` unless noted. `schemaVersion` (number) is added to every document to support versioned transformations.

| Collection         | Key fields                                                                                                                    | Indexes                                                                                                                        | Notes                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `users`            | `_id`, `email`, `passwordHash`, `username`, `status`, `roles[]`, `emailVerified`                                              | unique `email` (lower-cased, collation strength 2), unique `username` (collation strength 2), `status`                         | `passwordHash` `select: false`                                               |
| `playerProfiles`   | `playerId` (→ users._id), `displayName`, `avatar`, `level`, `experience`, `preferences`                                       | unique `playerId`                                                                                                              | preferences = small validated object (sensitivity, FOV, graphics, key binds) |
| `playerStatistics` | `playerId`, `kills`, `deaths`, `assists`, `wins`, `losses`, `matchesPlayed`, `playTime`                                       | unique `playerId`; `kills` desc for leaderboards (optional)                                                                    | updated with `$inc` inside the match-result transaction                      |
| `matches`          | `matchId`, `gameMode`, `mapId`, `status`, `maximumPlayers`, `currentPlayers`, `startedAt`, `endedAt`, `winningTeam`, `result` | unique `matchId`; `{status:1, startedAt:-1}`; `{endedAt:-1}`                                                                   | `result` = compact summary (scores per team, duration)                       |
| `matchPlayers`     | `matchId`, `playerId`, `teamId`, `kills`, `deaths`, `assists`, `score`, `disconnected`, `joinedAt`                            | unique `{matchId, playerId}`; `{playerId:1, joinedAt:-1}` (match history pagination)                                           | separate collection to avoid unbounded arrays                                |
| `weapons`          | `weaponId`, `name`, `category`, `configuration`, `enabled`, `version`                                                         | unique `{weaponId, version}`; `{enabled:1}`                                                                                    | configuration validated by the same Zod schema as `game-config`              |
| `inventories`      | `playerId`, `items[]`, `equippedItems`                                                                                        | unique `playerId`                                                                                                              | items bounded (cosmetics/loadouts)                                           |
| `rankings`         | `playerId`, `rating`, `tier`, `wins`, `losses`, `seasonId`                                                                    | unique `{seasonId, playerId}`; `{seasonId:1, rating:-1}`                                                                       |                                                                              |
| `reports`          | `reporterId`, `reportedPlayerId`, `matchId`, `reason`, `evidenceReference`, `status`                                          | `{status:1, createdAt:-1}`; `{reportedPlayerId:1, createdAt:-1}`; unique `{reporterId, reportedPlayerId, matchId}` (anti-spam) |                                                                              |
| `bans`             | `playerId`, `reason`, `moderatorId`, `expiresAt`, `status`                                                                    | `{playerId:1, status:1}`; `{expiresAt:1}`                                                                                      | never TTL-delete bans (audit); status transitions instead                    |
| `gameConfigs`      | `configId`, `mapConfiguration`, `gameModeConfiguration`, `weaponConfigurations`, `version`                                    | unique `{configId, version}`                                                                                                   | immutable versions; "active" pointer per configId                            |

Additional collections required by the security design (proposed, need approval):

| Collection      | Purpose                                                                         | Indexes                                               |
| --------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `refreshTokens` | Hashed rotating refresh tokens with family IDs for reuse detection              | unique `tokenHash`; `{userId:1}`; TTL on `expiresAt`  |
| `auditLogs`     | Security/moderation audit trail (logins, bans, admin actions, anti-cheat flags) | `{actorId:1, createdAt:-1}`; `{type:1, createdAt:-1}` |
| `appeals`       | Ban/anti-cheat appeal workflow                                                  | `{banId:1}`; `{status:1, createdAt:-1}`               |
| `migrations`    | Applied migration ledger                                                        | unique `name`                                         |

## 3. Writes, transactions and idempotency

- **Match result ingestion** (one transaction): upsert `matches` (status → `completed`), insert `matchPlayers`, `$inc` `playerStatistics`, update `rankings`. Idempotent by `matchId` (unique index + "already completed" short-circuit), so game-server retries are safe.
- **Registration**: `users` + `playerProfiles` + `playerStatistics` + `inventories` in one transaction.
- Never store per-tick positions or per-shot events in MongoDB. Durable events kept: match summary, per-player results, kills summary (optional aggregated), anti-cheat flags with evidence references.

## 4. Pagination

Cursor-based (keyset) pagination on indexed sort keys (e.g. `{joinedAt, _id}` for match history), returning `nextCursor`. Offset pagination only for small admin lists. Page size max 100.

## 5. Schema evolution & migrations

- Every document carries `schemaVersion`. Readers tolerate N and N-1; a lazy upgrade on read/write plus background migrations handle older docs.
- Migration runner (Phase 5 decision: small in-repo runner vs. an existing library — will be evaluated and licensed before adoption) stored in `apps/api-server/migrations/`, recorded in `migrations` collection, run as a separate CI/CD step — never on app boot in production.
- Index definitions are code; `syncIndexes` runs only in development/test. Production index builds are explicit migration steps.

## 6. Backup & restore

- Development: `mongodump`/`mongorestore` scripts in `infrastructure/mongodb/`.
- Staging/production: managed snapshot backups (provider-dependent; no paid resources without approval) + point-in-time recovery when available; quarterly restore drills documented in `docs/database/`.

## 7. Redis

| Use                           | Key pattern                | Structure                                  | TTL / recovery                                                                       |
| ----------------------------- | -------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------ |
| Matchmaking queue             | `mm:queue:{mode}:{region}` | sorted set (score = enqueue time / rating) | entries expire via heartbeat (`mm:ticket:{id}` 30 s); on Redis loss clients re-queue |
| Room tickets replay guard     | `rt:jti:{jti}`             | string `SETNX`                             | 120 s                                                                                |
| Sessions / presence           | `presence:{playerId}`      | hash                                       | 60 s, refreshed by heartbeat                                                         |
| Colyseus presence/driver      | managed by Colyseus        | —                                          | rebuilt by game servers on restart                                                   |
| Rate limits                   | `rl:{scope}:{id}:{window}` | counter                                    | window length                                                                        |
| Short cache (config, profile) | `cache:{type}:{id}`        | string/JSON                                | 30–300 s; cache-aside, MongoDB is source                                             |

Redis must be treated as lossy: every key can be regenerated or safely dropped. Combat state never lives in Redis.

## 8. Testing

- Model/repository integration tests with `mongodb-memory-server` in replica-set mode (transactions).
- Index existence tests, unique-constraint tests, transaction rollback tests, idempotent match-result ingestion tests.
