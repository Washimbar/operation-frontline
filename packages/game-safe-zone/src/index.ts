import type { SeededRng } from "@frontline/game-core";
import type { Vec3Like } from "@frontline/shared-types";

export interface SafeZonePhaseConfig {
  readonly targetRadius: number;
  readonly waitSeconds: number;
  readonly shrinkSeconds: number;
  readonly damagePerSecond: number;
}

export type SafeZoneStage = "waiting" | "shrinking" | "closed";

export interface SafeZoneSnapshot {
  readonly phaseIndex: number;
  readonly totalPhases: number;
  readonly stage: SafeZoneStage;
  readonly timerSeconds: number;
  readonly currentCenterX: number;
  readonly currentCenterZ: number;
  readonly currentRadius: number;
  readonly targetCenterX: number;
  readonly targetCenterZ: number;
  readonly targetRadius: number;
  readonly damagePerSecond: number;
}

export const DEFAULT_SAFE_ZONE_PHASES: readonly SafeZonePhaseConfig[] = [
  { targetRadius: 86, waitSeconds: 22, shrinkSeconds: 26, damagePerSecond: 2 },
  { targetRadius: 48, waitSeconds: 18, shrinkSeconds: 24, damagePerSecond: 4 },
  { targetRadius: 22, waitSeconds: 14, shrinkSeconds: 20, damagePerSecond: 8 },
  { targetRadius: 6, waitSeconds: 10, shrinkSeconds: 16, damagePerSecond: 14 },
  { targetRadius: 0, waitSeconds: 8, shrinkSeconds: 12, damagePerSecond: 20 },
];

export class SafeZoneController {
  private readonly phases: readonly SafeZonePhaseConfig[];
  private readonly rng: SeededRng;
  private phaseIndex = 0;
  private stage: SafeZoneStage = "waiting";
  private timerSeconds: number;

  private startCenterX = 0;
  private startCenterZ = 0;
  private startRadius: number;

  private currentCenterX = 0;
  private currentCenterZ = 0;
  private currentRadius: number;

  private targetCenterX = 0;
  private targetCenterZ = 0;
  private targetRadius: number;

  constructor(
    initialRadius: number,
    rng: SeededRng,
    phases: readonly SafeZonePhaseConfig[] = DEFAULT_SAFE_ZONE_PHASES,
  ) {
    if (phases.length === 0) {
      throw new Error("SafeZoneController requires at least one phase");
    }
    this.phases = phases;
    this.rng = rng;
    this.startRadius = initialRadius;
    this.currentRadius = initialRadius;
    const first = phases[0];
    if (!first) {
      throw new Error("Missing first safe zone phase");
    }
    this.timerSeconds = first.waitSeconds;
    this.targetRadius = first.targetRadius;
    this.pickNextTargetCenter(initialRadius, first.targetRadius);
  }

  private pickNextTargetCenter(parentRadius: number, nextRadius: number): void {
    const maxOffset = Math.max(0, (parentRadius - nextRadius) * 0.55);
    const angle = this.rng.nextFloat() * Math.PI * 2;
    const dist = this.rng.nextFloat() * maxOffset;
    this.targetCenterX = this.currentCenterX + Math.cos(angle) * dist;
    this.targetCenterZ = this.currentCenterZ + Math.sin(angle) * dist;
  }

  step(dtSeconds: number): void {
    if (this.stage === "closed") return;
    const phase = this.phases[this.phaseIndex];
    if (!phase) {
      this.stage = "closed";
      return;
    }

    this.timerSeconds -= dtSeconds;
    if (this.stage === "waiting") {
      if (this.timerSeconds <= 0) {
        this.stage = "shrinking";
        this.startCenterX = this.currentCenterX;
        this.startCenterZ = this.currentCenterZ;
        this.startRadius = this.currentRadius;
        this.timerSeconds = phase.shrinkSeconds;
      }
      return;
    }

    // Shrinking
    const elapsed = Math.min(phase.shrinkSeconds, phase.shrinkSeconds - this.timerSeconds);
    const t = phase.shrinkSeconds > 0 ? Math.max(0, Math.min(1, elapsed / phase.shrinkSeconds)) : 1;
    this.currentCenterX = this.startCenterX + (this.targetCenterX - this.startCenterX) * t;
    this.currentCenterZ = this.startCenterZ + (this.targetCenterZ - this.startCenterZ) * t;
    this.currentRadius = this.startRadius + (this.targetRadius - this.startRadius) * t;

    if (this.timerSeconds <= 0) {
      this.currentCenterX = this.targetCenterX;
      this.currentCenterZ = this.targetCenterZ;
      this.currentRadius = this.targetRadius;
      this.phaseIndex += 1;

      const next = this.phases[this.phaseIndex];
      if (!next) {
        this.stage = "closed";
        this.timerSeconds = 0;
      } else {
        this.stage = "waiting";
        this.timerSeconds = next.waitSeconds;
        this.targetRadius = next.targetRadius;
        this.pickNextTargetCenter(this.currentRadius, next.targetRadius);
      }
    }
  }

  isInside(position: Pick<Vec3Like, "x" | "z">): boolean {
    const dist = Math.hypot(position.x - this.currentCenterX, position.z - this.currentCenterZ);
    return dist <= this.currentRadius;
  }

  getDamagePerSecond(): number {
    const phase = this.phases[Math.min(this.phaseIndex, this.phases.length - 1)];
    return phase?.damagePerSecond ?? 20;
  }

  getSnapshot(): SafeZoneSnapshot {
    return {
      phaseIndex: Math.min(this.phaseIndex + 1, this.phases.length),
      totalPhases: this.phases.length,
      stage: this.stage,
      timerSeconds: Math.max(0, this.timerSeconds),
      currentCenterX: this.currentCenterX,
      currentCenterZ: this.currentCenterZ,
      currentRadius: this.currentRadius,
      targetCenterX: this.targetCenterX,
      targetCenterZ: this.targetCenterZ,
      targetRadius: this.targetRadius,
      damagePerSecond: this.getDamagePerSecond(),
    };
  }
}

