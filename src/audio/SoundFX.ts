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

  playPickMission(streak = 1): void {
    const step = Math.min(8, Math.max(0, streak - 1));
    const pentatonic = [1.0, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52, 2.996];
    const pitch = pentatonic[step];
    const jitter = 0.985 + Math.random() * 0.03;
    this.playTone(523.25 * pitch * jitter, 783.99 * pitch * jitter, 0.12, 0.16, "sine");
  }

  playStreakMilestone(): void {
    [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => {
      this.playTone(f, f * 1.02, 0.22, 0.10, "triangle", i * 0.045);
    });
  }

  playCratePop(): void {
    this.playTone(220, 490, 0.11, 0.18, "triangle");
    this.playTone(587.33, 880, 0.14, 0.13, "sine", 0.055);
    this.playTone(880, 1174.66, 0.16, 0.10, "sine", 0.10);
  }

  playLeafSweep(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    // Soft crisp autumn rustle (bandpass filtered short noise burst + breezy chime)
    const dur = 0.24;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      ch[i] = (Math.random() * 2 - 1) * env * 0.35;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1600, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(3400, ctx.currentTime + dur);
    filter.Q.value = 1.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    this.playTone(659.25, 987.77, 0.12, 0.08, "sine", 0.04);
  }

  playBroomSweep(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    // Playful double bristle-whoosh + ascending wooden marimba flip!
    const dur = 0.34;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.sin(t * Math.PI) * (0.65 + 0.35 * Math.sin(t * Math.PI * 3));
      ch[i] = (Math.random() * 2 - 1) * env * 0.42;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(950, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(2800, ctx.currentTime + dur * 0.7);
    filter.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + dur);
    filter.Q.value = 1.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.26, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    [440, 587.33, 783.99].forEach((f, idx) => {
      this.playTone(f, f * 1.12, 0.13, 0.10, "triangle", 0.05 + idx * 0.055);
    });
  }

  playRelicFound(): void {
    [659.25, 830.61, 987.77, 1318.5, 1661.22].forEach((f, i) => {
      this.playTone(f, f * 1.015, 0.34, 0.13, "sine", i * 0.055);
    });
  }

  playHintNudge(): void {
    this.playTone(698.46, 880, 0.09, 0.08, "sine");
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
