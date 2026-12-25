/**
 * Aims with the middle finger of the shooting hand, like a coach would tell you to: it leans
 * where the ball should go, and finishes pointing there. No DOM and no scene, so it can be
 * tested with recorded hands.
 */
import type { Point } from './gesture';

/** Degrees a finger wanders while its owner thinks it's still. */
const STEADY = 2;
/** Metres along the ring's line for each degree past that. */
const REACH = 0.02;
/** Metres either side of the ring: just inside the cage. */
const WIDEST = 0.48;
/** A shooting hand held straight leans in a little, degrees. In practice we learn how much, give or take `TRUST`. */
const LEAN_IN = 7;
const TRUST = 12;
/** Time constants, ms: for the marker, and for learning what straight is. */
const SMOOTH = 90;
const LEARN = 600;
/**
 * A flick turns the hand every which way, so look at what came before it: this long before the
 * finger moved fastest, and at least this long before the flick was recognised, ms.
 */
const FLICK = { lead: 110, least: 180, longest: 700 };
/**
 * A straight finish leans out a little instead, degrees. Finishing further off than `loose`
 * pulls the ball that way. Held in one hand, a phone sees the end of a flick much less clearly.
 */
const DESK = { out: 8, loose: 8 };
const PHONE = { out: 4, loose: 14 };
const PULL = 0.6;
/** From the knuckle to the tip of a middle finger, in palm lengths. */
const FINGER = 0.9;

export interface Finger {
  /** Degrees it points to the player's right. */
  side: number;
  /** How far its tip is above its knuckle, and nearer the camera, in palm lengths. */
  up: number;
  nearer: number;
}

/**
 * Where the middle finger points, whether it's standing up, leaning back under the ball or
 * folded over at the hoop. `size` is a palm's length in frame heights.
 */
export function pointing(image: Point[], aspect: number, size: number): Finger {
  const [knuckle, tip] = [image[9], image[12]];
  const palm = size / aspect;
  // A finger pointing at a lens seems to splay away from the middle of the picture, and one
  // leaning back towards it. Undo that. The number is a typical lens, in picture widths.
  const nearer = Math.min(FINGER, Math.max(-FINGER, (knuckle.z - tip.z) / palm));
  const zoom = 1 + (nearer * palm) / (aspect > 1 ? 0.75 : 0.85);
  const across = ((0.5 - tip.x) / zoom - (0.5 - knuckle.x)) / palm;
  const side = (Math.asin(Math.min(1, Math.max(-1, across / FINGER))) * 180) / Math.PI;
  return { side, up: (knuckle.y - tip.y) / size, nearer };
}

/** Where on the ring's line a finger that's off by this many degrees sends the ball, metres right of the middle. */
const spot = (degrees: number) =>
  Math.sign(degrees) * Math.min(WIDEST, Math.max(0, Math.abs(degrees) - STEADY) * REACH);

export class Aim {
  private angle = 0;
  /** The same, slower. */
  private usual = 0;
  private straight = 0;
  private seen = -Infinity;
  private recent: { t: number; angle: number; finger: Finger }[] = [];
  private right = true;
  /** `turn` as the last flick began, and where the finger has pointed since. */
  private lead = 0;
  private finishes: number[] = [];

  private readonly finish: typeof DESK;

  constructor(phone: boolean) {
    this.finish = phone ? PHONE : DESK;
    this.reset();
  }

  reset(right = this.right) {
    this.right = right;
    this.angle = this.usual = this.straight = right ? -LEAN_IN : LEAN_IN;
    this.seen = -Infinity;
    this.recent = [];
  }

  /** Before a shot. */
  look(t: number, finger: Finger, right: boolean) {
    const now = finger.side;
    // The other hand leans the other way.
    if (right !== this.right) this.reset(right);
    const fresh = t - this.seen > 2000;
    // One look after a gap is no better than any other.
    const since = Math.min(70, t - this.seen);
    this.angle = fresh ? now : this.angle + (now - this.angle) * (1 - Math.exp(-since / SMOOTH));
    this.usual = fresh ? now : this.usual + (now - this.usual) * (1 - Math.exp(-since / LEARN));
    this.seen = t;
    this.recent = this.recent.filter((s) => t - s.t < FLICK.longest);
    this.recent.push({ t, angle: this.angle, finger });
  }

  /** The player has been aiming at the hoop just now. */
  settle() {
    const usual = this.right ? -LEAN_IN : LEAN_IN;
    this.straight = Math.max(usual - TRUST, Math.min(usual + TRUST, this.usual));
  }

  /** Degrees the finger leans to the right of straight. */
  get turn(): number {
    return this.angle - this.straight;
  }

  /** Where that would send the ball, metres to the right of the hoop. */
  get off(): number {
    return spot(this.turn);
  }

  /** A flick was recognised at `t`. It was aimed before it began. */
  release(t: number) {
    let began = t - FLICK.least;
    let fastest = 0;
    this.recent.forEach(({ t: now, finger }, i) => {
      const last = this.recent[i - 1];
      if (!last) return;
      const speed = Math.hypot(finger.up - last.finger.up, finger.nearer - last.finger.nearer) / (now - last.t);
      if (speed <= fastest) return;
      fastest = speed;
      began = Math.min(t - FLICK.least, last.t - FLICK.lead);
    });
    const before = this.recent.filter((s) => s.t <= began);
    this.lead = ((before[before.length - 1] ?? this.recent[0])?.angle ?? this.angle) - this.straight;
    this.finishes = [];
  }

  /** After it, while the ball leaves: the folded finger. */
  follow({ side }: Finger) {
    this.finishes.push(side - (this.right ? this.finish.out : -this.finish.out));
  }

  /** Where the shot goes: where it was aimed, pulled aside if the finger finished well off straight. */
  get landing(): number {
    const { finishes } = this;
    const end = finishes.length ? [...finishes].sort((a, b) => a - b)[finishes.length >> 1] : 0;
    return spot(this.lead + Math.sign(end) * Math.max(0, Math.abs(end) - this.finish.loose) * PULL);
  }
}
