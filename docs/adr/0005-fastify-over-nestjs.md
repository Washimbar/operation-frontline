# ADR-0005: Fastify (not NestJS) for the API server

- Status: Proposed — **requires explicit approval** (stack allows "Fastify or NestJS")
- Date: 2026-12-10

## Context

The API server provides versioned REST modules (auth, players, profiles, matches, matchmaking, statistics, rankings, inventory, reports, admin) with Zod validation, OpenAPI docs, rate limiting and Mongoose. Both Fastify 5.12 and NestJS 12.6 are current and MIT licensed.

## Decision

Use **Fastify 5** directly with:

- `fastify-type-provider-zod` (Zod 4 schemas → request typing + OpenAPI via `@fastify/swagger`), so the same Zod schemas from `shared-validation` validate input and document the API;
- a module-per-feature plugin structure (`modules/<feature>/{routes,service,repository,model,schemas}.ts`);
- explicit dependency injection through a composition root (constructor injection of repositories/services; Fastify `decorate` only for request-scoped context);
- `@fastify/rate-limit` (Redis store), `@fastify/helmet`, `@fastify/cors`, `@fastify/cookie`.

## Consequences

- Lower overhead and fewer abstractions; Zod is the single validation language across the monorepo.
- No decorators/`reflect-metadata` runtime, which keeps strict TS simple.
  − Fewer built-in conventions than NestJS; module structure must be enforced by review and lint rules.

## Alternatives

- NestJS (on the Fastify adapter): richer DI and module system, but class-validator/decorator-centric conventions duplicate Zod and add weight; viable if the team prefers it.
