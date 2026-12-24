/** Every sound is synthesised, so there are no audio files to download. */
import type { Surface } from './physics';
import { FIRE_STREAK } from './types';

/** Semitones above C5, one per basket in a row. */
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16];
const note = (semitones: number) => 523.25 * 2 ** (semitones / 12);

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** The hall's echo. Only the machine's own voice goes through it, not the ball. */
  private echo: GainNode | null = null;
  private crackle: GainNode | null = null;
  private muted = false;
  private last = new Map<string, number>();

  /** Call from a user gesture, or browsers keep it silent. */
  unlock() {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const limiter = ctx.createDynamicsCompressor();
      this.out = ctx.createGain();
      this.out.gain.value = this.muted ? 0 : 0.7;
      this.out.connect(limiter).connect(ctx.destination);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.echo = ctx.createGain();
      this.echo.gain.value = 0.28;
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = 0.135;
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 2600;
      const again = ctx.createGain();
      again.gain.value = 0.34;
      this.echo.connect(delay).connect(damp).connect(this.out);
      damp.connect(again).connect(delay);
      this.ctx = ctx;
    }
    void this.ctx.resume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(muted ? 0 : 0.7, this.ctx.currentTime, 0.02);
  }

  private tone(
    freq: number,
    to: number,
    length: number,
    gain: number,
    type: OscillatorType = 'sine',
    delay = 0,
    echo = false
  ) {
    const { ctx, out } = this;
    if (!ctx || !out) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + 0.003);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(amp).connect(out);
    if (echo && this.echo) amp.connect(this.echo);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  private hiss(freq: number, to: number, q: number, length: number, gain: number, attack = 0.002, delay = 0) {
    const { ctx, out, noise } = this;
    if (!ctx || !out || !noise) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    src.buffer = noise;
    src.loop = true;
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + length);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(filter).connect(amp).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + length + 0.02);
  }

  hit(surface: Surface, speed: number) {
    if (!this.ctx) return;
    // A rolling ball reports many tiny contacts; keep one per surface per 60 ms.
    const now = this.ctx.currentTime;
    if (now - (this.last.get(surface) ?? -1) < 0.06) return;
    this.last.set(surface, now);
    const g = Math.min(1, speed / 5);
    if (g < 0.08) return;
    if (surface === 'rim') {
      for (const [f, a] of [
        [523, 0.3],
        [1187, 0.2],
        [2093, 0.12],
        [3310, 0.07],
      ]) {
        this.tone(f * (0.99 + Math.random() * 0.02), f * 0.985, 0.45, a * g, 'triangle');
      }
      this.hiss(2600, 1800, 1.2, 0.05, 0.3 * g);
    } else if (surface === 'board') {
      this.tone(210, 120, 0.16, 0.7 * g);
      this.hiss(900, 500, 1, 0.07, 0.4 * g);
    } else if (surface === 'cage' || surface === 'fence') {
      this.tone(880, 760, 0.18, 0.12 * g, 'triangle');
      this.hiss(3800, 2600, 2, 0.12, 0.35 * g);
    } else {
      this.tone(surface === 'ball' ? 190 : 125, 62, 0.13, 0.8 * g);
      this.hiss(700, 300, 0.8, 0.04, 0.3 * g);
    }
  }

  /** A run of short notes, `every` seconds apart, in the machine's square-wave voice. */
  private run(
    notes: number[],
    every: number,
    length: number,
    gain: number,
    delay = 0,
    type: OscillatorType = 'square'
  ) {
    notes.forEach((f, i) => this.tone(f, f, length, gain, type, delay + i * every, true));
  }

  /** The next ball slaps into the hands. */
  grab() {
    this.tone(170, 70, 0.1, 0.45);
    this.hiss(900, 500, 0.8, 0.05, 0.3);
    this.tone(392, 784, 0.07, 0.045, 'square', 0.02, true);
  }
  shoot(onFire: boolean) {
    this.hiss(500, 1700, 0.9, 0.22, 0.25, 0.05);
    if (!onFire) return;
    this.hiss(180, 900, 0.6, 0.75, 0.7, 0.08);
    this.tone(90, 210, 0.5, 0.2, 'sawtooth');
  }

  /**
   * A basket. Every one in a row starts a note higher, so a streak climbs.
   * `level` is set when the multiplier has just gone up to it.
   */
  score({ streak, clean, bonus, level }: { streak: number; clean: boolean; bonus: number; level: number | null }) {
    this.hiss(4200, 1500, 0.8, 0.32, 0.5, 0.03);
    this.tone(165, 46, 0.26, 1);
    this.hiss(1900, 1100, 0.7, 0.07, 0.28);
    const root = note(PENTATONIC[Math.min(streak - 1, PENTATONIC.length - 1)]);
    const chord = [1, 1.26, 1.498, 2].map((k) => root * k);
    this.run(chord, 0.055, 0.15, 0.15);
    this.run([root / 2, root], 0.11, 0.24, 0.24, 0, 'triangle');
    let next = 0.24;
    if (clean) {
      this.run([root * 4, root * 5.04, root * 5.99], 0.045, 0.26, 0.1, next, 'sine');
      next += 0.13;
    }
    if (bonus) {
      // Coins dropping: one pair for good form, a whole run for perfect.
      const coins = bonus > 1 ? [12, 16, 19, 24, 28, 31, 36] : [19, 24];
      this.run(
        coins.map((n) => note(n)),
        0.05,
        0.26,
        0.12,
        next
      );
      next += coins.length * 0.05;
    }
    if (level) this.powerUp(level, next);
  }
  private powerUp(level: number, delay: number) {
    const up = level > 2 ? 1.335 : 1;
    this.hiss(220, 2600, 0.7, 0.8, 0.75, 0.35, delay);
    this.tone(98 * up, 784 * up, 0.42, 0.14, 'sawtooth', delay, true);
    for (const f of [262, 392, 523, 659]) this.tone(f * up, f * up, 0.7, 0.075, 'sawtooth', delay + 0.42, true);
    this.tone(110, 40, 0.4, 0.6, 'sine', delay + 0.42);
  }
  /** `streak` is how many in a row it just ended. */
  miss(streak: number) {
    if (streak < 2) return this.tone(196, 131, 0.24, 0.28, 'triangle');
    if (streak >= FIRE_STREAK) this.hiss(3600, 300, 0.7, 0.8, 0.4);
    // The sad trombone, in 8 bits.
    [392, 370, 349].forEach((f, i) => this.tone(f, f * 0.985, 0.17, 0.13, 'square', i * 0.16, true));
    this.tone(330, 247, 0.55, 0.13, 'square', 0.48, true);
  }

  /** Flames, for as long as the ball is alight. */
  burn(on: boolean) {
    const { ctx, out, noise } = this;
    if (!ctx || !out || !noise) return;
    if (!on) {
      this.crackle?.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      return;
    }
    if (!this.crackle) {
      const loop = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const data = loop.getChannelData(0);
      let low = 0;
      let pop = 0;
      for (let i = 0; i < data.length; i++) {
        const n = Math.random() * 2 - 1;
        low += (n - low) * 0.03;
        if (Math.random() < 14 / ctx.sampleRate) pop = 0.3 + Math.random() * 0.7;
        pop *= 0.994;
        // Fades at both ends, so the loop doesn't click.
        const edge = Math.min(1, i / 2000, (data.length - 1 - i) / 2000);
        data[i] = (low * 1.6 + n * pop * 0.8) * edge;
      }
      const src = ctx.createBufferSource();
      src.buffer = loop;
      src.loop = true;
      this.crackle = ctx.createGain();
      this.crackle.gain.value = 0;
      src.connect(this.crackle).connect(out);
      src.start();
    }
    this.crackle.gain.setTargetAtTime(0.22, ctx.currentTime, 0.2);
  }

  tick(final = false) {
    this.tone(final ? 1320 : 880, final ? 1320 : 880, final ? 0.4 : 0.12, 0.14, 'square');
  }
  buzzer(record: boolean) {
    for (const f of [155, 157, 233]) this.tone(f, f * 0.99, 1.1, 0.16, 'sawtooth');
    if (!record) return;
    this.run([523, 523, 523, 698], 0.12, 0.14, 0.09, 1.15);
    for (const f of [349, 440, 523, 698, 880]) this.tone(f, f, 1, 0.06, 'square', 1.63, true);
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
    this.out = this.echo = this.crackle = null;
  }
}
