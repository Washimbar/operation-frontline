import type { TransformNode } from "@babylonjs/core";

export type ParachuteVisualPhase =
  | "AIRCRAFT"
  | "FREEFALL"
  | "DEPLOYING"
  | "INFLATING"
  | "GLIDING"
  | "LANDING"
  | "LANDED";

export interface ParachuteVisualState {
  readonly phase: ParachuteVisualPhase;
  readonly inflation: number; // 0..1
  readonly bankRad: number;
  readonly pitchRad: number;
  readonly timeSeconds: number;
}

/**
 * Drives the 5-stage visual deployment, progressive canopy inflation, slider descent,
 * pilot-chute/D-bag visibility, steering bank, and landing collapse on the 9-cell GLB.
 */
export class ParachuteController {
  private readonly root: TransformNode;
  private canopyRoot: TransformNode | null = null;
  private sliderNode: TransformNode | null = null;
  private pilotNode: TransformNode | null = null;
  private bagNode: TransformNode | null = null;

  constructor(root: TransformNode) {
    this.root = root;
  }

  bindGlbHierarchy(glbRoot: TransformNode): void {
    const nodes = glbRoot.getChildTransformNodes(false);
    this.canopyRoot = nodes.find((n) => n.name.toLowerCase().includes("canopy_root")) ?? null;
    this.sliderNode = nodes.find((n) => n.name.toLowerCase().includes("slider_node")) ?? null;
    this.pilotNode = nodes.find((n) => n.name.toLowerCase().includes("pilotchute_node")) ?? null;
    this.bagNode = nodes.find((n) => n.name.toLowerCase().includes("deploybag_node")) ?? null;
  }

  update(state: ParachuteVisualState): void {
    const visible =
      state.phase === "DEPLOYING" ||
      state.phase === "INFLATING" ||
      state.phase === "GLIDING" ||
      state.phase === "LANDING";

    this.root.setEnabled(visible);
    if (!visible) return;

    const flutter = Math.sin(state.timeSeconds * 7.5) * 0.018;
    const sway = Math.sin(state.timeSeconds * 2.1) * 0.032;

    this.root.rotation.set(state.pitchRad * 0.65 + flutter, 0, state.bankRad + sway);

    // Progressive canopy unfolding & inflation scaling (never pops instantly to 100%)
    if (this.canopyRoot) {
      let sx = 1;
      let sy = 1;
      let sz = 1;
      if (state.phase === "DEPLOYING") {
        sx = 0.24;
        sy = 0.55;
        sz = 0.28;
      } else if (state.phase === "INFLATING") {
        const t = Math.max(0.15, Math.min(1, state.inflation));
        const ease = 1 - Math.pow(1 - t, 3);
        sx = 0.24 + ease * 0.76;
        sy = 0.55 + ease * 0.45;
        sz = 0.28 + ease * 0.72;
      } else if (state.phase === "LANDING") {
        sx = 0.94;
        sy = 0.88;
        sz = 0.92;
      }
      this.canopyRoot.scaling.set(sx + flutter, sy, sz);
    }

    // Fabric slider travels down the suspension lines as canopy inflates
    if (this.sliderNode) {
      const slide = state.phase === "DEPLOYING" ? 0 : state.inflation;
      this.sliderNode.position.y = 3.1 - slide * 1.45;
    }

    // Pilot chute & deployment bag visible primarily during deploying/inflating
    if (this.pilotNode) {
      this.pilotNode.setEnabled(state.phase === "DEPLOYING" || state.phase === "INFLATING");
      this.pilotNode.rotation.z = Math.sin(state.timeSeconds * 11) * 0.14;
    }
    if (this.bagNode) {
      this.bagNode.setEnabled(state.phase === "DEPLOYING");
    }
  }
}

