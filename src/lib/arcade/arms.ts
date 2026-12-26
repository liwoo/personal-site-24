/**
 * The legs of a jump shot are out of the picture, so here the elbows do their
 * job: bending them loads the shot, straightening them drives it. Pure state, no DOM.
 */
import type { Point } from './gesture';

/** What the tracker worker returns for one arm. */
export interface ArmFrame {
  /** Shoulder, elbow, wrist: metric. */
  world: [Point, Point, Point];
  /** The same in the picture, 0..1, not mirrored. */
  image: [Point, Point, Point];
  /** How sure the model is that the shoulder and elbow, then the wrist, are in view. 0..1. */
  sure: number;
  wrist: number;
}

/** The player's left and right. */
export type ArmPair = [ArmFrame, ArmFrame];

const VISIBLE = 0.5;
/** How far apart the two models may put the same wrist, in frame heights. */
const ASTRAY = 0.14;
/** Losing sight of an arm for this long, ms, is normal. */
const GAP = 350;
/** How far back a bend still counts towards the shot, ms. */
const LOADED = 900;
/** An arm is held out once it hasn't bent or straightened more than this, in degrees, for this long, ms. */
const HELD = { over: 200, within: 7 };
/** An elbow that opens this many degrees is a push. The arm has to have been up this long before it starts, ms. */
const PUSH = { by: 46, after: 250 };
/** Degrees an elbow opens, as measured, once the arm is driving the ball. */
export const DRIVE = 18;

type V = [number, number, number];
const between = (a: V, b: V) => {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return (Math.acos(Math.max(-1, Math.min(1, dot / (Math.hypot(...a) * Math.hypot(...b) || 1)))) * 180) / Math.PI;
};

/**
 * Degrees the elbow is bent: 0 straight, 90 a right angle. The model's depth
 * plays the bend down, and the flat picture misjudges elbows that point at the
 * camera, so take the middle. It isn't exact, but it's steady for any one player.
 */
export function bendOf(arm: ArmFrame, aspect: number): number {
  const { deep, flat } = anglesOf(arm, aspect);
  return 180 - (deep + flat) / 2;
}

/** The angle inside the elbow, by the model's depth and by the picture alone. */
function anglesOf({ world, image }: ArmFrame, aspect: number) {
  const [s, e, w] = world;
  const deep = between([s.x - e.x, s.y - e.y, s.z - e.z], [w.x - e.x, w.y - e.y, w.z - e.z]);
  const [a, b, c] = image;
  const flat = between([(a.x - b.x) * aspect, a.y - b.y, 0], [(c.x - b.x) * aspect, c.y - b.y, 0]);
  return { deep, flat };
}

/** An arm as the avatar sees it, from behind: x right, y up, -z ahead. */
export interface Limb {
  /** Unit vector from the wrist to the elbow. */
  down: Point;
  /** Unit vector square to that, towards the inside of the elbow. */
  inner: Point;
  /** Degrees the elbow is really bent, 0 straight. */
  bend: number;
}

const unit = ([x, y, z]: V): V => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const point = ([x, y, z]: V): Point => ({ x, y, z });

/**
 * The arm to draw. `bendOf` squashes the range, and by an amount that depends on
 * where the upper arm points. These weights undo that. They were fitted to video of
 * a model figure shooting with known elbow angles, and land within about 8 degrees
 * on average; very tight elbows still read a little open.
 */
export function limbOf(arm: ArmFrame, aspect: number, was: Limb | null): Limb {
  const [s, e, w] = arm.world;
  const upper = unit([e.x - s.x, e.y - s.y, e.z - s.z]);
  const { deep, flat } = anglesOf(arm, aspect);
  const inside = 18.2 + 0.21 * deep + 1.1 * flat + 69 * upper[1] + 36.9 * upper[2];
  const bend = Math.max(4, Math.min(145, 180 - inside));
  // The camera faces the player and the avatar has its back to us, so only x and y flip.
  const down = unit([w.x - e.x, w.y - e.y, e.z - w.z]);
  const up: V = [upper[0], upper[1], -upper[2]];
  const lean = up[0] * down[0] + up[1] * down[1] + up[2] * down[2];
  const side = unit([up[0] - lean * down[0], up[1] - lean * down[1], up[2] - lean * down[2]]);
  // A straight arm doesn't say which way its elbow folds. Go by the last time it did.
  const trust = was ? 0.6 * Math.max(0.05, Math.min(1, (bend - 12) / 25)) : 1;
  const ease = (a: Point, b: V, k: number) =>
    point(unit([a.x + (b[0] - a.x) * k, a.y + (b[1] - a.y) * k, a.z + (b[2] - a.z) * k]));
  if (!was) return { down: point(down), inner: point(side), bend };
  return {
    down: ease(was.down, down, 0.6),
    inner: ease(was.inner, side, trust),
    bend: was.bend + (bend - was.bend) * 0.6,
  };
}

/** Whether its shoulder and elbow are in the picture, or at most this far out of it. */
const within = ({ image }: ArmFrame, spare: number) =>
  image.slice(0, 2).every(({ x, y }) => x > -spare && x < 1 + spare && y < 1 + spare);

export class ArmReader {
  /** The arm itself, for the avatar. */
  limb: Limb | null = null;
  /** As `bendOf`, lightly smoothed. */
  bend = 0;
  /** Last time the elbow was in view, ms. */
  seen = -Infinity;
  /** Where the wrist is, 0..1 as the player sees it: y up, not mirrored. */
  wrist = { x: 0.5, y: 0.5 };
  wristSeen = -Infinity;
  /** The wrist is above the shoulder. */
  raised = false;
  /** Since when, ms. */
  private raisedAt = Infinity;
  private samples: { t: number; bend: number; real: number }[] = [];

  /** `hand` is where the hand tracker has this wrist, if it does, as in `wrist`. False if it isn't this arm. */
  read(t: number, arm: ArmFrame, aspect: number, hand: { x: number; y: number } | null): boolean {
    const [shoulder, , wrist] = arm.image;
    if (arm.wrist >= VISIBLE) {
      this.wrist = { x: 1 - wrist.x, y: 1 - wrist.y };
      this.wristSeen = t;
      const raised = wrist.y < shoulder.y;
      if (raised && !this.raised) this.raisedAt = t;
      this.raised = raised;
    }
    if (arm.sure < VISIBLE || arm.wrist < 0.3) return false;
    // Two models, one wrist. If they don't agree, this arm is a guess.
    if (hand && Math.hypot((hand.x - 1 + wrist.x) * aspect, hand.y - 1 + wrist.y) > ASTRAY) return false;
    if (!within(arm, 0.05)) return true;
    const bend = bendOf(arm, aspect);
    this.limb = limbOf(arm, aspect, t - this.seen > GAP ? null : this.limb);
    this.bend = t - this.seen > GAP ? bend : this.bend + (bend - this.bend) * 0.6;
    this.seen = t;
    this.samples = this.samples.filter((s) => t - s.t <= LOADED);
    this.samples.push({ t, bend: this.bend, real: this.limb.bend });
    return true;
  }

  /** A new ball: the bend that went into the last one is spent. */
  rest() {
    this.samples = this.samples.slice(-1);
  }

  visible(t: number): boolean {
    return t - this.seen < GAP;
  }

  /** The deepest bend in the run-up. The very deepest frames may be noise, so not those. */
  load(t: number): number | null {
    if (!this.visible(t)) return null;
    const bends = this.samples.filter((s) => t - s.t <= LOADED).map((s) => s.bend);
    return bends.sort((a, b) => b - a)[Math.min(2, bends.length - 1)] ?? null;
  }

  /** Already up, it then straightened: pushing the ball at the hoop, the way small kids shoot. */
  pushed(t: number): boolean {
    if (!this.raised || !this.visible(t)) return false;
    // Not on the way up: many people straighten it a little then. And lifting changes `bend` by itself.
    const up = this.samples.filter((s) => s.t >= this.raisedAt + PUSH.after).map((s) => s.real);
    return up.length > 3 && Math.max(...up) - up[up.length - 1] >= PUSH.by;
  }

  /** It's staying open, as it does after a shot. One that's only pumping folds straight back. */
  held(t: number): boolean {
    const recent = this.samples.filter((s) => t - s.t <= HELD.over).map((s) => s.bend);
    return recent.length > 1 && Math.max(...recent) - Math.min(...recent) <= HELD.within;
  }

  /** The elbow has opened up from its bend: the arm is driving the ball. */
  driving(t: number): boolean {
    const load = this.load(t);
    return load !== null && load - this.bend >= DRIVE;
  }
}

/** How far a typical camera's lens is from its picture, in picture widths. A phone held upright sees less to the sides. */
export const lens = (aspect: number) => (aspect > 1 ? 0.75 : 0.85);

/** From shoulder to elbow, in shoulder widths. */
const UPPER = 0.85;
/** An upper arm pointing straight up isn't pointing anywhere else. Below the first of these it's ignored. */
const LEVEL = { none: 0.35, full: 0.65 };
/** Elbows held at the hoop still point outwards, degrees. */
const FLARE = { desk: 24, phone: 14 };
/** Time constants, ms: for where the elbows point, and for how far out they are. */
const STEER = 130;
const SETTLE = 1500;

/**
 * Which way an elbow points as seen from above, in degrees to the player's right of the camera.
 * The model's own depth is too vague for this. But an upper arm has a known length and starts at
 * a known distance, so there's only one place along the camera's line of sight an elbow can be.
 * `level` is 1 when the upper arm is level and 0 when it's upright.
 */
export function headingOf(pair: ArmPair, side: 0 | 1, aspect: number): { heading: number; level: number } | null {
  const far = lens(aspect);
  const [shoulder, elbow] = pair[side].image;
  const [a, b] = [pair[0].image[0], pair[1].image[0]];
  const width = Math.hypot(a.x - b.x, (a.y - b.y) / aspect);
  if (width < 0.05) return null;
  const sight = ({ x, y }: Point): V => [(0.5 - x) / far, (0.5 - y) / aspect / far, 1];
  const from = sight(shoulder).map((n) => (n * far) / width) as V;
  const to = sight(elbow);
  const dot = (p: V, q: V) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const along = dot(to, from);
  const size = dot(to, to);
  // Two places fit. Elbows round a ball are in front of the shoulders, so take the nearer one.
  const spare = Math.max(0, along * along - size * (dot(from, from) - UPPER * UPPER));
  const depth = (along - Math.sqrt(spare)) / size;
  const [x, , z] = unit([depth * to[0] - from[0], depth * to[1] - from[1], depth * to[2] - from[2]]);
  return { heading: (Math.atan2(x, -z) * 180) / Math.PI, level: Math.hypot(x, z) };
}

/** How far to the right of the middle of the picture the player is, in degrees. */
function bearingOf([left, right]: ArmPair, aspect: number): number {
  const middle = (left.image[0].x + right.image[0].x) / 2;
  return (Math.atan2(0.5 - middle, lens(aspect)) * 180) / Math.PI;
}

/** How much more the shooting arm says about a shot than the guide arm. */
const LEAD = 2.5;

export class Arms {
  /** Player's left and right. */
  readonly each = [new ArmReader(), new ArmReader()] as const;
  /** Which of them shoots, or null when we don't know. */
  shooting: 0 | 1 | null = null;
  /** The other arm is holding the phone, so it has nothing to say. */
  solo = false;
  /** Where each elbow points, as `headingOf`, smoothed. */
  private readonly headings = [
    { at: 0, t: -Infinity },
    { at: 0, t: -Infinity },
  ];
  private flare = FLARE.desk;

  read(t: number, pair: ArmPair | null, aspect: number, hands: ({ x: number; y: number } | null)[]) {
    if (!pair) return;
    this.each.forEach((arm, i) => {
      // An elbow just out of the picture is too vague for a bend, but still tells left from right.
      const known = arm.read(t, pair[i], aspect, hands[i]) && within(pair[i], 0.2);
      const now = known ? headingOf(pair, i as 0 | 1, aspect) : null;
      // Players face the hoop on the screen, wherever they sit. And no hand holds a phone quite
      // square. So go by where the camera is, not by where it's facing.
      if (now) now.heading += bearingOf(pair, aspect);
      const trust = now ? Math.min(1, (now.level - LEVEL.none) / (LEVEL.full - LEVEL.none)) : 0;
      if (!now || trust <= 0) return;
      const was = this.headings[i];
      const since = t - was.t;
      const ease = since > 2 * GAP ? 1 : (1 - Math.exp(-since / STEER)) * trust;
      this.headings[i] = { at: was.at + (now.heading - was.at) * ease, t };
    });
    const [left, right] = this.headings;
    if (left.t !== t || right.t !== t) return;
    // How this player holds their elbows, for when only one of them can be seen.
    const out = Math.max(0, Math.min(60, (right.at - left.at) / 2));
    this.flare += (out - this.flare) * (1 - Math.exp(-60 / SETTLE));
  }

  /**
   * Degrees the elbows point to the player's right. Each one points outwards too, by about as
   * much as the other, so together they cancel out. Null when neither can be seen.
   */
  turn(t: number): number | null {
    const flare = this.solo ? FLARE.phone : this.flare;
    const seen = this.headings
      .map((heading, i) => ({ ...heading, i }))
      .filter((h) => t - h.t < GAP && (!this.solo || h.i === this.shooting))
      .map((h) => h.at + (h.i ? -flare : flare));
    return seen.length ? seen.reduce((a, b) => a + b) / seen.length : null;
  }

  private average(of: (arm: ArmReader) => number | null): number | null {
    let sum = 0;
    let total = 0;
    this.each.forEach((arm, i) => {
      if (this.solo && i !== this.shooting) return;
      const n = of(arm);
      if (n === null) return;
      const weight = i === this.shooting ? LEAD : 1;
      sum += n * weight;
      total += weight;
    });
    return total ? sum / total : null;
  }

  /**
   * Both elbows bend round a ball, and two are steadier than one, but the shooting
   * arm is the one that throws it. Null when neither can be seen.
   */
  load(t: number): number | null {
    return this.average((arm) => arm.load(t));
  }

  /** The same, right now rather than at its deepest. */
  bend(t: number): number | null {
    return this.average((arm) => (arm.visible(t) ? arm.bend : null));
  }

  driving(t: number): boolean {
    return this.each.some((arm, i) => (!this.solo || i === this.shooting) && arm.driving(t));
  }
}
