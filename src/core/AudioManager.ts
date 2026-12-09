/**
 * Procedural Web Audio API sound engine (MVP synthesis)
 * - No looping BGM: quiet warehouse ambience + ASMR cardboard/metal physics + comic kick/door contrast
 * - Per-box 60ms cooldown, max 8 concurrent impact voices, DynamicsCompressorNode master bus
 * - Shared continuous friction noise channel
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private ambienceGain: GainNode | null = null;
  private frictionGain: GainNode | null = null;
  private frictionFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private unlocked = false;
  private activeImpactVoices = 0;
  private readonly maxImpactVoices = 8;
  private boxLastHitTime = new Map<number, number>();
  private readonly boxCooldownMs = 60;
  private suppressedUntil = 0;

  public unlock(): void {
    if (this.unlocked && this.ctx?.state === 'running') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.setupGraph();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    // iOS / Safari 1-sample silent buffer unlock
    try {
      const silent = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }

    this.unlocked = true;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public suppressFor(durationSec: number): void {
    this.suppressedUntil = performance.now() + durationSec * 1000;
  }

  private setupGraph(): void {
    if (!this.ctx) return;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -12;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 8;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.16;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.9;

    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // Reusable 2-second white noise buffer
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Layer 1: Subtle warehouse ambient room tone
    const ambSource = this.ctx.createBufferSource();
    ambSource.buffer = this.noiseBuffer;
    ambSource.loop = true;

    const ambFilter = this.ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 260;

    this.ambienceGain = this.ctx.createGain();
    this.ambienceGain.gain.value = 0.018;

    ambSource.connect(ambFilter);
    ambFilter.connect(this.ambienceGain);
    this.ambienceGain.connect(this.compressor);
    ambSource.start();

    // Shared continuous cardboard friction channel
    const fricSource = this.ctx.createBufferSource();
    fricSource.buffer = this.noiseBuffer;
    fricSource.loop = true;

    this.frictionFilter = this.ctx.createBiquadFilter();
    this.frictionFilter.type = 'bandpass';
    this.frictionFilter.frequency.value = 650;
    this.frictionFilter.Q.value = 1.6;

    this.frictionGain = this.ctx.createGain();
    this.frictionGain.gain.value = 0;

    fricSource.connect(this.frictionFilter);
    this.frictionFilter.connect(this.frictionGain);
    this.frictionGain.connect(this.compressor);
    fricSource.start();
  }

  private createPanner(worldX: number): StereoPannerNode | AudioNode {
    if (!this.ctx || !this.compressor) {
      throw new Error('AudioContext not initialized');
    }
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.75, Math.min(0.75, worldX / 1.4));
      panner.connect(this.compressor);
      return panner;
    }
    return this.compressor;
  }

  private duckAmbience(durationSec = 0.35): void {
    if (!this.ctx || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    this.ambienceGain.gain.cancelScheduledValues(now);
    this.ambienceGain.gain.setValueAtTime(0.004, now);
    this.ambienceGain.gain.linearRampToValueAtTime(0.018, now + durationSec);
  }

  public updateFriction(maxSlideSpeed: number): void {
    if (!this.ctx || !this.frictionGain || !this.frictionFilter || !this.unlocked) return;
    if (performance.now() < this.suppressedUntil) {
      this.frictionGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      return;
    }
    const clamped = Math.max(0, Math.min(2.5, maxSlideSpeed - 0.18));
    const targetGain = clamped > 0 ? Math.min(0.11, clamped * 0.055) : 0;
    const targetFreq = 420 + clamped * 320;
    const now = this.ctx.currentTime;
    this.frictionGain.gain.setTargetAtTime(targetGain, now, 0.05);
    this.frictionFilter.frequency.setTargetAtTime(targetFreq, now, 0.05);
  }

  public playBoxImpact(
    boxId: number,
    impulseStrength: number,
    mass: number,
    surface: 'cardboard' | 'metal' | 'floor',
    worldX: number
  ): void {
    if (!this.ctx || !this.unlocked || !this.noiseBuffer) return;
    if (performance.now() < this.suppressedUntil) return;
    if (impulseStrength < 0.35) return;

    const nowMs = performance.now();
    const last = this.boxLastHitTime.get(boxId) ?? 0;
    if (nowMs - last < this.boxCooldownMs) return;
    if (this.activeImpactVoices >= this.maxImpactVoices) return;

    this.boxLastHitTime.set(boxId, nowMs);
    this.activeImpactVoices++;

    const now = this.ctx.currentTime;
    const dest = this.createPanner(worldX);

    // Pitch based on mass: heavy = lower, light = higher, plus +-8% jitter
    const basePitch = mass > 8 ? 0.76 : mass < 2.2 ? 1.24 : 1.0;
    const jitter = 0.92 + Math.random() * 0.16;
    const pitch = basePitch * jitter;
    const vol = Math.min(0.65, 0.09 + impulseStrength * 0.075);

    // Body thump oscillator
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = surface === 'metal' ? 'triangle' : 'sine';
    const startFreq = (surface === 'metal' ? 210 : 145) * pitch;
    const endFreq = (surface === 'metal' ? 88 : 52) * pitch;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + 0.095);

    oscGain.gain.setValueAtTime(vol, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + (surface === 'metal' ? 0.16 : 0.11));

    osc.connect(oscGain);
    oscGain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.18);

    // Cardboard/metal transient slap noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = (surface === 'metal' ? 1200 : 520) * pitch;
    filter.Q.value = surface === 'metal' ? 2.5 : 1.1;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.65, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(dest);
    noise.start(now, Math.random() * 1.2, 0.09);

    osc.onended = () => {
      this.activeImpactVoices = Math.max(0, this.activeImpactVoices - 1);
    };
  }

  public playPickup(): void {
    if (!this.ctx || !this.unlocked || !this.noiseBuffer || !this.compressor) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(1150, now + 0.06);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now, Math.random(), 0.08);
  }

  public playRotate(): void {
    if (!this.ctx || !this.unlocked || !this.compressor) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.045);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playThrow(): void {
    if (!this.ctx || !this.unlocked || !this.noiseBuffer || !this.compressor) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(980, now + 0.09);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.19);
    filter.Q.value = 1.4;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now, Math.random(), 0.22);
  }

  public playKickWhoosh(): void {
    if (!this.ctx || !this.unlocked || !this.noiseBuffer || !this.compressor) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(900, now + 0.14);
    filter.Q.value = 1.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.02, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now, Math.random(), 0.18);
  }

  public playKickImpact(): void {
    if (!this.ctx || !this.unlocked || !this.noiseBuffer || !this.compressor) return;
    this.duckAmbience(0.45);
    const now = this.ctx.currentTime;

    // Heavy bass thud
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.85, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    sub.connect(subGain);
    subGain.connect(this.compressor);
    sub.start(now);
    sub.stop(now + 0.3);

    // Van sheet-metal resonance
    const metal = this.ctx.createOscillator();
    metal.type = 'sawtooth';
    metal.frequency.setValueAtTime(175, now);
    metal.frequency.exponentialRampToValueAtTime(92, now + 0.22);
    const metalFilter = this.ctx.createBiquadFilter();
    metalFilter.type = 'bandpass';
    metalFilter.frequency.value = 420;
    metalFilter.Q.value = 3;
    const metalGain = this.ctx.createGain();
    metalGain.gain.setValueAtTime(0.28, now);
    metalGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    metal.connect(metalFilter);
    metalFilter.connect(metalGain);
    metalGain.connect(this.compressor);
    metal.start(now);
    metal.stop(now + 0.28);

    // Burst crunch noise
    const crunch = this.ctx.createBufferSource();
    crunch.buffer = this.noiseBuffer;
    const cFilter = this.ctx.createBiquadFilter();
    cFilter.type = 'bandpass';
    cFilter.frequency.value = 900;
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.55, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    crunch.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(this.compressor);
    crunch.start(now, Math.random(), 0.18);
  }

  public playBoxDamage(state: 'creased' | 'broken', isFragile: boolean, worldX: number): void {
    if (!this.ctx || !this.unlocked || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(worldX);

    // Cardboard crunch / tear
    const bursts = state === 'broken' ? 3 : 1;
    for (let i = 0; i < bursts; i++) {
      const offset = i * 0.032;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = (state === 'broken' ? 1200 : 800) + i * 280;
      filter.Q.value = 1.5;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(state === 'broken' ? 0.36 : 0.16, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(now + offset, Math.random(), 0.09);
    }

    // Fragile glass shatter overlay
    if (state === 'broken' && isFragile) {
      const freqs = [2450, 3120, 3890, 4620, 5310];
      freqs.forEach((f, idx) => {
        if (!this.ctx) return;
        const t = now + idx * 0.02 + Math.random() * 0.015;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * (0.94 + Math.random() * 0.12), t);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.14, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        osc.connect(g);
        g.connect(dest);
        osc.start(t);
        osc.stop(t + 0.13);
      });
    }
  }

  public playDoorSlam(hasPinched: boolean): void {
    if (!this.ctx || !this.unlocked || !this.noiseBuffer || !this.compressor) return;
    this.duckAmbience(0.5);
    const now = this.ctx.currentTime;

    // Metallic door slam
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.75, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.28);

    // Latch click
    const latch = this.ctx.createOscillator();
    latch.type = 'square';
    latch.frequency.setValueAtTime(780, now + 0.05);
    latch.frequency.exponentialRampToValueAtTime(320, now + 0.09);
    const lg = this.ctx.createGain();
    lg.gain.setValueAtTime(0.18, now + 0.05);
    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    latch.connect(lg);
    lg.connect(this.compressor);
    latch.start(now + 0.05);
    latch.stop(now + 0.11);

    if (hasPinched) {
      this.playBoxDamage('broken', false, 0);
    }
  }

  public playGradeJingle(grade: 'S' | 'A' | 'B' | 'C'): void {
    if (!this.ctx || !this.unlocked || !this.compressor) return;
    const now = this.ctx.currentTime;

    if (grade === 'S' || grade === 'A') {
      const notes = grade === 'S' ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
      notes.forEach((freq, i) => {
        if (!this.ctx || !this.compressor) return;
        const t = now + i * 0.09;
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.22, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(g);
        g.connect(this.compressor);
        osc.start(t);
        osc.stop(t + 0.3);
      });
    } else if (grade === 'B') {
      const notes = [392, 440];
      notes.forEach((freq, i) => {
        if (!this.ctx || !this.compressor) return;
        const t = now + i * 0.11;
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.18, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(g);
        g.connect(this.compressor);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    } else {
      // Comic sad trombone (wah-wah-waaaah)
      const notes = [
        { f1: 311, f2: 293, t: 0, d: 0.18 },
        { f1: 277, f2: 261, t: 0.2, d: 0.18 },
        { f1: 246, f2: 205, t: 0.4, d: 0.42 }
      ];
      notes.forEach((n) => {
        if (!this.ctx || !this.compressor) return;
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(n.f1, now + n.t);
        osc.frequency.linearRampToValueAtTime(n.f2, now + n.t + n.d);
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 720;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.16, now + n.t);
        g.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.d);
        osc.connect(filter);
        filter.connect(g);
        g.connect(this.compressor);
        osc.start(now + n.t);
        osc.stop(now + n.t + n.d + 0.02);
      });
    }
  }
}
