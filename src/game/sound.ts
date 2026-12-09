/**
 * Procedural Web Audio API Sound Synthesizer.
 * Generates arcade sound effects and a subtle speed-modulated engine hum
 * with zero external audio assets.
 */

class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  /** Lazily unlocks or resumes the AudioContext on user gesture. */
  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // Ignore audio errors on restricted environments
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.muted && this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /** Starts or updates the subtle continuous engine hum during active driving. */
  public updateEngine(speedRatio: number, active: boolean, isNitro: boolean): void {
    if (!this.ctx || this.ctx.state !== 'running') return;

    try {
      if (!this.engineOsc || !this.engineGain || !this.engineFilter) {
        this.engineOsc = this.ctx.createOscillator();
        this.engineFilter = this.ctx.createBiquadFilter();
        this.engineGain = this.ctx.createGain();

        this.engineOsc.type = 'sawtooth';
        this.engineOsc.frequency.value = 55;

        this.engineFilter.type = 'lowpass';
        this.engineFilter.frequency.value = 180;

        this.engineGain.gain.value = 0;

        this.engineOsc.connect(this.engineFilter);
        this.engineFilter.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);
        this.engineOsc.start();
      }

      const now = this.ctx.currentTime;
      if (!active || this.muted) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.06);
        return;
      }

      const clamped = Math.max(0, Math.min(1.4, speedRatio));
      const baseFreq = 48 + clamped * 68 + (isNitro ? 28 : 0);
      const filterFreq = 160 + clamped * 240 + (isNitro ? 180 : 0);
      const targetGain = 0.025 + Math.min(clamped, 1) * 0.02;

      this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.08);
      this.engineFilter.frequency.setTargetAtTime(filterFreq, now, 0.08);
      this.engineGain.gain.setTargetAtTime(targetGain, now, 0.08);
    } catch {
      // Ignore oscillator update errors
    }
  }

  public playStart(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const notes = [330, 440, 660];
    notes.forEach((freq, idx) => {
      this.playTone(freq, now + idx * 0.075, 0.11, 'triangle', 0.1);
    });
  }

  public playCoin(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.playTone(880, now, 0.07, 'sine', 0.11);
    this.playTone(1318.5, now + 0.055, 0.12, 'sine', 0.11);
  }

  public playBoost(): void {
    if (this.muted || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.28);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.34);
    } catch {
      // Ignore
    }
  }

  public playRepair(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.playTone(523.25, now, 0.09, 'triangle', 0.1);
    this.playTone(659.25, now + 0.07, 0.09, 'triangle', 0.1);
    this.playTone(783.99, now + 0.14, 0.16, 'triangle', 0.1);
  }

  public playNearMiss(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.playTone(740, now, 0.06, 'sine', 0.06);
  }

  public playCrash(): void {
    if (this.muted || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      // Low impact thump
      const osc = this.ctx.createOscillator();
      const oscGain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.24);
      oscGain.gain.setValueAtTime(0.24, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(oscGain);
      oscGain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.28);

      // Filtered white noise burst for crunch
      const bufferSize = Math.floor(this.ctx.sampleRate * 0.22);
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(950, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.2);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.2, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.ctx.destination);
      noise.start(now);
    } catch {
      // Ignore
    }
  }

  public playGameOver(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.playTone(392, now, 0.16, 'sawtooth', 0.08);
    this.playTone(329.63, now + 0.16, 0.16, 'sawtooth', 0.08);
    this.playTone(246.94, now + 0.32, 0.32, 'sawtooth', 0.09);
  }

  public dispose(): void {
    try {
      if (this.engineOsc) {
        this.engineOsc.stop();
        this.engineOsc.disconnect();
      }
      if (this.ctx && this.ctx.state !== 'closed') {
        void this.ctx.close();
      }
    } catch {
      // Ignore cleanup errors
    } finally {
      this.engineOsc = null;
      this.engineGain = null;
      this.engineFilter = null;
      this.ctx = null;
    }
  }

  private playTone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ): void {
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(volume, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    } catch {
      // Ignore
    }
  }
}

export const soundManager = new SoundManager();
