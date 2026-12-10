# Phase 0 Audit — Ultra-Realistic Character System

Date: 2026-12-10 · Status: **Awaiting explicit approval** (No code changes made.)

## 1. Existing File Inventory & Audit

| File                                     | Current Responsibility                                                                                                                  | Reusable?             | Gaps vs. Ultra-Realistic Spec                                                                                                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/game-renderer/src/soldier.ts`  | `DetailedHumanoidRig`, `createDetailedOperatorRig()`, `buildDetailedWeaponMesh()`, `createCamoTexture()`                                | **Keep as fallback**  | Procedural cylinders/boxes/capsules; no real human facial topology, fingers, or skeletal skinning; materials created per rig instead of shared PBR library                |
| `packages/game-renderer/src/index.ts`    | `TacticalArenaRenderer`, `syncPlayerBody()`, `syncViewModel()`, `syncBots()`, `applyAssetManifest()`, `tryLoadExternalCharacterModel()` | **Extend**            | Single `glbPlayerRoot` for local player only; bots still instantiate procedural rigs; no LOD0–LOD3 manager; no animation throttling by distance; no dedicated FPS arm rig |
| `packages/game-renderer/src/assets.ts`   | `AssetManager` (`AssetContainer` cache, `preloadManifest`, `instantiate`, `dispose`)                                                    | **Reuse & extend**    | Needs skeleton/bone validation, LOD container variants (`lod0`–`lod3`), and equipment slot manifest metadata                                                              |
| `packages/game-animation/src/index.ts`   | `CharacterAnimState` (11 states), `resolveAnimationState()`, `CharacterAnimationController`, `findRightHandBone()`                      | **Extend**            | Missing directional walk (fwd/back/left/right), turn-in-place, layered upper-body aiming/reloading, IK (hand/foot/aim), and procedural recoil overlay                     |
| `packages/game-camera/src/index.ts`      | `FirstPersonCameraController`, `ThirdPersonCameraController`, `CameraManager`                                                           | **Preserve**          | Already separates FPS/TPS cleanly without mutating `PlayerState`; needs FPS arm-rig alignment hook                                                                        |
| `packages/game-player/src/index.ts`      | `PlayerState` (position, velocity, yaw, pitch, crouching, prone, sprinting, aiming, deploymentState)                                    | **Preserve**          | Authoritative pure-TS state; already compatible with local animation evaluation                                                                                           |
| `packages/game-combat/src/index.ts`      | `resolveHitscanShot()` with head + body AABBs                                                                                           | **Extend (Phase 5)**  | Expand from 2 boxes (head/body) to 7 hitbox groups (head, upper/lower torso, L/R arms, L/R legs) decoupled from visual mesh                                               |
| `packages/game-protocol/src/index.ts`    | `PlayerNetState`, `MatchRoomState` (`@colyseus/schema` v5)                                                                              | **Preserve & extend** | Already replicates compact movement/stance/weapon state (not bone transforms) — matches §16 requirement                                                                   |
| `apps/web-client/src/game/GameClient.ts` | Orchestrates simulation, input, audio, renderer, HUD                                                                                    | **Extend**            | Wire `CharacterRenderManager` + LOD distance updates + remote player interpolation                                                                                        |

## 2. Files to Preserve vs. Modify vs. Create

- **Preserve (keep backward-compatible):**
  - `packages/game-renderer/src/soldier.ts` (kept behind `CharacterFactory` as the zero-asset fallback/placeholder)
  - `packages/game-camera/src/index.ts`
  - `packages/game-player/src/index.ts`
  - `packages/game-weapons/src/index.ts`
  - `packages/game-protocol/src/index.ts`
- **Modify incrementally:**
  - `packages/game-renderer/src/index.ts` (delegate character spawning/updating to `CharacterRenderManager`)
  - `packages/game-renderer/src/assets.ts` (add skeleton validator + LOD/equipment manifest fields)
  - `packages/game-animation/src/index.ts` (upgrade to layered state machine + blending + IK hooks)
  - `packages/game-combat/src/index.ts` (7-region pose-aware simplified hitboxes)
- **New modules (created per phase, avoiding duplicates):**
  - `packages/game-renderer/src/characters/`:
    - `CharacterTypes.ts`, `CharacterFactory.ts`, `CharacterRig.ts` (Phase 1)
    - `CharacterEquipment.ts`, `CharacterMaterials.ts` (shared PBR material pool) (Phase 2)
    - `FpsArmRig.ts` (dedicated first-person arms sharing player equipment/weapon state) (Phase 3–4)
    - `CharacterLOD.ts`, `CharacterRenderManager.ts` (LOD0–LOD3 + animation throttling + 100-player pooling) (Phase 6)

## 3. Migration Strategy

1. Introduce `ICharacterRig` adapter wrapping both `DetailedHumanoidRig` (procedural fallback) and GLB-backed skeletal rigs so existing `GameClient` and tests never break.
2. Share PBR material instances (`CharacterMaterials`) across all 100 characters instead of allocating new `PBRMetallicRoughnessMaterial` per bot.
3. Keep `AssetContainer.instantiateModelsToScene` as the single instancing path for GLB characters and equipment.
4. Replicate only compact state (`position`, `yaw`, `pitch`, `stance`, `weaponIndex`, `animState`) over Colyseus — never skeleton bone transforms.

## 4. Technical Risks & Honest Constraints

- **3D Art Asset Dependency (Critical):** TypeScript code cannot sculpt photorealistic human faces, skin pores, or mocap skeletal animations. Phase 1 requires an actual rigged `.glb` human operator (authored in Blender/MakeHuman/Substance or sourced under CC0 / CC BY 4.0 and logged in `ASSET_LICENSES.md`). Until that `.glb` is placed in `apps/web-client/public/assets/characters/`, the factory will run the procedural fallback while all loader, skeleton-validation, equipment-slot, LOD, and animation-layer tests run against synthetic/fixture rigs.
- **100-Player GPU/CPU Budget:** 100 animated skinned meshes at full LOD0 will drop FPS on WebGL2/mobile. Mandatory mitigations in Phase 6: distance-based LOD0–LOD3, frustum culling, animation evaluation throttling (60 Hz near, 15–20 Hz mid, 5 Hz far), shared materials, and shadow caster caps (only nearest N players cast shadows).

## 5. Proposed Phase 1 Scope (Awaiting Approval)

**Phase 1 — Character Asset Foundation:**

- Define `ICharacterRig`, `SkeletonContract` (exact required bone names: `root`, `pelvis`, `spine`..`spine_02`, `neck`, `head`, `clavicle/upperarm/lowerarm/hand_l/r`, `thigh/calf/foot/toe_l/r`, plus weapon mount sockets `hand_r`, `hand_l`, `spine_weapon`, `spine_back`, `pelvis_holster`).
- Build `CharacterFactory` (GLB primary + `DetailedHumanoidRig` fallback adapter) and `SkeletonValidator` (automated unit tests verifying bone hierarchy & attachment sockets).
- Extend `apps/web-client/public/assets/manifest.json` with character LOD0–LOD3, skeleton version, and equipment slot metadata.
- Add unit tests for `CharacterFactory`, `SkeletonValidator`, and resource disposal.
