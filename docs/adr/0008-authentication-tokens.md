# ADR-0008: Argon2id, short-lived JWT access tokens, rotating refresh tokens, room tickets

- Status: Proposed
- Date: 2026-12-10

## Decision

- Password hashing: Argon2id via `argon2` (MIT, prebuilt N-API binaries for Windows/Linux/macOS). Fallback option `@node-rs/argon2` (MIT) if native builds become a problem in Docker/CI.
- Access tokens: EdDSA-signed JWT (`jose`), 10-minute TTL, in-memory on client.
- Refresh tokens: opaque random, SHA-256 hashed at rest (`refreshTokens` collection), rotated on each use, family revocation on reuse, 30-day absolute expiry.
- Room tickets: 60-second JWT with `aud=game`, single-use `jti` (Redis), verified with the API's public key in Colyseus `onAuth`.
- Key rotation: `kid` header; JWKS served internally; old keys retained until max token lifetime passes.

Details: `docs/security/security-architecture.md`.

## Alternatives

- Long-lived sessions in Redis only: Redis would become authoritative for auth; rejected.
- bcrypt: mandated Argon2id instead.

