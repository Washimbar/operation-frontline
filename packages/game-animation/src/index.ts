import {
  type AnimationGroup,
  type AssetContainer,
  type Bone,
  LoadAssetContainerAsync,
  type Scene,
  type Skeleton,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF/index.js";
import type { DeploymentState } from "@frontline/game-player";

export type CharacterAnimState =
  | "idle"
  | "walk"
  | "sprint"
  | "crouch_idle"
  | "crouch_walk"
  | "prone_idle"
  | "prone_crawl"
  | "jump"
  | "fall"
  | "parachute"
  | "dead";

export interface AnimStateInput {
  readonly alive: boolean;
  readonly deploymentState: DeploymentState;
  readonly grounded: boolean;
  readonly crouching: boolean;
  readonly prone: boolean;
  readonly sprinting: boolean;
  readonly horizontalSpeed: number;
}

export type UpperBodyActionState = "none" | "aim_ads" | "firing" | "reloading";

export function resolveUpperBodyAction(input: {
  readonly reloading: boolean;
  readonly firing: boolean;
  readonly aiming: boolean;
}): UpperBodyActionState {
  if (input.reloading) return "reloading";
  if (input.firing) return "firing";
  if (input.aiming) return "aim_ads";
  return "none";
}

export function resolveAnimationState(input: AnimStateInput): CharacterAnimState {
  if (!input.alive) return "dead";
  if (input.deploymentState === "parachuting") return "parachute";
  if (input.deploymentState === "freefall" || input.deploymentState === "aircraft") return "fall";
  if (!input.grounded) return "jump";

  const moving = input.horizontalSpeed > 0.25;
  if (input.prone) {
    return moving ? "prone_crawl" : "prone_idle";
  }
  if (input.crouching) {
    return moving ? "crouch_walk" : "crouch_idle";
  }
  if (moving && input.sprinting) {
    return "sprint";
  }
  return moving ? "walk" : "idle";
}

const CLIP_MATCHERS: Readonly<Record<CharacterAnimState, readonly string[]>> = {
  idle: ["rifle_idle", "idle", "stand"],
  walk: ["rifle_walk", "walk", "run_forward", "run"],
  sprint: ["sprint", "rifle_run", "fast_run", "run"],
  crouch_idle: ["crouch_idle", "crouching_idle", "crouch"],
  crouch_walk: ["crouch_walk", "crouch_forward", "crouch"],
  prone_idle: ["prone_idle", "prone"],
  prone_crawl: ["prone_crawl", "crawl", "prone"],
  jump: ["jump", "air"],
  fall: ["fall", "freefall", "air"],
  parachute: ["parachute", "hang", "fall"],
  dead: ["death", "dead", "die"],
};

const UPPER_BODY_CLIP_MATCHERS: Readonly<
  Record<Exclude<UpperBodyActionState, "none">, readonly string[]>
> = {
  aim_ads: ["rifle_aim", "aim_ads", "aim"],
  firing: ["rifle_fire", "fire", "shoot"],
  reloading: ["reload"],
};

export function matchUpperBodyClip(
  groups: readonly AnimationGroup[],
  action: UpperBodyActionState,
): AnimationGroup | null {
  if (action === "none") return null;
  for (const needle of UPPER_BODY_CLIP_MATCHERS[action]) {
    const found = groups.find((g) => g.name.toLowerCase().includes(needle));
    if (found) return found;
  }
  return null;
}

export function matchAnimationClip(
  groups: readonly AnimationGroup[],
  state: CharacterAnimState,
): AnimationGroup | null {
  const candidates = CLIP_MATCHERS[state];
  for (const needle of candidates) {
    const found = groups.find((g) => g.name.toLowerCase().includes(needle));
    if (found) return found;
  }
  return groups[0] ?? null;
}

export function findRightHandBone(skeleton: Skeleton): Bone | null {
  const needles = ["righthand", "right_hand", "hand_r", "hand.r", "r_hand"];
  for (const bone of skeleton.bones) {
    const lower = bone.name.toLowerCase();
    if (needles.some((n) => lower.includes(n))) {
      return bone;
    }
  }
  return null;
}

export class CharacterAnimationController {
  private readonly groups: readonly AnimationGroup[];
  private currentState: CharacterAnimState | null = null;
  private activeGroup: AnimationGroup | null = null;

  constructor(groups: readonly AnimationGroup[]) {
    this.groups = groups;
    for (const group of groups) {
      group.enableBlending = true;
      group.blendingSpeed = 0.08;
      group.stop();
    }
  }

  getState(): CharacterAnimState | null {
    return this.currentState;
  }

  setState(next: CharacterAnimState): void {
    if (next === this.currentState) return;
    this.currentState = next;

    const target = matchAnimationClip(this.groups, next);
    if (target === this.activeGroup) return;

    if (this.activeGroup) {
      this.activeGroup.stop();
    }
    this.activeGroup = target;
    if (target) {
      const loop = next !== "dead" && next !== "jump";
      target.start(loop, 1.0);
    }
  }

  dispose(): void {
    for (const group of this.groups) {
      group.stop();
    }
    this.activeGroup = null;
    this.currentState = null;
  }
}

export interface CharacterAssetManifest {
  readonly soldierModel: string | null;
}

/**
 * Reads the character manifest and loads a rigged glTF/GLB human character AssetContainer
 * when configured. Returns null cleanly (without 404 network errors) when using procedural fallback.
 */
export async function tryLoadCharacterContainer(
  scene: Scene,
  manifestOrModelUrl: string,
): Promise<AssetContainer | null> {
  if (typeof fetch === "undefined") {
    return null;
  }
  try {
    let modelUrl = manifestOrModelUrl;
    if (manifestOrModelUrl.endsWith(".json")) {
      const res = await fetch(manifestOrModelUrl);
      if (!res.ok) return null;
      const manifest = (await res.json()) as Partial<CharacterAssetManifest>;
      if (!manifest.soldierModel) return null;
      modelUrl = manifest.soldierModel;
    }
    return await LoadAssetContainerAsync(modelUrl, scene);
  } catch {
    return null;
  }
}
