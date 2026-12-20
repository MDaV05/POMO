export type AmbientChannel = 'rain' | 'brownNoise' | 'vinylCrackle';

export interface AmbientMixerState {
  rain: number; // 0..1
  brownNoise: number; // 0..1
  vinylCrackle: number; // 0..1
  masterVolume: number; // 0..1
  muted: boolean;
}

export const DEFAULT_AMBIENT_STATE: AmbientMixerState = {
  rain: 0,
  brownNoise: 0,
  vinylCrackle: 0,
  masterVolume: 0.7,
  muted: false,
};

interface ChannelNode {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Pure Web Audio API ambient desk synthesizer (zero external audio files):
 * - Soft rain: pink-ish filtered noise through a gentle bandpass/lowpass pair.
 * - Brown noise: integrated random walk through a warm lowpass filter.
 * - Vinyl crackle: sparse impulse pops layered over faint dust hiss.
 * - Pulse Check chime: sharp two-tone alert sine ping.
 * - UI click: ultra-short woody mechanical tick.
 */
export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private channels: Partial<Record<AmbientChannel, ChannelNode>> = {};
  private state: AmbientMixerState = { ...DEFAULT_AMBIENT_STATE };
  private disposed = false;

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') {
      return null;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.state.muted ? 0 : this.state.masterVolume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay restriction before user gesture; safe to retry on next interaction.
      });
    }
    return this.ctx;
  }

  private createNoiseBuffer(
    ctx: AudioContext,
    seconds: number,
    generator: (data: Float32Array) => void
  ): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    generator(buffer.getChannelData(0));
    return buffer;
  }

  private ensureChannel(channel: AmbientChannel): ChannelNode | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return null;
    if (this.channels[channel]) return this.channels[channel] ?? null;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    let buffer: AudioBuffer;
    let tail: AudioNode = gain;

    if (channel === 'rain') {
      buffer = this.createNoiseBuffer(ctx, 4, (data) => {
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        for (let i = 0; i < data.length; i += 1) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.95 * b2 + white * 0.048;
          data[i] = (b0 + b1 + b2 + white * 0.14) * 0.55;
        }
      });
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 320;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 2800;
      highpass.connect(lowpass);
      lowpass.connect(gain);
      tail = highpass;
    } else if (channel === 'brownNoise') {
      buffer = this.createNoiseBuffer(ctx, 4, (data) => {
        let last = 0;
        for (let i = 0; i < data.length; i += 1) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.02 * white) / 1.02;
          data[i] = last * 3.2;
        }
      });
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 460;
      lowpass.connect(gain);
      tail = lowpass;
    } else {
      buffer = this.createNoiseBuffer(ctx, 5, (data) => {
        for (let i = 0; i < data.length; i += 1) {
          const r = Math.random();
          if (r > 0.9988) {
            data[i] = (Math.random() * 2 - 1) * 0.85;
          } else if (r > 0.994) {
            data[i] = (Math.random() * 2 - 1) * 0.18;
          } else {
            data[i] = (Math.random() * 2 - 1) * 0.014;
          }
        }
      });
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1850;
      bandpass.Q.value = 0.7;
      bandpass.connect(gain);
      tail = bandpass;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(tail);
    gain.connect(this.masterGain);
    source.start();

    const node: ChannelNode = { source, gain };
    this.channels[channel] = node;
    return node;
  }

  private rampGain(gainNode: GainNode, target: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setTargetAtTime(target, now, 0.06);
  }

  public getState(): AmbientMixerState {
    return { ...this.state };
  }

  public setChannelLevel(channel: AmbientChannel, level: number): void {
    const safe = clamp01(level);
    this.state[channel] = safe;

    if (safe === 0 && !this.channels[channel]) {
      return;
    }
    const node = this.ensureChannel(channel);
    if (!node) return;

    const scaled =
      channel === 'brownNoise'
        ? safe * 0.36
        : channel === 'rain'
          ? safe * 0.34
          : safe * 0.28;
    this.rampGain(node.gain, scaled);
  }

  public setMasterVolume(volume: number): void {
    this.state.masterVolume = clamp01(volume);
    if (this.masterGain && !this.state.muted) {
      this.rampGain(this.masterGain, this.state.masterVolume);
    }
  }

  public setMuted(muted: boolean): void {
    this.state.muted = muted;
    if (this.masterGain) {
      this.rampGain(this.masterGain, muted ? 0 : this.state.masterVolume);
    }
  }

  /** Plays a sharp two-tone Pulse Check chime (no-op when muted). */
  public playPulseChime(): void {
    if (this.state.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const freqs = [880, 1174.66];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.24, now + idx * 0.14 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.42);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.45);
    });
  }

  /** Plays a subtle mechanical click for timer start/stop/key feedback. */
  public playUiClick(): void {
    if (this.state.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.032);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  public dispose(): void {
    this.disposed = true;
    (Object.keys(this.channels) as AmbientChannel[]).forEach((key) => {
      const node = this.channels[key];
      if (!node) return;
      try {
        node.source.stop();
        node.source.disconnect();
        node.gain.disconnect();
      } catch {
        // Node already stopped.
      }
      delete this.channels[key];
    });
    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Context already closed.
      });
      this.ctx = null;
      this.masterGain = null;
    }
  }
}
