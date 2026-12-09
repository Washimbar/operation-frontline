# ADR-0004: Shared kinematic controller for authoritative movement; Havok for client cosmetic physics

- Status: Proposed — **requires explicit approval** (refines the "Babylon.js physics integration using Havok" requirement)
- Date: 2026-12-10

## Context

The stack mandates Havok physics through Babylon.js on the client. The server must be authoritative for movement and hit detection at 30 Hz for up to 64 players per room, with many rooms per process. Prediction requires the client and server to compute the same result from the same inputs.

Running Havok (WASM, a full rigid-body solver) per room on the server is possible but:

- dynamic rigid-body character control is hard to reproduce bit-for-bit between client and server, causing constant reconciliation corrections;
- memory/CPU per room is higher than needed for capsule-vs-static-world queries;
- it couples authority to a WASM module whose determinism across platforms is not guaranteed.

## Decision

- **Gameplay-relevant collision** (character movement, step-up, slopes, crouch height, hitscan ray tests vs. world and hitboxes) is implemented in `game-physics` as a **kinematic capsule controller** against static collision geometry (boxes/convex hulls/triangle meshes in a BVH), exported from map data. It runs identically in client prediction and on the server.
- **Havok** is integrated on the client via `@babylonjs/havok` for non-authoritative physics: ragdolls, shell casings, debris, prop reactions, effects. These never influence gameplay outcomes.
- Map pipeline exports a separate, simplified collision mesh used by both sides.

## Consequences

- Fast, predictable, testable authoritative movement; low reconciliation error.
- Havok still delivers high-quality visual physics as required.
  − We own and test a character controller (well-understood problem, bounded scope).
  − Dynamic physics objects that affect gameplay (e.g. pushable crates) would need a later ADR (likely server-side Havok for those specific objects).

## Alternatives

- Havok on both client and server for characters: rejected for determinism and cost reasons above (may be revisited with measurements).
- Havok `PhysicsCharacterController` on the server only, client predicts with approximation: higher misprediction rate.
