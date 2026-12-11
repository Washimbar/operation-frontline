import type { AbstractMesh, AnimationGroup, Skeleton, TransformNode } from "@babylonjs/core";
import type { CharacterAnimState } from "@frontline/game-animation";
import type { Vec3Like, WeaponCategory } from "@frontline/shared-types";

export interface OperatorCharacterAsset {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly skeletons: Skeleton[];
  readonly animations: AnimationGroup[];
  readonly attachments: {
    readonly rightHand: TransformNode | null;
    readonly leftHand: TransformNode | null;
    readonly backpack: TransformNode | null;
    readonly headgear: TransformNode | null;
    readonly holster: TransformNode | null;
  };
}

export const SKELETON_VERSION = "1.0.0";

export const REQUIRED_HUMANOID_BONES = [
  "root",
  "pelvis",
  "spine",
  "spine_01",
  "spine_02",
  "neck",
  "head",
  "clavicle_l",
  "upperarm_l",
  "lowerarm_l",
  "hand_l",
  "clavicle_r",
  "upperarm_r",
  "lowerarm_r",
  "hand_r",
  "thigh_l",
  "calf_l",
  "foot_l",
  "toe_l",
  "thigh_r",
  "calf_r",
  "foot_r",
  "toe_r",
] as const;

export const WEAPON_MOUNT_SOCKETS = [
  "hand_r",
  "hand_l",
  "spine_weapon",
  "spine_back",
  "pelvis_holster",
] as const;

export type WeaponMountSocket = (typeof WEAPON_MOUNT_SOCKETS)[number];

export type EquipmentSlot =
  | "helmet"
  | "goggles"
  | "nvg"
  | "headset"
  | "mask"
  | "vest"
  | "backpack"
  | "belt"
  | "gloves"
  | "boots";

export interface EquipmentItemConfig {
  readonly assetId: string;
  readonly slot: EquipmentSlot;
  readonly glbUrl?: string | null;
  readonly localPosition?: Vec3Like;
  readonly localRotation?: Vec3Like;
  readonly localScale?: Vec3Like;
  readonly incompatibleSlots?: readonly EquipmentSlot[];
}

export interface CharacterAppearanceConfig {
  readonly operatorId: string;
  readonly bodyType: "male" | "female";
  readonly skinToneHex: string;
  readonly camouflage: "woodland" | "urban" | "desert";
  readonly equipment: readonly EquipmentItemConfig[];
}

export type LodTier = 0 | 1 | 2 | 3;

export interface SkeletonValidationResult {
  readonly valid: boolean;
  readonly missingBones: readonly string[];
  readonly matchedCount: number;
  readonly totalRequired: number;
}

const BONE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  lowerarm_l: ["forearm_l"],
  lowerarm_r: ["forearm_r"],
};

export function validateSkeleton(skeleton: Pick<Skeleton, "bones">): SkeletonValidationResult {
  const present = new Set(skeleton.bones.map((b) => b.name.toLowerCase()));
  const missingBones: string[] = [];

  for (const boneName of REQUIRED_HUMANOID_BONES) {
    const candidates = [boneName, ...(BONE_ALIASES[boneName] ?? [])];
    // Accept exact canonical names, forearm/lowerarm equivalents, or Mixamo-prefixed names
    const found = candidates.some(
      (cand) =>
        present.has(cand) ||
        [...present].some((n) => n.endsWith(cand) || n.includes(cand.replace("_", ""))),
    );
    if (!found) {
      missingBones.push(boneName);
    }
  }

  return {
    valid: missingBones.length === 0,
    missingBones,
    matchedCount: REQUIRED_HUMANOID_BONES.length - missingBones.length,
    totalRequired: REQUIRED_HUMANOID_BONES.length,
  };
}

export interface CharacterPoseInput {
  readonly position: Vec3Like;
  readonly yaw: number;
  readonly pitch: number;
  readonly crouching: boolean;
  readonly prone: boolean;
  readonly moveSpeed: number;
  readonly timeSeconds: number;
  readonly muzzleFlashActive: boolean;
  readonly animState?: CharacterAnimState;
}

export interface ICharacterRig {
  readonly id: string;
  readonly isGlbBacked: boolean;
  readonly root: TransformNode;
  readonly weaponHolder: TransformNode;
  setActiveWeapon(category: WeaponCategory): void;
  setVisible(visible: boolean): void;
  setLodTier(tier: LodTier): void;
  syncPose(pose: CharacterPoseInput): void;
  dispose(): void;
}
