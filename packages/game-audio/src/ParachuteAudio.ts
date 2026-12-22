/**
 * Dedicated parachute audio controller supporting procedural Web Audio synthesis
 * for deployment release, canopy inflation snap, freefall/flight wind crossfade,
 * fabric flutter, and ground landing impact.
 */
export class ParachuteAudioController {
  private windNode: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private lastPhase = "AIRCRAFT";

  playDeploySnap(ctx: AudioContext | null, muted: boolean): void {
    if (muted || !ctx) return;
    const now = ctx.currentTime;
    const duration = 0.45;
    const size = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i += 1) {
      const t = i / size;
      // Sharp ripcord/canopy crack followed by fabric inflation whoosh
      const env = Math.sin(Math.min(1, t * 5) * Math.PI * 0.5) * Math.pow(1 - t, 1.4);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playLandingImpact(ctx: AudioContext | null, muted: boolean): void {
    if (muted || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.18);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  syncFlightWind(ctx: AudioContext | null, muted: boolean, phase: string): void {
    const airborne =
      phase === "FREEFALL" ||
      phase === "DEPLOYING" ||
      phase === "INFLATING" ||
      phase === "GLIDING" ||
      phase === "LANDING";

    if (phase === "DEPLOYING" && this.lastPhase === "FREEFALL") {
      this.playDeploySnap(ctx, muted);
    } else if (phase === "LANDED" && this.lastPhase !== "LANDED" && this.lastPhase !== "AIRCRAFT") {
      this.playLandingImpact(ctx, muted);
    }
    this.lastPhase = phase;

    if (!airborne || muted || !ctx) {
      this.stopWind();
      return;
    }

    const targetGain = phase === "FREEFALL" ? 0.14 : 0.065;
    const targetFreq = phase === "FREEFALL" ? 620 : 280;

    if (!this.windNode) {
      const size = Math.floor(ctx.sampleRate * 1.5);
      const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < size; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(targetFreq, ctx.currentTime);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(targetGain, ctx.currentTime);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start();

      this.windNode = src;
      this.windFilter = filter;
      this.windGain = gain;
    } else if (this.windFilter && this.windGain) {
      this.windFilter.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.2);
      this.windGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.2);
    }
  }

  stopWind(): void {
    if (this.windNode) {
      try {
        this.windNode.stop();
        this.windNode.disconnect();
      } catch {
        // Already stopped
      }
      this.windNode = null;
    }
    this.windFilter?.disconnect();
    this.windFilter = null;
    this.windGain?.disconnect();
    this.windGain = null;
  }
}

