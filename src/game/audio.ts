export class SwingAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private unlocked = false;
  private jetGain: GainNode | null = null;
  private jetFilter: BiquadFilterNode | null = null;
  private heliGain: GainNode | null = null;
  private chop: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private paused = false;
  private chargeOsc: OscillatorNode | null = null;
  private chargeGain: GainNode | null = null;
  private lastBrakeScreechAt = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (mute && this.ctx) {
      const now = this.ctx.currentTime;
      if (this.windGain) this.windGain.gain.setTargetAtTime(0, now, 0.05);
      if (this.jetGain) this.jetGain.gain.setTargetAtTime(0, now, 0.03);
      if (this.heliGain) this.heliGain.gain.setTargetAtTime(0, now, 0.03);
      if (this.chargeGain) this.chargeGain.gain.setTargetAtTime(0, now, 0.02);
    }
  }

  /**
   * True Pause Freeze Audio Control: immediately suspends the Web Audio context and mutes active loops
   * while paused so zero wind/engine/charge sound leaks during pause; resumes seamlessly on RESUME.
   */
  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (paused) {
      if (this.windGain) this.windGain.gain.setTargetAtTime(0, now, 0.02);
      if (this.jetGain) this.jetGain.gain.setTargetAtTime(0, now, 0.02);
      if (this.heliGain) this.heliGain.gain.setTargetAtTime(0, now, 0.02);
      if (this.chargeGain) this.chargeGain.gain.setTargetAtTime(0, now, 0.015);
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {
          // Ignore in restricted audio environments
        });
      }
    } else if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore
      });
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.unlocked = true;
      this.setupWindLoop();
      this.setupAviationLoops();
    } catch {
      // AudioContext unavailable in restricted headless contexts
    }
  }

  private setupWindLoop(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const bufferSize = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.06 * white) / 1.06;
      data[i] = last * 2.8;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 320;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();

    this.windFilter = filter;
    this.windGain = gain;
  }

  private setupAviationLoops(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    const noise = () => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.start();
      return src;
    };

    // Jet roar: band-passed noise plus a low turbine hum
    const jetGain = ctx.createGain();
    jetGain.gain.value = 0;
    jetGain.connect(ctx.destination);
    const jetFilter = ctx.createBiquadFilter();
    jetFilter.type = 'bandpass';
    jetFilter.frequency.value = 500;
    jetFilter.Q.value = 0.7;
    noise().connect(jetFilter).connect(jetGain);
    const hum = ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 92;
    const humLevel = ctx.createGain();
    humLevel.gain.value = 0.12;
    hum.connect(humLevel).connect(jetGain);
    hum.start();

    // Rotor chop: low-passed noise pulsed by a sawtooth at blade-pass rate
    const heliGain = ctx.createGain();
    heliGain.gain.value = 0;
    heliGain.connect(ctx.destination);
    const pulse = ctx.createGain();
    pulse.gain.value = 0.5;
    const chop = ctx.createOscillator();
    chop.type = 'sawtooth';
    chop.frequency.value = 14;
    const depth = ctx.createGain();
    depth.gain.value = -0.5;
    chop.connect(depth).connect(pulse.gain);
    chop.start();
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 260;
    noise().connect(low).connect(pulse).connect(heliGain);

    this.jetGain = jetGain;
    this.jetFilter = jetFilter;
    this.heliGain = heliGain;
    this.chop = chop;
  }

  /** Distance-attenuated plane and helicopter loops. Silent when muted or not playing. */
  public updateAviation(
    planeDist: number,
    heliDist: number,
    heliRpm: number,
    stutter: boolean,
    active: boolean,
  ): void {
    if (!this.ctx || !this.jetGain || !this.jetFilter || !this.heliGain || !this.chop) return;
    const now = this.ctx.currentTime;
    const on = active && !this.muted;
    const jet = on ? Math.max(0, 1 - planeDist / 450) ** 2 : 0;
    let heli = on ? Math.max(0, 1 - heliDist / 380) ** 2 * Math.min(1, 0.3 + heliRpm) : 0;
    if (stutter && Math.random() < 0.4) heli *= 0.15;
    this.jetGain.gain.setTargetAtTime(jet * 0.22, now, on ? 0.12 : 0.03);
    this.jetFilter.frequency.setTargetAtTime(350 + jet * 900, now, 0.12);
    this.heliGain.gain.setTargetAtTime(heli * 0.55, now, on ? 0.06 : 0.03);
    this.chop.frequency.setTargetAtTime(3 + heliRpm * 13, now, 0.08);
  }

  public playExplosion(distance: number): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const level = Math.max(0, 1 - distance / 600) ** 2;
    if (level <= 0) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const boom = ctx.createOscillator();
    const boomGain = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(95, now);
    boom.frequency.exponentialRampToValueAtTime(28, now + 0.7);
    boomGain.gain.setValueAtTime(0.5 * level, now);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    boom.connect(boomGain).connect(ctx.destination);
    boom.start(now);
    boom.stop(now + 0.95);

    // Blast rumble, then a few crackles of falling debris
    for (let i = 0; i < 6; i++) {
      const at = now + (i === 0 ? 0 : 0.15 + i * 0.12 + Math.random() * 0.08);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = i === 0 ? 'lowpass' : 'highpass';
      filter.frequency.value = i === 0 ? 700 : 2200;
      const gain = ctx.createGain();
      const length = i === 0 ? 0.8 : 0.06;
      gain.gain.setValueAtTime((i === 0 ? 0.45 : 0.14) * level, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + length);
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(at);
      src.stop(at + length);
    }
  }

  public updateWind(speedKmh: number, active: boolean): void {
    if (!this.ctx || !this.windGain || !this.windFilter) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.windGain.gain.setTargetAtTime(0, now, 0.12);
      return;
    }
    const norm = Math.max(0, Math.min(1, (speedKmh - 28) / 140));
    const targetGain = norm * norm * 0.16;
    const targetFreq = 260 + norm * 1250;
    this.windGain.gain.setTargetAtTime(targetGain, now, 0.09);
    this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.09);
  }

  public playWebFire(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    // Crisp "thwip" transient chirp
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(740 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(190 * jitter, now + 0.085);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);

    // Taut cable snap noise burst
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * 0.07), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.14, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    noise.connect(hp);
    hp.connect(ng);
    ng.connect(this.ctx.destination);
    noise.start(now);
  }

  public playSwingRelease(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.14);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playJump(isZip = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isZip ? 'sawtooth' : 'sine';
    const base = isZip ? 340 : 200;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * (isZip ? 2.6 : 1.9), now + 0.13);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = isZip ? 1400 : 800;

    gain.gain.setValueAtTime(isZip ? 0.12 : 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playLanding(impactSpeed: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const weight = Math.min(1, Math.max(0.15, impactSpeed / 36));
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125 * (1 - weight * 0.25), now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
    gain.gain.setValueAtTime(0.18 * weight, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playCheckpoint(index: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const root = pentatonic[index % pentatonic.length];

    [root, root * 1.5].forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      gain.gain.setValueAtTime(0.14, now + i * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.045 + 0.34);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.36);
    });
  }

  public playCourseComplete(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  public playMeleeHit(comboStep: number): void {
    if (this.muted || this.paused || !this.ctx) return;
    const now = this.ctx.currentTime;
    const heavy = comboStep >= 3;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = heavy ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(heavy ? 185 : 240 + comboStep * 28, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 52 : 76, now + (heavy ? 0.15 : 0.1));
    gain.gain.setValueAtTime(heavy ? 0.24 : 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.17 : 0.11));
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
    if (comboStep === 3 || comboStep === 4) {
      this.playKickWhoosh();
    }
  }

  public playKickWhoosh(): void {
    if (this.muted || this.paused || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(1650, now + 0.09);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.19);
    filter.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.21);
  }

  public playBlockClang(): void {
    if (this.muted || this.paused || !this.ctx) return;
    const now = this.ctx.currentTime;
    [680, 1140].forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.55, now + 0.14);
      gain.gain.setValueAtTime(i === 0 ? 0.14 : 0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    });
  }

  public updateChargeHum(chargeNorm: number, isFull: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.muted || this.paused || chargeNorm <= 0.01) {
      if (this.chargeGain) {
        this.chargeGain.gain.setTargetAtTime(0, now, 0.025);
      }
      return;
    }
    if (!this.chargeOsc || !this.chargeGain) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 140;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      this.chargeOsc = osc;
      this.chargeGain = gain;
    }
    const targetFreq = isFull ? 440 + Math.sin(now * 26) * 18 : 135 + chargeNorm * 270;
    const targetGain = isFull ? 0.11 : 0.03 + chargeNorm * 0.065;
    this.chargeOsc.frequency.setTargetAtTime(targetFreq, now, 0.04);
    this.chargeGain.gain.setTargetAtTime(targetGain, now, 0.03);
  }

  public playSuperPowerPunch(): void {
    if (this.muted || this.paused || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Deep sub-bass thunderous boom
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.34);
    subGain.gain.setValueAtTime(0.36, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    sub.connect(subGain);
    subGain.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.4);

    // Metallic crunch / kinetic shockwave crack
    const crack = this.ctx.createOscillator();
    const crackGain = this.ctx.createGain();
    crack.type = 'sawtooth';
    crack.frequency.setValueAtTime(420, now);
    crack.frequency.exponentialRampToValueAtTime(75, now + 0.22);
    crackGain.gain.setValueAtTime(0.22, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crack.connect(crackGain);
    crackGain.connect(this.ctx.destination);
    crack.start(now);
    crack.stop(now + 0.26);
  }

  public playTrainBrakeScreech(intensity: number): void {
    if (this.muted || this.paused || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBrakeScreechAt < 0.24) return;
    this.lastBrakeScreechAt = now;

    const clamped = Math.max(0.2, Math.min(1, intensity));
    // Metallic wheel-rail friction screech
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2100 + clamped * 650, now);
    bp.Q.value = 6.5;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.065 * clamped, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.25);

    // Taut silk web-strand creak under tension
    const creak = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    creak.type = 'triangle';
    creak.frequency.setValueAtTime(320 + clamped * 160, now);
    creak.frequency.exponentialRampToValueAtTime(240, now + 0.16);
    cGain.gain.setValueAtTime(0.045 * clamped, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    creak.connect(cGain);
    cGain.connect(this.ctx.destination);
    creak.start(now);
    creak.stop(now + 0.19);
  }

  public playWebTrapHit(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.14);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playArcaneCast(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.28);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 620;
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);
  }

  public playPlayerDamage(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playBossSpawn(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [92.5, 110, 138.59].forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + i * 0.05);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      gain.gain.setValueAtTime(0.11, now + i * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.05);
      osc.stop(now + 0.75);
    });
  }

  public playUpgrade(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  }

  public dispose(): void {
    try {
      if (this.ctx) {
        void this.ctx.close();
        this.ctx = null;
      }
    } catch {
      // ignore
    }
  }
}
