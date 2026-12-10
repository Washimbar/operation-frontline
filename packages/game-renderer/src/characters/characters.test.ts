import { NullEngine, Scene } from "@babylonjs/core";
import { describe, expect, it } from "vitest";

import { CharacterEquipment } from "./CharacterEquipment.js";
import { CharacterFactory } from "./CharacterFactory.js";
import { CharacterLodManager } from "./CharacterLOD.js";
import { CharacterMaterials } from "./CharacterMaterials.js";
import { REQUIRED_HUMANOID_BONES, validateSkeleton } from "./CharacterTypes.js";

describe("Ultra-Realistic Hybrid Character Framework", () => {
  it("validates canonical humanoid skeletons and reports missing bones", () => {
    const validSkel = { bones: REQUIRED_HUMANOID_BONES.map((name) => ({ name })) } as never;
    const validRes = validateSkeleton(validSkel);
    expect(validRes.valid).toBe(true);
    expect(validRes.missingBones).toEqual([]);

    const partialSkel = { bones: [{ name: "root" }, { name: "head" }] } as never;
    const partialRes = validateSkeleton(partialSkel);
    expect(partialRes.valid).toBe(false);
    expect(partialRes.missingBones.length).toBe(REQUIRED_HUMANOID_BONES.length - 2);
  });

  it("enforces modular equipment slot compatibility", () => {
    const eq = new CharacterEquipment();
    eq.equip({ assetId: "goggles-01", slot: "goggles" });
    const detached = eq.equip({
      assetId: "mask-full-01",
      slot: "mask",
      incompatibleSlots: ["goggles"],
    });
    expect(detached).toEqual(["goggles"]);
    expect(eq.get("goggles")).toBeUndefined();
    expect(eq.get("mask")?.assetId).toBe("mask-full-01");
  });

  it("evaluates 100-player LOD0-LOD3 tiers, animation throttling, and shadow caster budget", () => {
    const lod = new CharacterLodManager();
    const players = Array.from({ length: 100 }, (_, i) => ({
      id: `p-${i}`,
      position: { x: i * 3, y: 0, z: 0 },
    }));

    const decisions = lod.evaluateBatch({ x: 0, y: 0, z: 0 }, players);
    expect(decisions.length).toBe(100);

    const shadows = decisions.filter((d) => d.castShadow).length;
    expect(shadows).toBeLessThanOrEqual(12);
    expect(decisions.some((d) => d.lodTier === 0)).toBe(true);
    expect(decisions.some((d) => d.lodTier === 1)).toBe(true);
    expect(decisions.some((d) => d.lodTier === 2)).toBe(true);
    expect(decisions.some((d) => d.culled)).toBe(true);
  });

  it("creates and disposes characters cleanly via CharacterFactory with shared materials", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const materials = new CharacterMaterials(scene);
    const factory = new CharacterFactory(scene, null);

    expect(materials.getMaterialCount()).toBe(9);

    const rig = factory.createCharacter("op-1", { isEnemy: false });
    expect(rig.isGlbBacked).toBe(false);
    rig.setActiveWeapon("sniper_rifle");
    rig.setLodTier(1);
    rig.syncPose({
      position: { x: 1, y: 0, z: 2 },
      yaw: 0.5,
      pitch: 0,
      crouching: false,
      prone: false,
      moveSpeed: 4,
      timeSeconds: 1,
      muzzleFlashActive: false,
    });

    rig.dispose();
    materials.dispose();
    scene.dispose();
    engine.dispose();
  });
});
