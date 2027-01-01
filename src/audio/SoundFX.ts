/**
 * Lightweight cozy procedural Web Audio API sound effects (ASMR pops, muffled wood thuds,
 * ascending pentatonic marimba auto-flush, and warm celebration chords).
 */
export class SoundFX {
  private ctx: AudioContext | null = null;
  enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType = "sine",
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  playPickMission(): void {
    const jitter = 0.96 + Math.random() * 0.08;
    this.playTone(587.33 * jitter, 880 * jitter, 0.11, 0.16, "sine");
  }

  playPickBank(): void {
    const jitter = 0.95 + Math.random() * 0.08;
    this.playTone(392 * jitter, 329.63 * jitter, 0.12, 0.13, "triangle");
  }

  playBlocked(): void {
    this.playTone(155, 92, 0.10, 0.18, "triangle");
  }

  playOverflow(): void {
    this.playTone(311.13, 277.18, 0.18, 0.13, "sine");
  }

  playUiTap(): void {
    this.playTone(520, 630, 0.055, 0.09, "sine");
  }

  playFlushNote(step: number): void {
    const ratios = [1.0, 1.122, 1.26, 1.498, 1.682, 2.0];
    const pitch = Math.min(2.35, ratios[step % ratios.length] * (1 + 0.12 * Math.floor(step / ratios.length)));
    this.playTone(587.33 * pitch, 783.99 * pitch, 0.12, 0.16, "sine");
  }

  playBoxComplete(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.playTone(f, f * 1.01, 0.28, 0.12, "sine", i * 0.05);
    });
  }

  playSceneClear(): void {
    [523.25, 659.25, 783.99, 987.77, 1318.5].forEach((f, i) => {
      this.playTone(f, f * 1.01, 0.55, 0.14, "sine", i * 0.06);
    });
  }

  vibrate(ms = 12): void {
    if (this.enabled && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(ms);
      } catch {
        // Ignore browser restrictions
      }
    }
  }
}
