export interface FixedTimestepOptions {
  readonly tickRateHz: number;
  /** Maximum elapsed time accepted per advance call (prevents spiral of death). */
  readonly maxFrameDeltaSeconds: number;
}

export interface AdvanceResult {
  readonly stepsExecuted: number;
  /** Interpolation fraction in [0, 1) representing leftover time toward the next tick. */
  readonly alpha: number;
  readonly currentTick: number;
}

export class FixedTimestepLoop {
  readonly fixedDeltaSeconds: number;
  private readonly maxFrameDeltaSeconds: number;
  private accumulatorSeconds = 0;
  private tick = 0;

  constructor(options: FixedTimestepOptions) {
    if (options.tickRateHz <= 0 || !Number.isFinite(options.tickRateHz)) {
      throw new RangeError("tickRateHz must be a positive finite number");
    }
    if (options.maxFrameDeltaSeconds <= 0 || !Number.isFinite(options.maxFrameDeltaSeconds)) {
      throw new RangeError("maxFrameDeltaSeconds must be a positive finite number");
    }
    this.fixedDeltaSeconds = 1 / options.tickRateHz;
    this.maxFrameDeltaSeconds = options.maxFrameDeltaSeconds;
  }

  get currentTick(): number {
    return this.tick;
  }

  reset(): void {
    this.accumulatorSeconds = 0;
    this.tick = 0;
  }

  advance(
    frameDeltaSeconds: number,
    onStep: (dtSeconds: number, tick: number) => void,
  ): AdvanceResult {
    if (!Number.isFinite(frameDeltaSeconds) || frameDeltaSeconds < 0) {
      throw new RangeError("frameDeltaSeconds must be a non-negative finite number");
    }

    const clamped = Math.min(frameDeltaSeconds, this.maxFrameDeltaSeconds);
    this.accumulatorSeconds += clamped;

    let stepsExecuted = 0;
    while (this.accumulatorSeconds >= this.fixedDeltaSeconds) {
      this.tick += 1;
      onStep(this.fixedDeltaSeconds, this.tick);
      this.accumulatorSeconds -= this.fixedDeltaSeconds;
      stepsExecuted += 1;
    }

    return {
      stepsExecuted,
      alpha: this.accumulatorSeconds / this.fixedDeltaSeconds,
      currentTick: this.tick,
    };
  }
}
