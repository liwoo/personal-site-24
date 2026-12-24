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
  private samples: { t: number; bend: number }[] = [];

  /** `hand` is where the hand tracker has this wrist, if it does, as in `wrist`. */
  read(t: number, arm: ArmFrame, aspect: number, hand: { x: number; y: number } | null) {
    const [shoulder, , wrist] = arm.image;
    if (arm.wrist >= VISIBLE) {
      this.wrist = { x: 1 - wrist.x, y: 1 - wrist.y };
      this.wristSeen = t;
      this.raised = wrist.y < shoulder.y;
    }
    const inside = arm.image.slice(0, 2).every(({ x, y }) => x > -0.05 && x < 1.05 && y < 1.05);
    if (!inside || arm.sure < VISIBLE || arm.wrist < 0.3) return;
    // Two models, one wrist. If they don't agree, this arm is a guess.
    if (hand && Math.hypot((hand.x - 1 + wrist.x) * aspect, hand.y - 1 + wrist.y) > ASTRAY) return;
    const bend = bendOf(arm, aspect);
    this.limb = limbOf(arm, aspect, t - this.seen > GAP ? null : this.limb);
    this.bend = t - this.seen > GAP ? bend : this.bend + (bend - this.bend) * 0.6;
    this.seen = t;
    this.samples = this.samples.filter((s) => t - s.t <= LOADED);
    this.samples.push({ t, bend: this.bend });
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

  /** The elbow has opened up from its bend: the arm is driving the ball. */
  driving(t: number): boolean {
    const load = this.load(t);
    return load !== null && load - this.bend >= DRIVE;
  }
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

  read(t: number, pair: ArmPair | null, aspect: number, hands: ({ x: number; y: number } | null)[]) {
    if (pair) this.each.forEach((arm, i) => arm.read(t, pair[i], aspect, hands[i]));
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
