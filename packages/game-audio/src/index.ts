import type { WeaponCategory } from "@frontline/shared-types";

export class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx && typeof AudioContext !== "undefined") {
      this.ctx = new AudioContext();
    }
    if (this.ctx?.state === "suspended") {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  playShot(category: WeaponCategory): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const duration =
      category === "sniper_rifle" ? 0.24 : category === "assault_rifle" ? 0.11 : 0.08;
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const decay = Math.pow(1 - i / bufferSize, category === "sniper_rifle" ? 1.8 : 2.6);
      data[i] = (Math.random() * 2 - 1) * decay;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(
      category === "sniper_rifle" ? 420 : category === "assault_rifle" ? 900 : 1400,
      now,
    );

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(category === "sniper_rifle" ? 0.45 : 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
  }

  playEmptyClick(): void {
    this.playTone(320, 0.035, 0.12, "square");
  }

  playReload(): void {
    this.playTone(520, 0.05, 0.12, "triangle");
  }

  playHitMarker(killed: boolean, headshot: boolean): void {
    if (killed) {
      this.playTone(headshot ? 1320 : 980, 0.09, 0.2, "triangle");
    } else {
      this.playTone(headshot ? 1100 : 780, 0.045, 0.14, "sine");
    }
  }

  private playTone(freq: number, duration: number, volume: number, type: OscillatorType): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
