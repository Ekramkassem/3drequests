// Web Audio API procedural tech-telemetry sound synthesizer inspired by Vektor Lab SFX
// Crisp square-wave micro-blips, rotary encoder ticks, and continuous decoding telemetry.
// Enabled by default; zero external audio assets required.

type MuteListener = (muted: boolean) => void;

const HOVER_FREQS = [1240, 1380, 1460, 1310];
const SELECT_ROOT_FREQS = [660, 700, 620, 680];
const DECODE_STREAM_FREQS = [640, 800, 960, 1120, 1280, 1440, 1040, 880];

class SoundFXEngine {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private listeners = new Set<MuteListener>();
  private unlockBound: boolean = false;

  // Round-robin counters for subtle tonal variety across repeated interactions
  private hoverIdx: number = 0;
  private selectIdx: number = 0;

  // Continuous high-speed spin + decoding telemetry scheduler
  private decodeTimerId: number | null = null;
  private decodePulseStep: number = 0;
  private decodeActive: boolean = false;

  constructor() {
    this.bindAutoUnlock();
  }

  private bindAutoUnlock() {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;

    const unlock = () => {
      this.initContext();
      if (this.ctx && this.ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        window.removeEventListener('touchstart', unlock, true);
        window.removeEventListener('wheel', unlock, true);
      }
    };

    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
    window.addEventListener('touchstart', unlock, { capture: true, passive: true });
    window.addEventListener('wheel', unlock, { capture: true, passive: true });
  }

  private initContext(allowBeforeGesture = true): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      if (!allowBeforeGesture) {
        const activation = (
          navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }
        ).userActivation;
        if (activation && activation.hasBeenActive === false) {
          return null;
        }
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Low-level Vektor-style crisp filtered square/pulse oscillator primitive.
   * Slight lowpass shaping keeps square harmonics razor-sharp and tactile without harshness.
   */
  private triggerPulse(
    freq: number,
    duration = 0.055,
    gainPeak = 0.042,
    delay = 0,
    options?: {
      type?: OscillatorType;
      endFreq?: number;
      cutoff?: number;
      attack?: number;
    }
  ) {
    if (this.isMuted) return;
    try {
      const ctx = this.initContext();
      if (!ctx) return;

      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = options?.type ?? 'square';
      osc.frequency.setValueAtTime(freq, now);
      if (options?.endFreq && options.endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(40, options.endFreq),
          now + duration
        );
      }

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(options?.cutoff ?? 4600, now);
      filter.Q.setValueAtTime(0.7, now);

      const attack = Math.min(options?.attack ?? 0.006, duration * 0.35);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.012);
    } catch {
      // Ignore WebAudio autoplay restrictions cleanly
    }
  }

  public subscribe(listener: MuteListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitMuteChange() {
    this.listeners.forEach((fn) => fn(this.isMuted));
  }

  public setMuted(muted: boolean): boolean {
    this.isMuted = muted;
    if (this.isMuted) {
      this.stopDecodeTelemetry(false);
    }
    this.emitMuteChange();
    return this.isMuted;
  }

  public toggleMute(): boolean {
    return this.setMuted(!this.isMuted);
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  /**
   * Direct Vektor Lab square-wave micro-blip (used by the Vektor canvas and UI accents).
   */
  public playBlip(freq: number, duration = 0.055, gainPeak = 0.045) {
    this.triggerPulse(freq, duration, gainPeak, 0, {
      type: 'square',
      cutoff: 4800,
      attack: 0.007,
    });
  }

  /**
   * Optical rotary encoder micro-tick when hovering interactive cards, buttons, or sectors.
   * Uses subtle round-robin pitch variation inspired by Vektor's 1400Hz card tick.
   */
  public playHover() {
    if (this.isMuted) return;
    const freq = HOVER_FREQS[this.hoverIdx % HOVER_FREQS.length];
    this.hoverIdx += 1;
    this.triggerPulse(freq, 0.034, 0.022, 0, {
      type: 'square',
      cutoff: 4200,
      attack: 0.004,
    });
  }

  /**
   * Tactile Vektor dual-pulse tech lock when clicking/selecting a sector, tab, or action.
   */
  public playSelect() {
    if (this.isMuted) return;
    const root = SELECT_ROOT_FREQS[this.selectIdx % SELECT_ROOT_FREQS.length];
    this.selectIdx += 1;

    // Primary crisp square detent
    this.triggerPulse(root, 0.048, 0.042, 0, {
      type: 'square',
      cutoff: 4600,
      attack: 0.005,
    });
    // Crisp digital fifth harmonic confirmation
    this.triggerPulse(Math.round(root * 1.5), 0.045, 0.024, 0.028, {
      type: 'square',
      cutoff: 5200,
      attack: 0.004,
    });
  }

  /**
   * Directional mechanical stepper detent (left/right fan nudges & carousel steps).
   */
  public playStep(direction: -1 | 1 = 1) {
    if (this.isMuted) return;
    const base = direction > 0 ? 520 : 420;
    const accent = direction > 0 ? 780 : 310;
    this.triggerPulse(base, 0.048, 0.038, 0, { type: 'square', cutoff: 4400 });
    this.triggerPulse(accent, 0.032, 0.018, 0.024, { type: 'square', cutoff: 4800 });
  }

  /**
   * Modular hardware equip / toggle telemetry chirp (ascending on equip, descending on release).
   */
  public playPowerup(equip: boolean = true) {
    if (this.isMuted) return;
    if (equip) {
      this.triggerPulse(440, 0.042, 0.036, 0, { type: 'square', cutoff: 4400 });
      this.triggerPulse(660, 0.044, 0.034, 0.042, { type: 'square', cutoff: 4800 });
      this.triggerPulse(880, 0.056, 0.032, 0.084, { type: 'square', cutoff: 5200 });
    } else {
      this.triggerPulse(660, 0.042, 0.034, 0, { type: 'square', cutoff: 4200 });
      this.triggerPulse(330, 0.058, 0.036, 0.044, { type: 'square', cutoff: 3400 });
    }
  }

  /**
   * Phase transition / CAD servo shift (tight 3-step ascending digital pulse).
   */
  public playNextStage() {
    if (this.isMuted) return;
    this.triggerPulse(330, 0.04, 0.032, 0, { type: 'square', cutoff: 3600 });
    this.triggerPulse(520, 0.042, 0.034, 0.038, { type: 'square', cutoff: 4400 });
    this.triggerPulse(780, 0.055, 0.028, 0.076, { type: 'square', cutoff: 5000 });
  }

  /**
   * Precision card-slot sort tick as each flanking card locks into its place in the radial fan.
   */
  public playCardSortTick(stepIndex: number, totalSteps: number) {
    if (this.isMuted) return;
    const ctx = this.initContext(false);
    if (!ctx || ctx.state !== 'running') return;

    const ratio = totalSteps > 1 ? stepIndex / (totalSteps - 1) : 0;
    const freq = Math.round(520 + ratio * 460);
    this.triggerPulse(freq, 0.042, 0.026, 0, {
      type: 'square',
      cutoff: 4400,
      attack: 0.004,
    });
  }

  /**
   * Optical boot chime when opening the Submit Request studio modal.
   */
  public playModalOpen() {
    if (this.isMuted) return;
    this.triggerPulse(330, 0.042, 0.028, 0, { type: 'square', cutoff: 3800, attack: 0.004 });
    this.triggerPulse(660, 0.048, 0.032, 0.045, { type: 'square', cutoff: 4800, attack: 0.004 });
    this.triggerPulse(990, 0.068, 0.028, 0.095, { type: 'square', cutoff: 5400, attack: 0.004 });
  }

  /**
   * Rapid 4-pulse digital glitch-decode burst synced to step transitions & scramble headlines.
   */
  public playGlitchShift(direction: -1 | 1 = 1) {
    if (this.isMuted) return;
    const seq = direction > 0 ? [480, 740, 620, 1040] : [920, 640, 720, 440];
    seq.forEach((freq, idx) => {
      this.triggerPulse(freq, 0.028, 0.022, idx * 0.032, {
        type: 'square',
        cutoff: 4800,
        attack: 0.003,
      });
    });
  }

  /**
   * Feather-light high-precision optical tick when focusing an input field.
   */
  public playInputFocus() {
    if (this.isMuted) return;
    this.triggerPulse(1560, 0.022, 0.014, 0, {
      type: 'square',
      cutoff: 4200,
      attack: 0.003,
    });
  }

  /**
   * High-tech system launch / request confirmation sequence (crisp gated square triad).
   */
  public playLaunchSuccess() {
    if (this.isMuted) return;
    const notes = [520, 660, 880, 1320];
    notes.forEach((freq, idx) => {
      this.triggerPulse(freq, idx === notes.length - 1 ? 0.14 : 0.055, 0.038, idx * 0.068, {
        type: 'square',
        cutoff: 5200,
        attack: 0.005,
      });
    });
  }

  /**
   * Warm, pleasant harmonic marimba/bell chord for post-payment celebration & download unlock.
   */
  public playPaymentCelebration() {
    if (this.isMuted) return;
    // Cmaj9 ascending arpeggio + gentle shimmering octave tail
    const chord = [
      { freq: 523.25, delay: 0.0, dur: 0.34, gain: 0.065, type: 'sine' as OscillatorType },
      { freq: 659.25, delay: 0.09, dur: 0.36, gain: 0.06, type: 'triangle' as OscillatorType },
      { freq: 783.99, delay: 0.18, dur: 0.42, gain: 0.06, type: 'sine' as OscillatorType },
      { freq: 987.77, delay: 0.27, dur: 0.48, gain: 0.052, type: 'triangle' as OscillatorType },
      { freq: 1174.66, delay: 0.36, dur: 0.56, gain: 0.048, type: 'sine' as OscillatorType },
      { freq: 1046.5, delay: 0.46, dur: 0.72, gain: 0.062, type: 'sine' as OscillatorType },
    ];
    chord.forEach((note) => {
      this.triggerPulse(note.freq, note.dur, note.gain, note.delay, {
        type: note.type,
        cutoff: 5800,
        attack: 0.018,
      });
    });
  }

  /**
   * Starts a continuous, rhythmic high-speed spin + digital decoding telemetry stream.
   * Safe against browser autoplay locks: only emits pulses while AudioContext is actively running,
   * preventing queued sound bursts on later clicks.
   */
  public startDecodeTelemetry() {
    if (this.isMuted || typeof window === 'undefined') return;
    this.stopDecodeTelemetry(false);
    this.initContext(false);

    this.decodeActive = true;
    this.decodePulseStep = 0;

    const emitTelemetryPulse = () => {
      if (!this.decodeActive || this.isMuted) return;
      const ctx = this.initContext(false);
      if (!ctx || ctx.state !== 'running') return;

      const step = this.decodePulseStep;
      this.decodePulseStep += 1;

      // 1. Subtle high-speed rotary wheel detent tick (every step)
      const rotaryFreq = step % 2 === 0 ? 310 : 390;
      this.triggerPulse(rotaryFreq, 0.022, 0.015, 0, {
        type: 'square',
        cutoff: 2400,
        attack: 0.003,
      });

      // 2. Crisp Vektor-style quantized digital decoding data-stream blip
      const streamIdx = (step * 3 + (step >> 2)) % DECODE_STREAM_FREQS.length;
      const dataFreq = DECODE_STREAM_FREQS[streamIdx];
      this.triggerPulse(dataFreq, 0.032, 0.019, 0.014, {
        type: 'square',
        cutoff: 4500,
        attack: 0.003,
      });
    };

    // Immediate opening pulse + continuous 68ms (~14.7 Hz) kinetic telemetry pulse train
    emitTelemetryPulse();
    this.decodeTimerId = window.setInterval(emitTelemetryPulse, 68);
  }

  /**
   * Accent micro-chime synced to each decoded letter of the intro headline locking into place.
   */
  public playDecodeCharTick(charIndex: number, totalChars: number) {
    if (this.isMuted) return;
    const ctx = this.initContext(false);
    if (!ctx || ctx.state !== 'running') return;

    const progress = totalChars > 1 ? charIndex / totalChars : 1;
    const freq = Math.round(820 + progress * 560);
    this.triggerPulse(freq, 0.036, 0.024, 0, {
      type: 'square',
      cutoff: 5200,
      attack: 0.003,
    });
  }

  /**
   * Cleanly terminates the continuous intro spin/decoding telemetry stream,
   * optionally firing a crisp 2-pulse lock confirmation when decoding completes.
   */
  public stopDecodeTelemetry(playLockConfirm = false) {
    this.decodeActive = false;
    if (this.decodeTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.decodeTimerId);
      this.decodeTimerId = null;
    }
    if (playLockConfirm && !this.isMuted) {
      const ctx = this.initContext(false);
      if (ctx && ctx.state === 'running') {
        this.triggerPulse(880, 0.045, 0.034, 0, { type: 'square', cutoff: 5000 });
        this.triggerPulse(1320, 0.072, 0.032, 0.048, { type: 'square', cutoff: 5400 });
      }
    }
  }
}

export const soundFX = new SoundFXEngine();
