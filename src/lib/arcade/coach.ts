/**
 * The tutorial's judgement: sees which hand this player shoots with, measures how
 * far apart they hold an imaginary ball, then watches them lift and release a real one and says what to
 * change. No DOM and no scene, so it can be tested with synthetic motion.
 */
import type { Fix, Tutorial, TutorialHint } from './types';

/** What the coach sees of one camera frame. */
export interface Glimpse {
  /** Between the palms, in palm lengths. NaN unless both hands are in view. */
  gap: number;
  /** Point between the hands, in frame heights. */
  centre: { x: number; y: number };
  /** How high each hand is, player's left first, in palm lengths. Null when not in view. */
  heights: (number | null)[];
  /** Per hand that could be shooting: 1 upright, 0 pointing at the hoop, below that folded over. Null when not in view. */
  upright: (number | null)[];
  holding: boolean;
  /** How high the hands are carrying, in metres. */
  height: number;
  /** Degrees the elbows are bent, or null when they're out of the picture. */
  bend: number | null;
  /** The marker is off the hoop. */
  astray: boolean;
}

/**
 * One hand up and the other down by at least `apart` palm lengths, or out of the picture.
 * `sink`: how far the raised one may come down before it counts as lowering that too.
 * The first `lead` ms are for reading, and for hands the tracker hasn't found yet.
 */
const PICK = { apart: 2.5, sink: 0.8, ms: 1000, lead: 900, nudge: 3500 };
/**
 * Palm lengths, and frame heights for `drift`. Nothing counts for the first `lead` ms:
 * hands are still up from the screen before, and there's an instruction to read.
 * A real size 7 ball is about 2.9; people guess anything from 1.5 to 4.
 */
const HOLD = { min: 1.2, max: 4.2, wobble: 0.6, drift: 0.05, ms: 1300, lead: 2000 };
/** Metres. Clear of the hoop, so they look under the ball. */
const LIFT = { from: 1, to: 1.6, ms: 300 };
/** Elbows bent less than this have no shot in them. Waiting for them has a limit, ms: the wrist can do it alone. */
const BENT = 40;
const PATIENCE = 5000;
/** `upright` at which the release detector calls a hand folded. */
const FOLDED = 0.19;
/** Share of a full fold that shows they meant to shoot. */
const PARTLY = 0.38;
/** A new hint waits its turn, or the card would flicker faster than anyone reads. */
const READ_MS = 1600;
const DONE_MS = 1700;
const LESSON_MS = 3200;
/** No shot stays up this long: past it, stop waiting for one to land. */
const FLIGHT_MS = 4000;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export class Coach {
  step: Tutorial['step'] = 'hand';
  /** The hand they shoot with, once `hand` is done. */
  shooting: 0 | 1 | null = null;
  progress = 0;
  hint: TutorialHint | null = null;
  tries = 0;

  private since = -1;
  /** The hand that's up by itself, since when, and the highest it's been. */
  /** `solo`: one hand, with a phone in the other. There's no gap to measure then. */
  constructor(private readonly solo = false) {}

  private raised: { hand: 0 | 1; t: number; top: number } | null = null;
  private hintAt = -Infinity;
  /** When the practice shot now in the air left, if there is one. */
  private shotAt = -Infinity;
  /** What went wrong last time, said again when it's time to fold. */
  private lesson: TutorialHint | null = null;
  private trail: (Glimpse & { t: number; fold: number })[] = [];

  /** How far off a practice shot may be. Less with every miss, so nobody is stuck here for good. */
  get assist(): number {
    return [1, 1, 0.4][this.tries] ?? 0;
  }

  get view(): Tutorial {
    return { step: this.step, progress: Math.round(this.progress * 50) / 50, hint: this.hint, tries: this.tries };
  }

  private go(step: Tutorial['step'], t: number) {
    this.step = step;
    this.since = t;
    this.progress = 0;
    this.hint = null;
    this.hintAt = -Infinity;
    this.trail = [];
  }

  /** Hands are where they were asked to be, or on their way there: no time to call them out of frame. */
  settling(t: number, visible: number): boolean {
    return this.step === 'hand' ? visible > 0 : this.step === 'hold' && t - this.since < HOLD.lead;
  }

  private say(hint: TutorialHint | null, t: number, now = false) {
    if (hint === this.hint || (!now && t - this.hintAt < READ_MS)) return;
    this.hint = hint;
    this.hintAt = t;
  }

  /** Returns the measured gap on the frame the hold is confirmed. */
  watch(t: number, seen: Glimpse): number | null {
    if (this.since < 0) this.since = t;
    const ups = seen.upright.filter((u) => u !== null);
    const fold = ups.length ? clamp01((1 - Math.min(...ups)) / (1 - FOLDED)) : 0;
    this.trail = this.trail.filter((s) => t - s.t <= HOLD.ms + 100);
    this.trail.push({ ...seen, t, fold });
    if (this.step === 'hand') this.pick(t, seen);
    else if (this.step === 'hold') return this.hold(t, seen);
    else if (this.step === 'lift') this.lift(t, seen);
    else if (this.step === 'release') this.release(t, seen, fold);
    return null;
  }

  private pick(t: number, { heights }: Glimpse) {
    const [left, right] = heights.map((h) => h ?? -Infinity);
    const hand = right > left ? 1 : 0;
    const top = Math.max(left, right);
    // Neither, or both.
    const clear = top > -Infinity && Math.abs(left - right) >= PICK.apart;
    const { raised } = this;
    if (!clear || t - this.since < PICK.lead) {
      this.raised = null;
      this.progress = 0;
      if (Math.min(left, right) > -Infinity && t - this.since > PICK.nudge) this.say('lowerOne', t);
      return;
    }
    // Lowering both, one after the other, isn't an answer.
    if (raised?.hand !== hand || raised.top - top > PICK.sink) {
      this.raised = { hand, t, top };
      return;
    }
    raised.top = Math.max(raised.top, top);
    this.say(null, t, true);
    this.progress = clamp01((t - raised.t) / PICK.ms);
    if (t - raised.t < PICK.ms) return;
    this.shooting = hand;
    this.go(this.solo ? 'lift' : 'hold', t);
  }

  private hold(t: number, { gap }: Glimpse): number | null {
    // Out of view: the warning on screen says so already.
    if (Number.isNaN(gap) || t - this.since < HOLD.lead) {
      this.trail = [];
      this.progress = 0;
      return null;
    }
    const fits = gap >= HOLD.min && gap <= HOLD.max;
    if (!fits) {
      this.trail = [];
      this.progress = 0;
      this.say(gap > HOLD.max ? 'closer' : 'wider', t);
      return null;
    }
    if (this.hint !== 'still') this.say(null, t, true);
    // Steady for as far back as every sample agrees with this one.
    const last = this.trail[this.trail.length - 1];
    let from = this.trail.length - 1;
    while (from > 0) {
      const s = this.trail[from - 1];
      const moved = Math.hypot(s.centre.x - last.centre.x, s.centre.y - last.centre.y);
      if (Math.abs(s.gap - gap) > HOLD.wobble || moved > HOLD.drift) break;
      from--;
    }
    const steady = this.trail.slice(from);
    const held = t - steady[0].t;
    this.progress = clamp01(held / HOLD.ms);
    if (held > 500) this.say(null, t);
    else if (t - this.since > HOLD.lead + 2500 && held < 250) this.say('still', t);
    if (held < HOLD.ms) return null;
    const gaps = steady.map((s) => s.gap).sort((a, b) => a - b);
    this.go('lift', t);
    return gaps[gaps.length >> 1];
  }

  private lift(t: number, { holding, height, bend }: Glimpse) {
    if (!holding) {
      this.progress = 0;
      this.trail = [];
      // Let them watch the shot, then read why it missed.
      const wait = this.lesson ? LESSON_MS : 900;
      if (t - this.shotAt > FLIGHT_MS && t - this.since > wait) this.say('ready', t);
      return;
    }
    const patient = this.tries === 0 && t - this.since < PATIENCE;
    // At arm's length from a phone the elbow is often out of the picture, and nobody can step back from it.
    const unseen = this.solo ? null : 'stepBack';
    const elbows = !patient ? null : bend === null ? unseen : bend < BENT ? 'bend' : null;
    if (elbows && t - this.since > 900) this.say(elbows, t);
    else if (this.hint) this.say(null, t, this.hint === 'ready');
    this.progress = clamp01((height - LIFT.from) / (LIFT.to - LIFT.from));
    const up = this.trail.filter((s) => t - s.t <= LIFT.ms);
    const long = t - this.trail[0].t >= LIFT.ms && t - this.since > 700;
    if (!elbows && long && up.every((s) => s.holding && s.height >= LIFT.to)) {
      this.go('release', t);
      if (this.lesson !== 'again') this.say(this.lesson, t);
    }
  }

  private release(t: number, { holding, height }: Glimpse, fold: number) {
    if (!holding) {
      // Shot, so wait to see where it lands. Otherwise they dropped it.
      if (t - this.shotAt > FLIGHT_MS) this.go('lift', t);
      return;
    }
    this.progress = fold;
    const recent = this.trail.filter((s) => t - s.t <= 900);
    const heights = recent.map((s) => s.height);
    const deepest = Math.max(...recent.map((s) => s.fold));
    const drop = Math.max(...heights) - height;
    const heave = height - Math.min(...heights);
    if (recent.length > 8 && recent.every((s) => s.astray)) this.say('aim', t);
    else if (this.hint === 'aim' && !recent.some((s) => s.astray)) this.say(null, t);
    // Folded, and still holding: say which rule the fold missed.
    else if (recent.length > 8 && recent.filter((s) => s.fold >= 1).length * 2 > recent.length)
      this.say(drop > 0.2 ? 'armUp' : 'faster', t);
    else if (deepest > PARTLY && deepest < 1 && fold < deepest - 0.25) this.say(drop > 0.25 ? 'armUp' : 'further', t);
    else if (deepest < PARTLY && (heave > 0.3 || drop > 0.3)) this.say('fold', t);
    else if (t - this.since > 4500 && (!this.hint || this.hint === this.lesson)) this.say('fold', t);
  }

  /** A practice shot left the hands. */
  shot(t: number) {
    this.shotAt = t;
    this.hint = null;
    this.tries++;
    this.progress = 1;
  }

  /** ...and this is how it went. */
  landed(t: number, label: string, made: boolean, fix: Fix | null = null) {
    if (this.step !== 'lift' && this.step !== 'release') return;
    this.shotAt = -Infinity;
    if (made) return this.go('done', t);
    const why: Record<string, TutorialHint> = { short: 'soft', long: 'hard', left: 'left', right: 'right' };
    this.go('lift', t);
    this.lesson = fix === 'bendMore' || fix === 'bendLess' ? fix : (why[label] ?? 'again');
    this.say(this.lesson, t, true);
  }

  finished(t: number): boolean {
    return this.step === 'done' && t - this.since > DONE_MS;
  }
}
