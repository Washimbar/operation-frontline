import { MeshBuilder, type Scene, TransformNode } from "@babylonjs/core";

import type { CharacterMaterials } from "./CharacterMaterials.js";

/**
 * Dedicated First-Person Arms & Gloved Hands rig attached to the weapon viewmodel.
 * Shares the player's weapon, stance, and reload state without exposing the TPS body.
 */
export class FpsArmRig {
  readonly root: TransformNode;

  constructor(scene: Scene, viewModelRoot: TransformNode, materials: CharacterMaterials) {
    this.root = new TransformNode("fps-arms-root", scene);
    this.root.parent = viewModelRoot;

    // Left support forearm & gloved hand under rifle handguard
    const leftForearm = MeshBuilder.CreateCapsule(
      "fps-arm-l",
      { radius: 0.044, height: 0.34, tessellation: 10 },
      scene,
    );
    leftForearm.position.set(-0.14, -0.11, -0.05);
    leftForearm.rotation.set(1.22, 0.48, 0.22);
    leftForearm.material = materials.fabricWoodland;
    leftForearm.parent = this.root;

    const leftGlove = MeshBuilder.CreateSphere(
      "fps-glove-l",
      { diameter: 0.088, segments: 10 },
      scene,
    );
    leftGlove.position.set(-0.02, -0.045, 0.14);
    leftGlove.material = materials.leather;
    leftGlove.parent = this.root;

    // Right trigger forearm & gloved hand on pistol grip
    const rightForearm = MeshBuilder.CreateCapsule(
      "fps-arm-r",
      { radius: 0.044, height: 0.32, tessellation: 10 },
      scene,
    );
    rightForearm.position.set(0.11, -0.14, -0.2);
    rightForearm.rotation.set(1.3, -0.25, -0.12);
    rightForearm.material = materials.fabricWoodland;
    rightForearm.parent = this.root;

    const rightGlove = MeshBuilder.CreateSphere(
      "fps-glove-r",
      { diameter: 0.086, segments: 10 },
      scene,
    );
    rightGlove.position.set(0.015, -0.085, -0.09);
    rightGlove.material = materials.leather;
    rightGlove.parent = this.root;
  }

  dispose(): void {
    this.root.dispose(false, true);
  }
}
