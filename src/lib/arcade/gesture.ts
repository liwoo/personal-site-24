/**
 * Turns hand landmarks (or a pointer) into two things: "are they holding the
 * ball?" and "was that a shot, and how fast?". Pure functions and small state machines, no
 * DOM, so they can be tested with recorded or synthetic motion.
 */

import { Arms, DRIVE, type ArmPair, type ArmReader } from './arms';
import type { Fix, OutOfFrame } from './types';

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** What the tracker worker returns for one camera frame. */
export interface HandFrame {
  /** Capture time, ms. */
  t: number;
  /** Image landmarks, 0..1, not mirrored. */
  image: Point[];
  /** Metric landmarks around the hand's centre. */
  world: Point[];
  /** The player's actual hand. */
  side: 'left' | 'right';
}

export interface Flick {
  /** At its fastest: palm lengths per second for a wrist, stage heights for a drag. NaN if it wasn't seen. */
  speed: number;
  /** The tracker blinked, or saw only part of the fold, so it may well have been faster. */
  patchy?: boolean;
}

export interface Drag extends Flick {
  /** Sideways drift against the main motion. Positive is to the player's right. */
  slope: number;
}

export interface Palm {
  /** Mirrored, 0 = player's left edge of the frame, 1 = right edge. */
  x: number;
  /** 0 = bottom of the frame, 1 = top. */
  y: number;
  /** Palm length in frame heights: the yardstick that makes speed distance-independent. */
  size: number;
}

export function palmOf(image: Point[], aspect: number): Palm {
  const mean = { x: 0, y: 0 };
  for (const i of [0, 5, 9, 13, 17]) {
    mean.x += image[i].x / 5;
    mean.y += image[i].y / 5;
  }
  const span = (a: number, b: number) => Math.hypot((image[a].x - image[b].x) * aspect, image[a].y - image[b].y);
  // Whichever axis is less foreshortened gives the better estimate.
  return { x: 1 - mean.x, y: 1 - mean.y, size: Math.max(span(0, 9), span(5, 17) * 1.3) };
}

/**
 * How high the fingertips are above the wrist, in palm lengths. About 1.5 for an
 * open hand facing the camera, 0.8 for a fist, and zero or below once the wrist
 * has folded forward over a shot.
 */
export function reach(image: Point[], size: number): number {
  return (image[0].y - (image[8].y + image[12].y + image[16].y + image[20].y) / 4) / size;
}

interface Sample {
  t: number;
  x: number;
  y: number;
}

/** Below this, moving the ball around is just moving the ball around. */
const WINDOW = 110;
const MEMORY = 260;

/**
 * Watches a dragged ball for a throw: a fast upward move that ends, either
 * because the pointer slows down or because it lets go.
 */
export class ShotDetector {
  private samples: Sample[] = [];
  private peak: (Drag & { t: number }) | null = null;

  /** `minRise`: how far up the motion must carry, so a twitch isn't a shot. */
  constructor(
    private readonly minSpeed: number,
    private readonly minRise = 0
  ) {}

  reset() {
    this.samples = [];
    this.peak = null;
  }

  private velocity(now: number): { vx: number; vy: number } | null {
    // Normally the last 110 ms. On a slow device that may be a single frame, so
    // stretch back to three samples as long as they're still part of one motion.
    let recent = this.samples.filter((s) => now - s.t <= WINDOW);
    if (recent.length < 3) recent = this.samples.slice(-3).filter((s) => now - s.t <= MEMORY);
    // A fast mouse reports every millisecond, and a pixel in a millisecond isn't a flick.
    if (recent.length < 2 || now - recent[0].t < 30) return null;
    // Least-squares slope: steadier than differencing two noisy frames.
    let mt = 0;
    let mx = 0;
    let my = 0;
    for (const s of recent) {
      mt += s.t / recent.length;
      mx += s.x / recent.length;
      my += s.y / recent.length;
    }
    let tt = 0;
    let tx = 0;
    let ty = 0;
    for (const s of recent) {
      tt += (s.t - mt) ** 2;
      tx += (s.t - mt) * (s.x - mx);
      ty += (s.t - mt) * (s.y - my);
    }
    if (tt < 1) return null;
    return { vx: (tx / tt) * 1000, vy: (ty / tt) * 1000 };
  }

  /** `x`, `y` in player space (right and up positive). */
  update(t: number, x: number, y: number): Drag | null {
    this.samples.push({ t, x, y });
    while (t - this.samples[0].t > 700) this.samples.shift();
    const v = this.velocity(t);
    if (!v) return null;
    if (this.peak && t - this.peak.t > MEMORY) this.peak = null;
    if (v.vy >= this.minSpeed && (!this.peak || v.vy > this.peak.speed)) {
      this.peak = { speed: v.vy, slope: v.vx / v.vy, t };
    }
    return this.peak && v.vy < this.peak.speed * 0.6 ? this.take() : null;
  }

  /** The pointer lifted: shoot if it was on its way up. */
  end(t: number): Drag | null {
    if (this.peak && t - this.peak.t <= MEMORY) return this.take();
    return null;
  }

  private take(): Drag | null {
    const { speed, slope, t } = this.peak!;
    const top = this.samples[this.samples.length - 1].y;
    const low = Math.min(...this.samples.filter((s) => t - s.t <= 450).map((s) => s.y));
    if (top - low < this.minRise) {
      this.peak = null;
      return null;
    }
    this.reset();
    return { speed, slope };
  }
}

/**
 * Whether the hand leans back under the ball, the way a shooter holds it: the
 * fingers point away from the camera. Folded forward they'd point at it.
 */
export function cocked(world: Point[]): boolean {
  const palm = Math.hypot(world[9].x - world[0].x, world[9].y - world[0].y, world[9].z - world[0].z);
  return (world[8].z + world[12].z + world[16].z + world[20].z) / 4 - world[0].z > palm * 0.4;
}

/** The model's idea of a palm, metres. */
const PALM = 0.095;
/**
 * How far the fingertips are nearer the camera than the wrist, in palm lengths. The model gives
 * depth twice, once in metres and once in the picture. Either can be off, so it takes both.
 */
function inFront({ image, world }: HandFrame, aspect: number): number {
  const depth = (points: Point[]) => points[0].z - (points[8].z + points[12].z + points[16].z + points[20].z) / 4;
  return depth(world) / PALM + (depth(image) * aspect * 0.5) / palmOf(image, aspect).size;
}

/** Fingertip height, in palm lengths above the wrist. */
const FOLD = {
  /** The hand has to have been up this recently, ms, and at least this far. */
  within: 600,
  up: 0.9,
  /** Folded over once the fingertips come down to here. */
  down: 0.3,
  /** Reaching down lowers the fingers too, but it takes the wrist with it. */
  wristDrop: 0.7,
  /** Give the fold this long to finish, ms, so its full speed is measured. */
  finish: 70,
  by: 0.6,
  /** The same with the arm straightening behind it. That's a shot, so meet it halfway. */
  driven: { down: 0.65, by: 0.45 },
  /** The hand we know they shoot with needn't fold as far, but its wrist has to stay up. */
  shooting: { down: 0.45, by: 0.5, driven: { down: 0.75, by: 0.4 }, wristDrop: 0.4 },
};
/**
 * Few people fold that far, and to a camera below the hands a good fold hardly looks like
 * one. So for the shooting hand a sudden change is enough, within this long, ms.
 */
const SNAP = {
  within: 350,
  /** On the way up: the fingers come down, or swing up from leaning back under the ball. */
  rising: { fall: 0.4, swing: 0.45, from: 1.4, back: 0.9 },
  /** With a still arm: quicker, further, and the knuckles come down too or it's only a fist. */
  still: { within: 200, fall: 0.6, knuckles: 0.15 },
  /** The wrist going up this far, in palms, is a rising arm too. Elbows are often out of view. */
  climb: 0.8,
  /** A hand has to have been this open to shoot at all. */
  open: 0.7,
  /** The start of all that, when the rest of it was a blur. */
  launch: { climb: 0.4, turn: 0.15 },
};
/**
 * An arm going up, pumping or pushing at the camera shortens a hand too, but the fingers go on
 * pointing the same way. In a flick they come over the front, by at least this much `over`,
 * within this long, ms. On recorded shots that's true of 9 flicks in 10 or more, and of 1 arm
 * move in 10 or fewer.
 */
const FLICKED = { by: 0.9, within: 400 };
/** For kids: half a flick will do. As in `FOLD.shooting`, `SNAP.rising` and `FLICKED`. */
const EASY = {
  fold: { down: 0.85, by: 0.35, driven: { down: 0.95, by: 0.3 }, wristDrop: 0.7 },
  fall: 0.3,
  swing: 0.35,
  flicked: 0.45,
};
/**
 * A hand that vanishes on its way up may have flicked, or only blurred or slipped out of the
 * picture. Then it's soon back, and open. Give it this long, ms.
 */
const VANISHED = 230;
/** Longer than this, ms, and we've no idea what it's doing. */
const UNSEEN = 700;

/** The shooting end of an arm at one moment. See `FoldDetector.update`. */
interface Look {
  t: number;
  reach: number;
  knuckles: number;
  wrist: number;
  size: number;
  /** How far the fingertips are out in front of the wrist, as in `inFront`. */
  front: number;
}

/**
 * Why a hand looks short: below 0 it's folded forwards, over the front, above 0 it leans back.
 * Folding brings the fingertips down faster than the knuckles. Fitted to rendered clips of both.
 */
const lean = ({ reach, knuckles }: Look) => reach - knuckles * (0.8 + 1.3 * knuckles);

/** What a hand is there for. `either` until we know which one shoots. */
type Role = 'either' | 'shooting' | 'guide';

/**
 * The release of a jump shot: the wrist folds forward and the fingers drop over
 * it, as if reaching into a jar. A straightening arm makes a small fold enough, but
 * the arms alone never fire, however fast they move.
 */
export class FoldDetector {
  /** Junior mode: see `EASY`. */
  easy = false;
  private samples: Look[] = [];
  private foldedAt = -1;

  reset() {
    this.samples = [];
    this.foldedAt = -1;
  }

  /**
   * `reach` as above and `knuckles` the same for those, in palm lengths. `wrist` is its height
   * and `size` a palm's length, in frame heights: a hand pushed at the camera grows, which mustn't look like sinking.
   */
  update(
    t: number,
    reach: number,
    knuckles: number,
    wrist: number,
    size: number,
    front: number,
    driving = false,
    back = false,
    role: Role = 'either'
  ): Flick | null {
    this.samples = this.samples.filter((s) => t - s.t <= FOLD.within);
    this.samples.push({ t, reach, knuckles, wrist, size, front });
    if (this.foldedAt < 0) {
      const snapped = role !== 'guide' && this.snapped(driving, role);
      // Leaning back under the ball lowers the fingers too. That's loading, not shooting.
      if (back && !snapped) return null;
      // Guide hands get dragged along by the arm next to them, so for those only a full fold will do.
      const eager = role === 'guide' ? FOLD : this.easy ? EASY.fold : role === 'shooting' ? FOLD.shooting : FOLD;
      const { down, by } = driving && role !== 'guide' ? eager.driven : eager;
      // Hidden under the ball until now, and already folded: only a release does that.
      const revealed =
        driving && role !== 'guide' && reach <= 0 && this.samples[0].reach <= FOLD.down && t - this.samples[0].t >= 30;
      if (!snapped && !revealed && !this.dropped(down, by, eager.wristDrop)) return null;
      if (!this.swung()) return null;
      this.foldedAt = t;
    }
    return t - this.foldedAt >= FOLD.finish ? this.take() : null;
  }

  /**
   * The hand vanished. Folded towards the camera it's hard to see, so that can be a release.
   * So can flying out of the top of the picture with the arm behind it. A guide hand just
   * slips off the ball or behind it.
   */
  lost(gone: number, role: Role = 'either', driving = false, held = true): Flick | null {
    if (this.foldedAt >= 0) return this.take();
    // Still folded from the last shot, it hasn't started on this one.
    if (role === 'guide' || !this.samples.some((s) => s.reach >= SNAP.open)) return null;
    if (this.dropped(1, 0.4) && this.swung()) return this.take();
    if (gone < VANISHED || !held) return null;
    return (driving && this.climbing()) || (role === 'shooting' && this.launched()) ? this.take() : null;
  }

  /** A flick, going by how suddenly the hand changed rather than by where it ended up. */
  private snapped(driving: boolean, role: Role): boolean {
    const now = this.samples[this.samples.length - 1];
    const rising = driving || this.climbing();
    if (!rising && role !== 'shooting') return false;
    const recent = this.samples.filter((s) => now.t - s.t <= (rising ? SNAP.within : SNAP.still.within));
    const top = recent.reduce((a, b) => (b.reach > a.reach ? b : a));
    const fall = top.reach - now.reach;
    if (!rising) {
      const { fall: enough, knuckles } = SNAP.still;
      const sunk = (top.wrist - now.wrist) / now.size > FOLD.shooting.wristDrop;
      return fall >= enough && top.knuckles - now.knuckles >= knuckles && !sunk && this.forwards();
    }
    const low = recent.reduce((a, b) => (b.reach < a.reach ? b : a));
    const { from, back } = SNAP.rising;
    const { fall: enough, swing } = this.easy ? EASY : SNAP.rising;
    // From leaning back, that is. Fingers that were tipped forwards are only straightening up,
    // and a hand that was folded right over is coming back from the last shot.
    const leant =
      low.knuckles > 0.15 &&
      low.reach > 0 &&
      low.reach <= from &&
      low.reach * now.knuckles > now.reach * low.knuckles * back;
    return (top.reach >= SNAP.open && fall >= enough && this.forwards()) || (leant && now.reach - low.reach >= swing);
  }

  /**
   * Whether it got here by folding forwards. Pointing straight at the camera or straight away
   * from it look much the same, so go by the way down too.
   */
  private forwards(): boolean {
    const now = this.samples[this.samples.length - 1];
    const top = this.samples.reduce((a, b) => (b.reach > a.reach ? b : a));
    const way = this.samples.filter((s) => s.t > top.t && s.knuckles > 0.4 && s.knuckles < 0.85);
    return way.reduce((sum, s) => sum + lean(s), lean(now)) < 0;
  }

  /** The fingers have come over forwards, wherever the arm took the hand meanwhile. */
  private swung(): boolean {
    const now = this.samples[this.samples.length - 1];
    const over = (s: Look) => s.front - lean(s);
    const enough = this.easy ? EASY.flicked : FLICKED.by;
    return this.samples.some((s) => now.t - s.t <= FLICKED.within && over(now) - over(s) >= enough);
  }

  /** The hand is on its way up. */
  private climbing(by = SNAP.climb): boolean {
    const now = this.samples[this.samples.length - 1];
    return this.samples.some((s) => now.t - s.t <= SNAP.within && (now.wrist - s.wrist) / now.size >= by);
  }

  /** On its way up and already turning over when it was last seen, which in a dim room is early. */
  private launched(): boolean {
    const now = this.samples[this.samples.length - 1];
    const turned = this.samples.some(
      (s) => now.t - s.t <= SNAP.within && Math.abs(now.reach - s.reach) >= SNAP.launch.turn
    );
    return turned && this.climbing(SNAP.launch.climb);
  }

  /** Whether the fingers have come down to `to`, by at least `by`, with the wrist staying up. */
  private dropped(to: number, by: number, sink = FOLD.wristDrop): boolean {
    const now = this.samples[this.samples.length - 1];
    if (!now || now.reach > to || !this.forwards()) return false;
    let up = false;
    for (const s of this.samples) {
      if ((s.wrist - now.wrist) / now.size > sink) return false;
      if (s.reach >= FOLD.up && s.reach - now.reach >= by) up = true;
    }
    return up;
  }

  private take(): Flick {
    // Only the end of it came into view, which says nothing about how fast it was.
    const whole = this.samples.some((s) => s.reach >= FOLD.up);
    // Leaning back under the ball, the first half of a flick lifts the fingertips.
    // Fastest stretch of the fold, over long enough to outweigh a noisy frame.
    let best: Flick = { speed: NaN };
    const last = this.samples[this.samples.length - 1];
    for (let i = 0; whole && i < this.samples.length; i++) {
      const from = this.samples[i];
      const to = this.samples.find((s) => s.t - from.t >= 60);
      if (!to) break;
      const fall = Math.abs(from.reach - to.reach);
      const speed = (fall * 1000) / (to.t - from.t);
      if (fall > 0.2 && !(speed <= best.speed)) {
        // Still open, or still getting faster: the ball left before the wrist was done.
        const partly = last.reach > FOLD.shooting.driven.down || to === last;
        best = { speed, patchy: partly || to.t - from.t > 110 };
      }
    }
    this.reset();
    return best;
  }
}

/** Typical speed of the fingertips in a release, palm lengths per second. A palm is about 9.5 cm. */
export const USUAL_FOLD = 30;
/**
 * Distance between palm centres, in palm lengths. Round a size 7 ball it's about
 * this. Hands held up at shoulder width are over 4.
 */
const TYPICAL_GAP = 2.9;

type Edge = 'left' | 'right' | 'top' | 'bottom';

/**
 * Which edge a palm is slipping past, as the player sees it. Fingers may stick
 * out: the tracker copes with that, and high releases do it all the time.
 */
function edgeOf(image: Point[]): Edge | null {
  const palm = [0, 5, 9, 13, 17].map((i) => image[i]);
  const xs = palm.map((p) => 1 - p.x);
  const ys = palm.map((p) => p.y);
  const past: [Edge, number][] = [
    ['left', -Math.min(...xs)],
    ['right', Math.max(...xs) - 1],
    ['top', -Math.min(...ys)],
    ['bottom', Math.max(...ys) - 1],
  ];
  const [edge, by] = past.reduce((a, b) => (b[1] > a[1] ? b : a));
  return by > -0.03 ? edge : null;
}

/** The edge a hand that's gone probably left by: the one it was last near. */
function wentPast({ edge, palm }: HandReader): Edge | null {
  if (edge) return edge;
  const room: [Edge, number][] = [
    ['left', palm.x],
    ['right', 1 - palm.x],
    ['top', 1 - palm.y],
    ['bottom', palm.y],
  ];
  const [nearest, by] = room.reduce((a, b) => (b[1] < a[1] ? b : a));
  return by < 0.25 ? nearest : null;
}

/** One tracked hand, smoothed. */
export class HandReader {
  palm: Palm = { x: 0.5, y: 0.5, size: 0.2 };
  side: 'left' | 'right';
  /** Last time this hand was tracked, ms. */
  seen = -Infinity;
  /** The same, or just its wrist: a hand under a ball is hard to make out. */
  here = -Infinity;
  /** Leaning back under the ball. */
  cocked = false;
  /** Not folded over, so you can tell which way it points. */
  clear = false;
  /** Where this hand holds the ball. Built up from the wrist, so folding it over doesn't move it. */
  anchor = { x: 0.5, y: 0.5 };
  /** The wrist itself, as in `palm`. */
  wrist = { x: 0.5, y: 0.5 };
  /** 1 upright, 0 pointing at the hoop, -1 folded right over. */
  upright = 1;
  /** A release that completed on this frame. */
  shot: Flick | null = null;
  /** The edge of the picture this hand is slipping past. */
  edge: Edge | null = null;
  private votes = 0;
  readonly fold = new FoldDetector();

  constructor(side: 'left' | 'right') {
    this.side = side;
  }

  rest() {
    this.fold.reset();
    this.shot = null;
  }

  /** Not in this frame, and not for a little while. */
  lost(t: number, role: Role, driving: boolean, held: boolean): Flick | null {
    if (t - this.seen < 60 || t - this.seen > UNSEEN) return null;
    // If it wasn't, remember what it looked like. A quick flick blurs, and then it's back, folded.
    return this.fold.lost(t - this.seen, role, driving, held);
  }

  /** No hand in this frame, but the arm says where its wrist is. */
  follow(t: number, { wrist }: ArmReader) {
    this.here = t;
    this.edge = null;
    this.wrist = { ...wrist };
    const y = wrist.y + this.palm.size * 0.8;
    this.anchor = { x: mixed(this.anchor.x, wrist.x), y: mixed(this.anchor.y, y) };
  }

  read(frame: HandFrame, aspect: number, driving: boolean, role: Role) {
    const { t } = frame;
    const fresh = t - this.seen > 1000;
    this.seen = this.here = t;
    const raw = palmOf(frame.image, aspect);
    // Fast up, slow down: tilting the hand shortens it but doesn't move it away.
    const { size: last } = this.palm;
    const size = fresh ? raw.size : last + (raw.size - last) * (raw.size > last ? 0.35 : 0.04);
    this.palm = { ...raw, size };

    // One frame's left/right label is often wrong mid-flick, so take a running vote.
    const vote = frame.side === 'right' ? 1 : -1;
    this.votes = fresh ? vote * 2 : Math.max(-6, Math.min(6, this.votes + vote));
    if (fresh || Math.abs(this.votes) > 2) this.side = this.votes > 0 ? 'right' : 'left';

    const { image } = frame;
    const wrist = image[0];
    this.wrist = { x: 1 - wrist.x, y: 1 - wrist.y };
    this.anchor = { x: raw.x, y: 1 - wrist.y + size * 0.8 };
    const height = reach(image, size);
    const knuckles = (wrist.y - (image[5].y + image[9].y + image[13].y + image[17].y) / 4) / size;
    this.upright = Math.max(-1, Math.min(1, height / 1.6));
    this.cocked = cocked(frame.world);
    this.clear = height >= 0.6 || this.cocked;
    this.shot = this.fold.update(
      t,
      height,
      knuckles,
      1 - wrist.y,
      size,
      inFront(frame, aspect),
      driving,
      this.cocked,
      role
    );
    this.edge = edgeOf(image);
  }
}

const mixed = (from: number, to: number) => from + (to - from) * 0.4;

export interface Hold {
  /** Both hands have been out of the picture too long to be holding anything. */
  drop: boolean;
  shot: Flick | null;
  /** Which hand shot, as an index into `hands`. */
  shooter: 0 | 1;
}

/** How long a fold of the guide hand waits for the shooting hand to fold too, ms. */
const SECOND = 160;
/** Clear looks at a hand that tell left from right, and as many as we keep count of. */
const PLAIN = 8;
const SURE = 24;
/**
 * After a release nothing counts as a shot for this long, ms. Arms coming down and going back
 * up look too much like another one.
 */
export const BREAK = 2000;
/** The next ball sets off this much sooner, ms: a moment to land, and one for the hands to settle on it. */
const TOSS = 500;
/** Shots in a row by the same hand that settle which one shoots, whatever we were told. */
const CONVINCED = 2;

/** Ready to take a ball: upright, or already leaning back under one. */
const open = (h: HandReader) => h.upright >= 0.6 || (h.cocked && h.upright > -0.2);

/**
 * Two hands, one ball.
 *  - The next ball arrives by itself as soon as the hands are `ready` for it, which is
 *    never before the `BREAK` after a shot is nearly over.
 *  - After that one hand may drop out of view, since a hand hidden behind the
 *    other is normal when gripping a ball.
 *  - Raising the arms only raises the ball: it sets where the shot starts from.
 *  - Bending the elbows loads the shot.
 *  - Folding a wrist forward releases it, ideally as the arm straightens. The other
 *    hand is just the guide. Once we know which is which, the shooting hand goes at
 *    the first sign of a fold, and the guide only when it clearly shot by itself.
 */
export class PairReader {
  /** Player's left and right, by where they are in the picture. */
  readonly hands = [new HandReader('left'), new HandReader('right')] as const;
  readonly arms = new Arms();
  /** Point between the palms, as fractions of the frame. */
  centre = { x: 0.5, y: 0.5 };
  private size = 0.2;
  /** Between the palms, in palm lengths. NaN unless both hands are in view. */
  gap = NaN;
  /** Latest `gap` that was measured. */
  private lastGap = TYPICAL_GAP;
  /** How far apart this player holds a ball. */
  private span = TYPICAL_GAP;
  /** From each hand to the centre, in case the other one disappears. */
  private readonly offset = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  private seen = -Infinity;
  private heldSince = -Infinity;
  private shotAt = -Infinity;
  /** How far each elbow was bent before the last shot. */
  private readonly bent = [0, 0];
  /** The guide hand folded. Its shot, unless the shooting hand is right behind. */
  private second: { t: number; shot: Flick; shooter: 0 | 1 } | null = null;
  private streak: { hand: 0 | 1; shots: number } = { hand: 1, shots: 0 };
  /** Left or right by the look of it: how sure we are, below 0 for left. */
  private looks = 0;
  /** The player told us which hand it is, so stop working it out. */
  private picked = false;

  /** `solo`: one hand shoots by itself, because the other one is holding the phone. */
  constructor(private readonly solo = false) {
    this.arms.solo = solo;
  }

  /** Junior mode: half a flick counts, and so does pushing the ball at the hoop. */
  set easy(on: boolean) {
    this.pushes = on;
    for (const hand of this.hands) hand.fold.easy = on;
  }
  private pushes = false;

  /**
   * Which slot a hand that's by itself belongs in. Where it is in the picture says
   * nothing, so go by the look of it. Changing the phone over to the other hand is fine:
   * after a couple of seconds this follows.
   */
  place(frame: HandFrame, aspect: number): 0 | 1 {
    if (this.picked && this.shooting !== null) return this.shooting;
    // Edge on or folded over, left and right look much the same.
    if (reach(frame.image, palmOf(frame.image, aspect).size) > 1)
      this.looks = Math.max(-SURE, Math.min(SURE, this.looks + this.sideOf(frame, aspect)));
    const hand = this.looks > 0 ? 1 : 0;
    if (Math.abs(this.looks) >= PLAIN && this.shooting !== hand) this.shooting = hand;
    return this.shooting ?? hand;
  }

  /**
   * 1 for a right hand, -1 for a left one, by two votes out of three. The tracker's own
   * label can be wrong for a whole round. Then there's the thumb: you shoot with the palm
   * towards the phone, so it's on the side of your head. And the arm the hand is on.
   */
  private sideOf({ t, image, side }: HandFrame, aspect: number): 1 | -1 {
    const [wrist, index, little] = [image[0], image[5], image[17]];
    const turn =
      (index.x - wrist.x) * (little.y - wrist.y) * aspect - (index.y - wrist.y) * (little.x - wrist.x) * aspect;
    const thumb = turn < 0 ? 1 : -1;
    const [left, right] = this.arms.each.map(
      (arm) =>
        t - arm.wristSeen < 300 && Math.hypot((arm.wrist.x - 1 + wrist.x) * aspect, arm.wrist.y - 1 + wrist.y) < 0.12
    );
    const arm = left === right ? 0 : right ? 1 : -1;
    // Without an arm to go by, the thumb settles a draw.
    const sum = thumb * 1.5 + (side === 'right' ? 1 : -1) + arm;
    return sum > 0 ? 1 : -1;
  }

  /** Forgets whose hands these are, for a new player. */
  forget() {
    this.shooting = null;
    this.looks = 0;
    this.picked = false;
  }

  /** The player says which hand they shoot with. That beats anything we'd learn from watching. */
  pick(t: number, hand: 0 | 1) {
    this.shooting = hand;
    this.picked = true;
    // Whatever either hand was halfway through was for its old job.
    this.took(t);
  }

  /** The hand this player shoots with, or null until we know. */
  get shooting(): 0 | 1 | null {
    return this.arms.shooting;
  }
  set shooting(hand: 0 | 1 | null) {
    this.arms.shooting = hand;
    this.streak.shots = 0;
  }

  rest() {
    for (const hand of this.hands) hand.rest();
    this.heldSince = this.shotAt = -Infinity;
    this.second = null;
  }

  private role(i: number): Role {
    return this.shooting === null ? 'either' : this.shooting === i ? 'shooting' : 'guide';
  }

  /** Which of the hands that folded took the shot. */
  private release(t: number, shots: (Flick | null)[]): { shot: Flick; shooter: 0 | 1 } | null {
    const { shooting } = this;
    if (shooting === null) {
      const [a, b] = shots;
      if (!a && !b) return null;
      // Both: the faster one, and a speed that wasn't seen loses.
      const shooter = !a || (b && !(b.speed <= a.speed) && !Number.isNaN(b.speed)) ? 1 : 0;
      return { shot: shots[shooter]!, shooter };
    }
    const mine = shots[shooting];
    if (mine) return { shot: mine, shooter: shooting };
    const shooter = shooting ? 0 : 1;
    const other = shots[shooter];
    if (other && !this.second) this.second = { t, shot: other, shooter };
    return this.second && t - this.second.t >= SECOND ? this.second : null;
  }

  /** Learns from who shot. Somebody may have skipped the tutorial, or changed hands. */
  private credit(hand: 0 | 1) {
    this.streak = { hand, shots: this.streak.hand === hand ? this.streak.shots + 1 : 1 };
    if (!this.picked && this.streak.shots >= CONVINCED && this.shooting !== hand) this.shooting = hand;
  }

  /** Learns how far apart this player holds a ball. */
  fit(gap = TYPICAL_GAP) {
    this.span = gap;
  }

  /** Hands up and open, so the next ball can land between them. */
  ready(t: number): boolean {
    const seen = this.hands.filter((h) => t - h.here < 200);
    const since = t - this.shotAt;
    const { shooting } = this;
    if (since < BREAK - TOSS || !seen.length || this.hands.some((_, i) => this.following(t, i))) return false;
    if (this.solo) return shooting !== null && t - this.hands[shooting].here < 200;
    // It takes two hands to start with. Later on one may be hidden for a bit.
    return seen.length === 2 || since < 1e4;
  }

  /** Still holding a follow-through: the hand is folded or, if it can't be seen, its arm is out. */
  private following(t: number, i: number): boolean {
    if (this.solo && i !== this.shooting) return false;
    const hand = this.hands[i];
    const arm = this.arms.each[i];
    if (t - hand.seen < 200) return !open(hand);
    return arm.visible(t) && arm.bend < this.bent[i] - DRIVE;
  }

  /** Whether the hand that isn't shooting is up and still on the ball. */
  guided(t: number, shooter: 0 | 1): boolean | null {
    if (this.solo) return null;
    const guide = this.hands[1 - shooter];
    return (
      t - guide.here < 700 && (guide.upright >= 0.55 || guide.cocked) && this.lastGap <= Math.max(4.4, this.span * 1.8)
    );
  }

  /** Call when a ball lands in the hands. */
  took(t: number) {
    this.heldSince = t;
    this.second = null;
    for (const hand of this.hands) hand.rest();
    for (const arm of this.arms.each) arm.rest();
  }

  /** Comes in a little after the hands from the same picture, and less often. */
  readArms(t: number, pair: ArmPair | null, aspect: number) {
    const wrists = this.hands.map((h) => (t - h.seen < 60 ? h.wrist : null));
    this.arms.read(t, pair, aspect, wrists);
  }

  /** `frames` has one entry per slot, undefined where that hand wasn't found. */
  read(t: number, frames: (HandFrame | undefined)[], aspect: number, holding: boolean): Hold {
    const result: Hold = { drop: false, shot: null, shooter: 1 };
    const { hands, offset } = this;
    let visible = 0;
    this.gap = NaN;
    const shots = hands.map((hand, i) => {
      const frame = frames[i];
      const arm = this.arms.each[i];
      if (!frame && this.solo && i !== this.shooting) return null;
      if (!frame) {
        if (t - arm.wristSeen < 200 && arm.raised) {
          hand.follow(t, arm);
          visible |= i + 1;
        }
        const held = !arm.visible(t) || arm.held(t);
        const flick = hand.lost(t, this.role(i), arm.driving(t), held);
        if (flick || !this.solo) return flick;
        // So close to a phone, a hand can blur away before its arm even starts to drive.
        const away = t - hand.seen;
        return away > VANISHED && away < UNSEEN && arm.raised && held && arm.driving(t) ? { speed: NaN } : null;
      }
      hand.read(frame, aspect, arm.driving(t), this.role(i));
      visible |= i + 1;
      return hand.shot;
    });
    // The jolt of taking the ball isn't a shot.
    const settled = t - this.heldSince >= 250 && t - this.shotAt >= BREAK;
    if (this.pushes)
      this.arms.each.forEach((arm, i) => {
        if (this.role(i) !== 'guide' && arm.pushed(t)) shots[i] ??= { speed: NaN };
      });
    const release = holding && settled ? this.release(t, shots) : null;
    if (release) {
      result.shot = release.shot;
      result.shooter = release.shooter;
      this.second = null;
      this.credit(release.shooter);
      this.shotAt = this.heldSince = t;
      this.arms.each.forEach((arm, i) => (this.bent[i] = arm.load(t) ?? 0));
      for (const hand of hands) hand.rest();
    }
    if (!visible) {
      // Long enough to notice the warning and get back in view.
      result.drop = holding && !result.shot && t - this.seen > 3000;
      return result;
    }
    this.seen = t;

    const [a, b] = hands;
    if (visible === 3) {
      this.size = (a.palm.size + b.palm.size) / 2;
      this.centre = { x: (a.anchor.x + b.anchor.x) / 2, y: (a.anchor.y + b.anchor.y) / 2 };
      hands.forEach(({ anchor }, i) => {
        offset[i] = { x: this.centre.x - anchor.x, y: this.centre.y - anchor.y };
      });
      this.gap = Math.hypot((a.anchor.x - b.anchor.x) * aspect, a.anchor.y - b.anchor.y) / this.size;
      this.lastGap = this.gap;
    } else {
      const i = visible - 1;
      this.size = hands[i].palm.size;
      this.centre = { x: hands[i].anchor.x + offset[i].x, y: hands[i].anchor.y + offset[i].y };
    }
    return result;
  }
}

/** Decides when to tell the player the webcam can't see their hands. */
export class FrameGuard {
  private shown: OutOfFrame | null = null;
  private next: OutOfFrame | null = null;
  private since = 0;

  reset() {
    this.shown = this.next = null;
  }

  update(t: number, hands: readonly HandReader[], holding: boolean): OutOfFrame | null {
    const now = this.look(t, hands, holding);
    if (now !== this.next) {
      this.next = now;
      this.since = t;
    }
    // Quick to warn about an edge, slower about a dropout, which tracking does by itself.
    const wait = now === 'missing' ? 500 : now ? 150 : 300;
    if (now !== this.shown && t - this.since >= wait) this.shown = now;
    return this.shown;
  }

  private look(t: number, hands: readonly HandReader[], holding: boolean): OutOfFrame | null {
    const here = hands.filter((h) => t - h.here < 200);
    const edges = hands.map((h) => (here.includes(h) ? h.edge : wentPast(h))).filter((e) => e !== null);
    const both = (a: Edge, b: Edge) => edges.includes(a) && edges.includes(b);
    if (both('left', 'right') || both('top', 'bottom') || here.some((h) => h.palm.size > 0.42)) return 'close';
    if (edges.length) return edges[0];
    // Gripping a ball, one hand often hides the other. That's fine.
    return here.length === hands.length || (holding && here.length) ? null : 'missing';
  }
}

/** Closer together than this, in frame widths, and it's hard to say which hand is further left. */
const CROSSED = 0.05;

/**
 * Decides which tracked hand is which from one frame to the next. MediaPipe
 * reorders hands freely, so match on position. A hand by itself goes to the slot on
 * their own side of the frame (0 = player's left, 1 = right).
 */
export function assignHands(slots: ({ x: number; y: number } | null)[], palms: Palm[]): number[] {
  const cost = (slot: number, palm: Palm) => {
    const last = slots[slot];
    if (last) return Math.hypot(palm.x - last.x, (palm.y - last.y) * 0.4);
    return 0.3 + (palm.x < 0.5 === (slot === 0) ? 0 : 0.1);
  };
  if (palms.length === 1) return [cost(0, palms[0]) <= cost(1, palms[0]) ? 0 : 1];
  if (palms.length === 0) return [];
  const [a, b] = palms;
  // Hands round a ball don't cross. This also puts them right for somebody sitting off to one side.
  if (Math.abs(a.x - b.x) > CROSSED) return a.x < b.x ? [0, 1] : [1, 0];
  return cost(0, a) + cost(1, b) <= cost(1, a) + cost(0, b) ? [0, 1] : [1, 0];
}

/** Drops a second detection of the same hand, which the tracker produces now and then. */
export function distinct(frames: HandFrame[], aspect: number): HandFrame[] {
  if (frames.length < 2) return frames;
  const [a, b] = frames.map((f) => palmOf(f.image, aspect));
  const apart = Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  return apart < Math.max(a.size, b.size) * 0.45 ? [frames[0]] : frames.slice(0, 2);
}

/**
 * What counts as this player's normal flick. Cameras, distances and people
 * differ, so the first three shots set it. Then it stays put: from there on the
 * ball goes as fast as it was flicked, and nothing bends to meet the player.
 */
export class Strength {
  private log: number;
  private shots = 0;
  constructor(private readonly usual: number) {
    this.log = Math.log(usual);
  }
  reset() {
    this.log = Math.log(this.usual);
    this.shots = 0;
  }
  /** Flick speed relative to normal, as a log: 0 is normal, 0.69 is twice as fast. */
  read(speed: number): number {
    const flick = Math.log(speed);
    if (this.shots < 3) {
      // Running average that starts from a typical player.
      this.shots++;
      this.log += (flick - this.log) / (this.shots === 1 ? 1.5 : this.shots);
    }
    return flick - this.log;
  }
}

/** How much a wrist and a pair of elbows say about a shot's power, and what 1 of that is in degrees. */
const BLEND = { wrist: 0.45, elbows: 0.55, alone: 0.8, degrees: 30 };
/** Measured bend at a player's usual set point, before they've shown us theirs. */
const USUAL_BEND = 70;

/**
 * How hard a two-handed shot is: elbows bent deeper and a wrist snapped faster
 * both add to it. Like `Strength`, the first three shots set what's normal here.
 */
export class Effort {
  private readonly wrist = new Strength(USUAL_FOLD);
  private usual = USUAL_BEND;
  private shots = 0;

  reset() {
    this.wrist.reset();
    this.usual = USUAL_BEND;
    this.shots = 0;
  }

  /** Bend against normal: 0 is normal, 1 a lot deeper, -1 a lot straighter. */
  loaded(load: number): number {
    return Math.max(-1.2, Math.min(1.2, (load - this.usual) / BLEND.degrees));
  }

  /** `load` is null when no elbow was seen. */
  read({ speed, patchy }: Flick, load: number | null): { power: number; wrist: number; elbows: number } {
    // With elbows to go by, a wrist speed that can't be trusted is better left out.
    const wrist = Number.isNaN(speed) || (patchy && load !== null) ? 0 : this.wrist.read(speed);
    if (load === null) return { power: wrist * BLEND.alone, wrist, elbows: 0 };
    if (this.shots < 3) {
      this.shots++;
      this.usual += (load - this.usual) / (this.shots === 1 ? 1.5 : this.shots);
    }
    const elbows = this.loaded(load);
    return {
      power: wrist * BLEND.wrist + elbows * BLEND.elbows,
      wrist: wrist * BLEND.wrist,
      elbows: elbows * BLEND.elbows,
    };
  }
}

/** The bigger reason a shot had too much or too little on it. */
export function fixFor({ power, wrist, elbows }: { power: number; wrist: number; elbows: number }): Fix {
  if (power < 0) return elbows < wrist ? 'bendMore' : 'faster';
  return elbows > wrist ? 'bendLess' : 'slower';
}

/** Shrinks small wobbles, leaves big ones almost alone. */
const steady = (n: number, wobble: number) => (n * n * n) / (n * n + wobble * wobble);

export interface Push {
  /** Multiplies the launch velocity of a perfect shot. */
  power: number;
  /** Extra sideways speed, m/s. */
  side: number;
}

/**
 * Effort to launch velocity. A soft shot really does fall short and a hard one
 * really does sail long. The only help is that small wobbles, which are mostly
 * camera noise, are damped: a ring forgives a few percent of speed.
 */
export function aimFrom(flick: number, slope: number): Push {
  return {
    power: Math.min(1.45, Math.max(0.5, Math.exp(0.6 * steady(flick, 0.4)))),
    side: Math.min(1.6, Math.max(-1.6, 0.9 * steady(slope, 0.4))),
  };
}
