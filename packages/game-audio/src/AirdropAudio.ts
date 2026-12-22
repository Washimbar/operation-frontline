/**
 * Layered airdrop soundscape controller:
 * - Hydraulic rear cargo ramp opening sound
 * - Jump exit air-rush whoosh
 * - Smooth distance-attenuated aircraft engine flyby (cabin -> exterior fade)
 * - Airspeed-modulated freefall wind intensity (belly-to-earth -> head-down dive)
 */
export class AirdropAudioController {
  private lastStage = "Landed";
  private rampSoundPlayed = false;

  playRampOpen(ctx: AudioContext | null, muted: boolean): void {
    if (muted || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.linearRampToValueAtTime(78, now + 0.65);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(360, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.74);
  }

  playJumpExit(ctx: AudioContext | null, muted: boolean): void {
    if (muted || !ctx) return;
    const now = ctx.currentTime;
    const duration = 0.55;
    const size = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i += 1) {
      const t = i / size;
      data[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(260, now);
    filter.frequency.exponentialRampToValueAtTime(780, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  /**
   * Computes smooth distance-attenuated engine volume so cabin rumble transitions
   * naturally into an exterior flyby fade as the player drops away from the C-130.
   */
  computeAircraftEngineVolume(
    stage: string,
    distanceToAircraftMeters: number,
    aircraftActive: boolean,
  ): number {
    if (!aircraftActive) return 0;
    if (
      stage === "AircraftBoarding" ||
      stage === "AircraftFlying" ||
      stage === "RampOpening" ||
      stage === "ReadyToJump"
    ) {
      return stage === "ReadyToJump" ? 0.11 : 0.085;
    }
    // Smooth inverse-distance flyby attenuation up to 420m
    const atten = Math.max(0, 1 - distanceToAircraftMeters / 420);
    return 0.085 * atten * atten;
  }

  onStageTransition(ctx: AudioContext | null, muted: boolean, stage: string): void {
    if (stage === "RampOpening" && !this.rampSoundPlayed) {
      this.rampSoundPlayed = true;
      this.playRampOpen(ctx, muted);
    } else if (stage === "AircraftBoarding") {
      this.rampSoundPlayed = false;
    }

    if (
      (stage === "Jumping" || stage === "Freefall") &&
      (this.lastStage === "ReadyToJump" ||
        this.lastStage === "RampOpening" ||
        this.lastStage === "AircraftFlying")
    ) {
      this.playJumpExit(ctx, muted);
    }
    this.lastStage = stage;
  }
}

