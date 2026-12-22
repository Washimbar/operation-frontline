import {
  Color3,
  MeshBuilder,
  PBRMetallicRoughnessMaterial,
  type Scene,
  type ShadowGenerator,
  TransformNode,
} from "@babylonjs/core";
import type { Vec3Like } from "@frontline/shared-types";

export interface AircraftFlightOptions {
  readonly rampOpen?: boolean;
  readonly gearRetracted?: boolean;
  readonly bankRad?: number;
  readonly pitchRad?: number;
}

/**
 * Manages the C-130-inspired military transport aircraft in Babylon.js:
 * async GLB hot-swap, 4-engine propeller rotation, rear cargo ramp animation,
 * landing gear retraction, and subtle aerodynamic banking/vibration.
 */
export class TransportAircraftController {
  readonly root: TransformNode;
  private readonly fallbackRoot: TransformNode;
  private glbRoot: TransformNode | null = null;
  private propellerNodes: TransformNode[] = [];
  private rampPivot: TransformNode | null = null;
  private gearNodes: TransformNode[] = [];
  private flightTime = 0;
  private rampAngle = 0;
  private gearProgress = 1; // 1 = retracted in flight

  constructor(scene: Scene) {
    this.root = new TransformNode("drop-aircraft-root", scene);
    this.fallbackRoot = new TransformNode("drop-aircraft-fallback", scene);
    this.fallbackRoot.parent = this.root;

    const mat = new PBRMetallicRoughnessMaterial("aircraft-fallback-mat", scene);
    mat.baseColor = new Color3(0.32, 0.36, 0.4);
    mat.metallic = 0.45;
    mat.roughness = 0.55;

    const fuselage = MeshBuilder.CreateBox(
      "ac-fallback-body",
      { width: 4.2, height: 3.6, depth: 28 },
      scene,
    );
    fuselage.material = mat;
    fuselage.parent = this.fallbackRoot;

    const wings = MeshBuilder.CreateBox(
      "ac-fallback-wings",
      { width: 38, height: 0.6, depth: 4.2 },
      scene,
    );
    wings.position.set(0, 1.4, 1);
    wings.material = mat;
    wings.parent = this.fallbackRoot;

    this.root.setEnabled(false);
  }

  attachGlb(instantiatedRoot: TransformNode, shadowGenerator: ShadowGenerator | null): void {
    if (this.glbRoot) {
      this.glbRoot.dispose();
    }
    this.glbRoot = instantiatedRoot;
    instantiatedRoot.parent = this.root;
    this.fallbackRoot.setEnabled(false);

    const children = instantiatedRoot.getChildTransformNodes(false);
    this.propellerNodes = children.filter((n) => {
      const lower = n.name.toLowerCase();
      return lower.includes("propeller_") && !lower.includes("blades");
    });
    this.rampPivot = children.find((n) => n.name.toLowerCase().includes("rearramp_pivot")) ?? null;
    this.gearNodes = children.filter((n) => {
      const lower = n.name.toLowerCase();
      return (
        (lower.includes("gear_nose") || lower.includes("gear_main")) &&
        !lower.includes("strut") &&
        !lower.includes("tire")
      );
    });

    for (const mesh of instantiatedRoot.getChildMeshes()) {
      mesh.receiveShadows = true;
      shadowGenerator?.addShadowCaster(mesh);
    }
  }

  sync(
    position: Vec3Like,
    yaw: number,
    visible: boolean,
    dtSeconds = 0.016,
    options: AircraftFlightOptions = {},
  ): void {
    this.root.setEnabled(visible);
    if (!visible) return;

    this.flightTime += dtSeconds;
    const vibrationY = Math.sin(this.flightTime * 22) * 0.04;
    const gentleRoll = (options.bankRad ?? 0) + Math.sin(this.flightTime * 0.7) * 0.025;
    const gentlePitch = (options.pitchRad ?? 0) + Math.cos(this.flightTime * 0.5) * 0.012;

    this.root.position.set(position.x, position.y + vibrationY, position.z);
    this.root.rotation.set(gentlePitch, yaw, gentleRoll);

    // Spin all 4 turboprop assemblies around their local forward axis (Z in glTF Y-up)
    const propSpin = dtSeconds * 28.0;
    for (let i = 0; i < this.propellerNodes.length; i += 1) {
      const prop = this.propellerNodes[i];
      if (!prop) continue;
      prop.rotationQuaternion = null;
      prop.rotation.z += i % 2 === 0 ? propSpin : -propSpin;
    }

    // Smoothly animate rear cargo ramp open during jump phase
    const targetRamp = options.rampOpen ? 0.42 : 0.0;
    this.rampAngle += (targetRamp - this.rampAngle) * Math.min(1, dtSeconds * 3.5);
    if (this.rampPivot) {
      this.rampPivot.rotationQuaternion = null;
      this.rampPivot.rotation.x = this.rampAngle;
    }

    // Smoothly retract landing gear into belly/sponsons during flight
    const targetGear = options.gearRetracted === false ? 0 : 1;
    this.gearProgress += (targetGear - this.gearProgress) * Math.min(1, dtSeconds * 2.5);
    for (const gear of this.gearNodes) {
      gear.setEnabled(this.gearProgress < 0.96);
      gear.scaling.set(1, Math.max(0.05, 1 - this.gearProgress), 1);
    }
  }

  dispose(): void {
    this.glbRoot?.dispose();
    this.glbRoot = null;
    this.root.dispose();
  }
}
