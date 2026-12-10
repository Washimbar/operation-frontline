import type { Vec3Like } from "@frontline/shared-types";

import type { LodTier } from "./CharacterTypes.js";

export interface CharacterLodDecision {
  readonly id: string;
  readonly distance: number;
  readonly lodTier: LodTier;
  readonly culled: boolean;
  readonly castShadow: boolean;
  readonly shouldEvaluateAnimation: boolean;
}

export interface LodThresholds {
  readonly lod0MaxDist: number;
  readonly lod1MaxDist: number;
  readonly lod2MaxDist: number;
  readonly cullDist: number;
  readonly maxShadowCasters: number;
}

export const DEFAULT_LOD_THRESHOLDS: LodThresholds = {
  lod0MaxDist: 28,
  lod1MaxDist: 70,
  lod2MaxDist: 140,
  cullDist: 260,
  maxShadowCasters: 12,
};

/**
 * Distance-based LOD0–LOD3 + animation evaluation throttling + shadow-caster budget manager
 * designed to keep 100-player Battle Royale matches within frame budgets.
 */
export class CharacterLodManager {
  private readonly thresholds: LodThresholds;
  private frameCounter = 0;

  constructor(thresholds: LodThresholds = DEFAULT_LOD_THRESHOLDS) {
    this.thresholds = thresholds;
  }

  evaluateBatch(
    cameraPos: Vec3Like,
    characters: readonly { readonly id: string; readonly position: Vec3Like }[],
  ): CharacterLodDecision[] {
    this.frameCounter += 1;

    const withDist = characters.map((c) => ({
      id: c.id,
      distance: Math.hypot(
        c.position.x - cameraPos.x,
        c.position.y - cameraPos.y,
        c.position.z - cameraPos.z,
      ),
    }));

    // Sort nearest-first to allocate shadow caster budget fairly to closest threats
    withDist.sort((a, b) => a.distance - b.distance);

    let shadowsAssigned = 0;
    return withDist.map((entry, idx) => {
      const d = entry.distance;
      const culled = d > this.thresholds.cullDist;

      let lodTier: LodTier = 3;
      let animModulo = 12;
      if (d <= this.thresholds.lod0MaxDist) {
        lodTier = 0;
        animModulo = 1; // Every frame
      } else if (d <= this.thresholds.lod1MaxDist) {
        lodTier = 1;
        animModulo = 3; // ~20 Hz at 60 FPS
      } else if (d <= this.thresholds.lod2MaxDist) {
        lodTier = 2;
        animModulo = 6; // ~10 Hz at 60 FPS
      }

      const castShadow =
        !culled && lodTier === 0 && shadowsAssigned < this.thresholds.maxShadowCasters;
      if (castShadow) {
        shadowsAssigned += 1;
      }

      const shouldEvaluateAnimation = !culled && (this.frameCounter + idx) % animModulo === 0;

      return {
        id: entry.id,
        distance: d,
        lodTier,
        culled,
        castShadow,
        shouldEvaluateAnimation,
      };
    });
  }
}
