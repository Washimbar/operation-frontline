import type { WeaponCategory } from "@frontline/shared-types";

import { AirdropAudioController } from "./AirdropAudio.js";
import { ParachuteAudioController } from "./ParachuteAudio.js";

export { AirdropAudioController } from "./AirdropAudio.js";
export { ParachuteAudioController } from "./ParachuteAudio.js";

export interface ExternalAudioMap {
  readonly assault_rifle?: string | null;
  readonly pistol?: string | null;
  readonly sniper_rifle?: string | null;
  readonly reload?: string | null;
  readonly hit?: string | null;
}

export class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private readonly decodedBuffers = new Map<string, AudioBuffer>();
  private pendingUrls: ExternalAudioMap | null = null;
  private aircraftOsc: OscillatorNode | null = null;
  private aircraftGain: GainNode | null = null;
  private readonly parachuteAudio = new ParachuteAudioController();
  private readonly airdropAudio = new AirdropAudioController();

  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx && typeof AudioContext !== "undefined") {
      this.ctx = new AudioContext();
    }
    if (this.ctx?.state === "suspended") {
      void this.ctx.resume();
    }
    if (this.pendingUrls && this.ctx) {
      const urls = this.pendingUrls;
      this.pendingUrls = null;
      void this.decodeAll(urls);
    }
  }

  loadExternalAudio(urls: ExternalAudioMap): void {
    if (!this.ctx) {
      this.pendingUrls = urls;
      return;
    }
    void this.decodeAll(urls);
  }

  private async decodeAll(urls: ExternalAudioMap): Promise<void> {
    if (!this.ctx || typeof fetch === "undefined") return;
    const entries = Object.entries(urls) as [string, string | null | undefined][];
    for (const [key, url] of entries) {
      if (!url) continue;
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const arrayBuf = await res.arrayBuffer();
        const audioBuf = await this.ctx.decodeAudioData(arrayBuf);
        this.decodedBuffers.set(key, audioBuf);
      } catch {
        // Fallback to procedural Web Audio synthesis
      }
    }
  }

  private playBuffer(key: string, volume = 0.5): boolean {
    if (this.muted || !this.ctx) return false;
    const buffer = this.decodedBuffers.get(key);
    if (!buffer) return false;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, this.ctx.currentTime);
    source.connect(gain);
    gain.connect(this.ctx.destination);
    source.start();
    return true;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.setAircraftEngineAudio(false);
      this.parachuteAudio.stopWind();
    }
  }

  syncParachuteAudio(phase: string): void {
    this.parachuteAudio.syncFlightWind(this.ctx, this.muted, phase);
  }

  syncAirdropAudio(
    stage: string,
    parachutePhase: string,
    distanceToAircraftMeters: number,
    aircraftActive: boolean,
  ): void {
    this.airdropAudio.onStageTransition(this.ctx, this.muted, stage);
    const engineVol = this.airdropAudio.computeAircraftEngineVolume(
      stage,
      distanceToAircraftMeters,
      aircraftActive,
    );
    this.setAircraftEngineAudio(engineVol > 0.002, engineVol);
    this.parachuteAudio.syncFlightWind(this.ctx, this.muted, parachutePhase);
  }

  setAircraftEngineAudio(active: boolean, volume = 0.08): void {
    if (!active || this.muted || !this.ctx) {
      if (this.aircraftOsc) {
        try {
          this.aircraftOsc.stop();
          this.aircraftOsc.disconnect();
        } catch {
          // Already stopped
        }
        this.aircraftOsc = null;
      }
      if (this.aircraftGain) {
        this.aircraftGain.disconnect();
        this.aircraftGain = null;
      }
      return;
    }

    if (!this.aircraftOsc) {
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(58, this.ctx.currentTime);
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(190, this.ctx.currentTime);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(volume, this.ctx.currentTime);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      this.aircraftOsc = osc;
      this.aircraftGain = gain;
    } else if (this.aircraftGain) {
      this.aircraftGain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.15);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  playShot(category: WeaponCategory): void {
    if (this.playBuffer(category, 0.55)) return;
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
    if (this.playBuffer("reload", 0.4)) return;
    this.playTone(520, 0.05, 0.12, "triangle");
  }

  playHitMarker(killed: boolean, headshot: boolean): void {
    if (!killed && this.playBuffer("hit", 0.35)) return;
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
    this.decodedBuffers.clear();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
