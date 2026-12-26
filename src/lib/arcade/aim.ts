/**
 * Aims like a coach would tell you to. The elbows set the direction, the middle finger of the
 * shooting hand leans it a little further, and it finishes pointing there. No DOM and no scene,
 * so it can be tested with recorded hands.
 */
import { lens } from './arms';
import type { Point } from './gesture';

/** Degrees arms and fingers wander while their owner thinks they're still. */
const STEADY = 3;
/** Metres along the ring's line for each degree past that. */
const REACH = 0.02;
/** Metres either side of the ring: just inside the cage. */
const WIDEST = 0.48;
/** A shooting hand held straight leans in a little, degrees. In practice we learn how much, give or take `TRUST`. */
const LEAN_IN = 7;
const TRUST = 12;
/** The same for elbows, which are harder to measure. */
const ELBOWS = 18;
/** Without any practice, straight is where they point for this long while holding the first ball, ms. */
const FIRST = 1500;
/** Turn an arm and its finger seems to lean the other way, by this much of the turn. */
const SKEW = 0.2;
/** An elbow that leaves the picture is probably still where it was heading, but not for long, ms. */
const FADE = 4000;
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
  // leaning back towards it. Undo that.
  const nearer = Math.min(FINGER, Math.max(-FINGER, (knuckle.z - tip.z) / palm));
  const zoom = 1 + (nearer * palm) / lens(aspect);
  const across = ((0.5 - tip.x) / zoom - (0.5 - knuckle.x)) / palm;
  const side = (Math.asin(Math.min(1, Math.max(-1, across / FINGER))) * 180) / Math.PI;
  return { side, up: (knuckle.y - tip.y) / size, nearer };
}

const within = (n: number, middle: number, most: number) => Math.max(middle - most, Math.min(middle + most, n));

/** Where on the ring's line an aim that's off by this many degrees sends the ball, metres right of the middle. */
const spot = (degrees: number) =>
  Math.sign(degrees) * Math.min(WIDEST, Math.max(0, Math.abs(degrees) - STEADY) * REACH);

export class Aim {
  private angle = 0;
  /** The same, slower. */
  private usual = 0;
  private straight = 0;
  private seen = -Infinity;
  private recent: { t: number; angle: number; finger: Finger }[] = [];
  /** Where the elbows point, what's straight for this player, and how it got there. */
  private arms = 0;
  private armsUsual = 0;
  private armsStraight = 0;
  /** Working out `armsStraight` from the first ball: null once we know. */
  private first: { sum: number; ms: number } | null = null;
  private armsSeen = -Infinity;
  private turns: { t: number; at: number }[] = [];
  private right = true;
  /** `turn` as the last flick began, and where the finger has pointed since. */
  private lead = 0;
  private finishes: number[] = [];
  private skew = 0;

  /** What practice taught us about each hand's finger, left first. */
  private readonly taught: (number | null)[] = [null, null];
  private readonly finish: typeof DESK;

  constructor(private readonly phone: boolean) {
    this.finish = phone ? PHONE : DESK;
    this.reset();
  }

  /** For a new player. */
  reset(right = this.right) {
    this.taught.fill(null);
    this.change(right);
    this.restArms();
  }

  private restArms() {
    this.arms = this.armsUsual = this.armsStraight = 0;
    this.armsSeen = -Infinity;
    this.turns = [];
    this.first = { sum: 0, ms: 0 };
  }

  /** The other hand shoots now. It leans the other way, and may have been taught before. */
  private change(right: boolean) {
    this.right = right;
    this.angle = this.usual = this.straight = this.taught[+right] ?? (right ? -LEAN_IN : LEAN_IN);
    this.seen = -Infinity;
    this.recent = [];
  }

  /** Where the elbows point, in degrees to the right, or null when they're out of sight. `holding`: with a ball. */
  elbows(t: number, turn: number | null, holding: boolean) {
    const since = Math.min(200, t - this.armsSeen);
    const { first } = this;
    if (first && holding && turn !== null) {
      first.sum += turn * since;
      first.ms += since;
      this.armsStraight = within(first.sum / first.ms, 0, ELBOWS);
      if (first.ms >= FIRST) this.first = null;
    }
    if (turn === null) this.arms += (this.armsStraight - this.arms) * (1 - Math.exp(-since / FADE));
    else {
      this.arms = turn;
      this.armsUsual += (turn - this.armsUsual) * (1 - Math.exp(-since / LEARN));
    }
    this.armsSeen = t;
    this.turns = this.turns.filter((s) => t - s.t < 2 * FLICK.longest);
    this.turns.push({ t, at: this.arms });
  }

  /** Before a shot. */
  look(t: number, finger: Finger, right: boolean) {
    const now = finger.side;
    if (right !== this.right) {
      this.change(right);
      // Two elbows point where they did whichever hand shoots. On a phone it's another elbow.
      if (this.phone) this.restArms();
    }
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
    this.straight = this.taught[+this.right] = within(this.usual, usual, TRUST);
    this.armsStraight = within(this.armsUsual, 0, ELBOWS);
    this.first = null;
  }

  /** Degrees the finger leans to the right of the arm it's on. */
  get lean(): number {
    return this.angle - this.straight + (this.arms - this.armsStraight) * SKEW;
  }

  /** Degrees the whole shot points to the right of straight. */
  get turn(): number {
    return this.lean + this.arms - this.armsStraight;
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
    const finger = ((before[before.length - 1] ?? this.recent[0])?.angle ?? this.angle) - this.straight;
    const arms = ([...this.turns].reverse().find((s) => s.t <= began)?.at ?? this.arms) - this.armsStraight;
    this.skew = arms * SKEW;
    this.lead = finger + this.skew + arms;
    this.finishes = [];
  }

  /** After it, while the ball leaves: the folded finger. */
  follow({ side }: Finger) {
    this.finishes.push(side + this.skew - (this.right ? this.finish.out : -this.finish.out));
  }

  /** Where the shot goes: where it was aimed, pulled aside if the finger finished well off straight. */
  get landing(): number {
    const { finishes } = this;
    const end = finishes.length ? [...finishes].sort((a, b) => a - b)[finishes.length >> 1] : 0;
    return spot(this.lead + Math.sign(end) * Math.max(0, Math.abs(end) - this.finish.loose) * PULL);
  }
}
