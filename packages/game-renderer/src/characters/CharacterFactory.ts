import {
  type AssetContainer,
  Color3,
  type Mesh,
  type Scene,
  type ShadowGenerator,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { CharacterAnimationController, findRightHandBone } from "@frontline/game-animation";
import type { WeaponCategory } from "@frontline/shared-types";

import { type DetailedHumanoidRig, createDetailedOperatorRig } from "../soldier.js";
import type { CharacterPoseInput, ICharacterRig, LodTier } from "./CharacterTypes.js";

class ProceduralCharacterRigAdapter implements ICharacterRig {
  readonly id: string;
  readonly isGlbBacked = false;
  readonly root: TransformNode;
  readonly weaponHolder: TransformNode;
  private readonly rig: DetailedHumanoidRig;
  private lodTier: LodTier = 0;

  constructor(id: string, rig: DetailedHumanoidRig) {
    this.id = id;
    this.rig = rig;
    this.root = rig.root;
    this.weaponHolder = rig.weaponHolder;
  }

  setActiveWeapon(category: WeaponCategory): void {
    for (const [key, node] of this.rig.weaponMeshes.entries()) {
      node.setEnabled(key === category);
    }
  }

  setVisible(visible: boolean): void {
    this.root.setEnabled(visible);
  }

  setLodTier(tier: LodTier): void {
    this.lodTier = tier;
    this.weaponHolder.setEnabled(tier <= 2);
  }

  syncPose(pose: CharacterPoseInput): void {
    this.rig.root.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.rig.root.rotation.y = pose.yaw;

    if (this.lodTier >= 3) {
      this.rig.muzzleFlash.setEnabled(false);
      return;
    }

    const freq = pose.moveSpeed > 5 ? 11.5 : 7.5;
    const stride = pose.moveSpeed > 0.2 ? Math.sin(pose.timeSeconds * freq) * 0.55 : 0;
    const kneeBend =
      pose.moveSpeed > 0.2 ? Math.max(0, Math.cos(pose.timeSeconds * freq)) * 0.55 : 0;

    if (pose.prone) {
      this.rig.bodyPivot.rotation.set(Math.PI / 2 - 0.1, 0, 0);
      this.rig.bodyPivot.position.set(0, 0.22, -0.78);
      this.rig.headPivot.rotation.x = -Math.PI / 2 + 0.22 - pose.pitch * 0.5;
      this.rig.hipL.rotation.x = stride * 0.2;
      this.rig.hipR.rotation.x = -stride * 0.2;
      this.rig.kneeL.rotation.x = 0.25;
      this.rig.kneeR.rotation.x = 0.25;
      this.rig.weaponHolder.rotation.x = -Math.PI / 2 + 0.1 - pose.pitch;
    } else if (pose.crouching) {
      this.rig.bodyPivot.rotation.set(0.16, 0, 0);
      this.rig.bodyPivot.position.set(0, -0.34, 0);
      this.rig.headPivot.rotation.x = -0.14 - pose.pitch * 0.6;
      this.rig.hipL.rotation.x = -0.85 + stride * 0.45;
      this.rig.kneeL.rotation.x = 1.25;
      this.rig.hipR.rotation.x = -0.55 - stride * 0.45;
      this.rig.kneeR.rotation.x = 1.05;
      this.rig.weaponHolder.rotation.x = -pose.pitch - 0.16;
    } else {
      this.rig.bodyPivot.rotation.set(0, 0, 0);
      this.rig.bodyPivot.position.set(0, 0, 0);
      this.rig.headPivot.rotation.x = -pose.pitch * 0.6;
      this.rig.hipL.rotation.x = stride;
      this.rig.kneeL.rotation.x = stride < 0 ? kneeBend : 0.08;
      this.rig.hipR.rotation.x = -stride;
      this.rig.kneeR.rotation.x = stride > 0 ? kneeBend : 0.08;
      this.rig.weaponHolder.rotation.x = -pose.pitch;
    }

    this.rig.muzzleFlash.setEnabled(pose.muzzleFlashActive);
  }

  dispose(): void {
    this.root.dispose(false, true);
  }
}

class GlbCharacterRigAdapter implements ICharacterRig {
  readonly id: string;
  readonly isGlbBacked = true;
  readonly root: TransformNode;
  readonly weaponHolder: TransformNode;
  private readonly socketNode: TransformNode | null;
  private readonly animator: CharacterAnimationController;

  constructor(id: string, scene: Scene, container: AssetContainer) {
    this.id = id;
    this.root = new TransformNode(`glb-char-${id}`, scene);
    this.weaponHolder = new TransformNode(`glb-weap-${id}`, scene);
    this.weaponHolder.parent = this.root;

    const instantiated = container.instantiateModelsToScene((s) => `${id}-${s}`, false, {
      doNotInstantiate: false,
    });
    for (const node of instantiated.rootNodes) {
      node.parent = this.root;
    }

    const socketNeedles = ["socket_weapon_primary", "socket_weapon_right", "socket_right_hand"];
    const socketNode =
      this.root
        .getChildTransformNodes(false)
        .find((n) => socketNeedles.some((s) => n.name.toLowerCase().includes(s))) ?? null;
    this.socketNode = socketNode;
    if (socketNode) {
      this.weaponHolder.parent = this.root;
      this.weaponHolder.rotationQuaternion = null;
      this.weaponHolder.scaling.set(1, 1, 1);
      this.weaponHolder.position.set(0.118, 1.325, 0.375);
      this.weaponHolder.rotation.set(0, 0, 0);
    } else {
      const skeleton = instantiated.skeletons[0];
      if (skeleton) {
        const handBone = findRightHandBone(skeleton);
        const firstMesh = instantiated.rootNodes[0] as Mesh | undefined;
        if (handBone && firstMesh) {
          this.weaponHolder.attachToBone(handBone, firstMesh);
        }
      }
    }

    this.animator = new CharacterAnimationController(instantiated.animationGroups);
  }

  setActiveWeapon(_category: WeaponCategory): void {
    // Managed by attached weapon meshes on weaponHolder
  }

  setVisible(visible: boolean): void {
    this.root.setEnabled(visible);
  }

  setLodTier(tier: LodTier): void {
    this.weaponHolder.setEnabled(tier <= 2);
  }

  syncPose(pose: CharacterPoseInput): void {
    this.root.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.root.rotation.y = pose.yaw;
    if (pose.animState) {
      this.animator.setState(pose.animState);
    }
    if (this.socketNode) {
      const invRoot = this.root.computeWorldMatrix(true).clone().invert();
      this.socketNode.computeWorldMatrix(true);
      this.weaponHolder.position.copyFrom(
        Vector3.TransformCoordinates(this.socketNode.getAbsolutePosition(), invRoot),
      );
      this.weaponHolder.rotationQuaternion = null;
      if (pose.animState === "sprint") {
        this.weaponHolder.rotation.set(0.28, -0.62, 0);
      } else if (pose.prone) {
        this.weaponHolder.rotation.set(Math.max(-0.35, Math.min(0.25, -pose.pitch)), 0, 0);
      } else {
        this.weaponHolder.rotation.set(-pose.pitch, 0, 0);
      }
    }
  }

  dispose(): void {
    this.animator.dispose();
    this.root.dispose(false, true);
  }
}

/**
 * Hybrid Character Factory: instantiates validated GLB characters when an AssetContainer
 * is available, and seamlessly falls back to the detailed procedural operator otherwise.
 */
export class CharacterFactory {
  private readonly scene: Scene;
  private readonly shadowGenerator: ShadowGenerator | null;

  constructor(scene: Scene, shadowGenerator: ShadowGenerator | null) {
    this.scene = scene;
    this.shadowGenerator = shadowGenerator;
  }

  createCharacter(
    id: string,
    options: {
      readonly isEnemy: boolean;
      readonly glbContainer?: AssetContainer | null;
      readonly castShadows?: boolean;
    },
  ): ICharacterRig {
    if (options.glbContainer) {
      return new GlbCharacterRigAdapter(id, this.scene, options.glbContainer);
    }

    const accent = options.isEnemy ? new Color3(0.55, 0.22, 0.2) : new Color3(0.32, 0.36, 0.28);
    const rig = createDetailedOperatorRig(
      this.scene,
      id,
      accent,
      options.isEnemy,
      options.castShadows ? this.shadowGenerator : null,
    );
    return new ProceduralCharacterRigAdapter(id, rig);
  }
}
