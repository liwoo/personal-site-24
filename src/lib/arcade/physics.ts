/**
 * Small rigid-sphere solver for the cabinet. No library: the only moving bodies
 * are balls, and an analytic sphere-torus test makes the rim behave far better
 * than a triangle mesh would. Pure maths, so it runs in Node for the tests.
 */
import { ARC_LIFT, BOARD, CAGE, FENCE, FULL_BALL, HALF_WIDTH, RAMP, RIM, TRAY, type BallSpec } from './layout';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Surface = 'rim' | 'board' | 'ramp' | 'cage' | 'fence' | 'ball' | 'tray';

export interface Ball {
  id: number;
  p: Vec3;
  v: Vec3;
  /** Angular velocity, rad/s. */
  w: Vec3;
  /** Orientation quaternion. */
  q: { x: number; y: number; z: number; w: number };
  held: boolean;
  /** While held: where the hands are trying to carry it. */
  grip: Vec3 | null;
  /** On its way into the hands, tossed up rather than lifted. Clears when it gets there. */
  fed: boolean;
  /** The arms are straightening behind it, which is stronger than just carrying. */
  driven: boolean;
  /** Set from release until the shot is resolved. */
  shot: Shot | null;
}

export interface Shot {
  touchedRim: boolean;
  touchedBoard: boolean;
  /** Passed down through the ring's upper plane, inside the ring. */
  entered: boolean;
  entryAngle: number;
  apex: number;
  /** Where it crossed rim height on the way down, for the miss label. */
  crossing: { x: number; z: number } | null;
  age: number;
}

export interface WorldEvents {
  onHit?: (surface: Surface, speed: number, ball: Ball) => void;
  onScore?: (ball: Ball, shot: Shot) => void;
  onMiss?: (ball: Ball, shot: Shot) => void;
}

/** Finite box: centre, half extents and rotation about x. */
interface Slab {
  c: Vec3;
  h: Vec3;
  sin: number;
  cos: number;
  surface: Surface;
  bounce: number;
  friction: number;
}

export const GRAVITY = 9.81;
const STEP = 1 / 480;
const MAX_FRAME = 1 / 15;
/** Air drag per metre: 0.5 * rho * Cd * A / m. */
const dragOf = ({ radius, mass }: BallSpec) => (0.5 * 1.2 * 0.47 * Math.PI * radius * radius) / mass;
const MAGNUS = 0.0015;
/**
 * Arms carrying the ball: a damped spring of limited strength, with gravity
 * still pulling. It takes about 6 N just to hold 600 g up, so a held ball hangs
 * a little below the hands, trails a quick lift and swings past when they stop.
 */
const ARMS = { force: 11, stiffness: 100, damping: 7.6 };
/** And for arms straightening into a shot, which take the ball up with them. */
const DRIVE = { force: 32, stiffness: 320, damping: 16 };
/** The same spring for a ball being fed to the hands: there in about a quarter of a second. */
const FEED = { force: 60, stiffness: 420, damping: 19 };
/** Metres from the grip that count as arrived. A held ball hangs about 10 cm below it. */
const CAUGHT = 0.06;
/** Thin shell: I = 2/3 m r^2, so the tangential impulse share is 1 / (1 + 3/2). */
const ROLL_SHARE = 1 / 2.5;

const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function slab(c: Vec3, h: Vec3, angle: number, surface: Surface, bounce: number, friction: number): Slab {
  return { c, h, sin: Math.sin(angle), cos: Math.cos(angle), surface, bounce, friction };
}

/** A slab whose top face runs from (z0, y0) to (z1, y1), full cabinet width. */
function deck(z0: number, y0: number, z1: number, y1: number, surface: Surface, bounce: number, friction: number) {
  const len = Math.hypot(z1 - z0, y1 - y0);
  // Rotation about x taking local -z to the deck's direction.
  const angle = Math.atan2(y1 - y0, z0 - z1);
  const t = 0.05;
  const c = v3(0, (y0 + y1) / 2 - Math.cos(angle) * t, (z0 + z1) / 2 - Math.sin(angle) * t);
  return slab(c, v3(HALF_WIDTH, t, len / 2), angle, surface, bounce, friction);
}

function buildSlabs(): Slab[] {
  const wall = 0.05;
  const midZ = (0.1 + CAGE.backZ) / 2;
  const halfZ = (0.1 - CAGE.backZ) / 2;
  const roofY = CAGE.top;
  return [
    deck(TRAY.front, TRAY.floorFront, TRAY.back, TRAY.floorBack, 'tray', 0.45, 0.5),
    deck(RAMP.frontZ, RAMP.frontY, RAMP.backZ, RAMP.backY, 'ramp', 0.52, 0.45),
    // Front lip that keeps balls in the tray.
    slab(v3(0, TRAY.railY / 2, TRAY.front + 0.03), v3(HALF_WIDTH, TRAY.railY / 2, 0.03), 0, 'tray', 0.35, 0.3),
    // Side cages, back panel and roof.
    slab(v3(-HALF_WIDTH - wall, 3, midZ), v3(wall, 3, halfZ), 0, 'cage', 0.45, 0.3),
    slab(v3(HALF_WIDTH + wall, 3, midZ), v3(wall, 3, halfZ), 0, 'cage', 0.45, 0.3),
    slab(v3(0, 1.5, CAGE.backZ - wall), v3(HALF_WIDTH, 1.5, wall), 0, 'cage', 0.4, 0.3),
    // Much taller than the mesh roof, so a wild shot can't come to rest on top.
    slab(v3(0, roofY + 1.5, (CAGE.frontTopZ + CAGE.backZ) / 2), v3(HALF_WIDTH, 1.5, 0.55), 0, 'cage', 0.4, 0.3),
    slab(
      v3(0, (FENCE.bottom + FENCE.top) / 2, FENCE.z),
      v3(HALF_WIDTH, (FENCE.top - FENCE.bottom) / 2, 0.012),
      0,
      'fence',
      0.35,
      0.3
    ),
    slab(
      v3(0, (BOARD.bottom + BOARD.top) / 2, BOARD.z - BOARD.thickness / 2),
      v3(BOARD.halfWidth, (BOARD.top - BOARD.bottom) / 2, BOARD.thickness / 2),
      0,
      'board',
      0.62,
      0.35
    ),
    // Bracket between the ring and the board.
    slab(
      v3(0, RIM.y - 0.008, (BOARD.z + RIM.z - RIM.radius) / 2),
      v3(0.05, 0.008, (RIM.z - RIM.radius - BOARD.z) / 2),
      0,
      'rim',
      0.45,
      0.35
    ),
  ];
}

export class World {
  readonly balls: Ball[] = [];
  private readonly slabs = buildSlabs();
  private carry = 0;

  private spec!: BallSpec;
  private radius!: number;
  private drag!: number;

  constructor(
    private readonly events: WorldEvents = {},
    spec = FULL_BALL
  ) {
    this.use(spec);
  }

  /** Swaps every ball for one like this. */
  use(spec: BallSpec) {
    this.spec = spec;
    this.radius = spec.radius;
    this.drag = dragOf(spec);
  }

  addBall(p: Vec3): Ball {
    const ball: Ball = {
      id: this.balls.length,
      p: { ...p },
      v: v3(),
      w: v3(),
      q: { x: 0, y: 0, z: 0, w: 1 },
      held: false,
      fed: false,
      driven: false,
      grip: null,
      shot: null,
    };
    this.balls.push(ball);
    return ball;
  }

  release(ball: Ball, velocity: Vec3, spin: Vec3) {
    ball.held = ball.fed = ball.driven = false;
    ball.grip = null;
    ball.v = { ...velocity };
    ball.w = { ...spin };
    ball.shot = {
      touchedRim: false,
      touchedBoard: false,
      entered: false,
      entryAngle: 0,
      apex: ball.p.y,
      crossing: null,
      age: 0,
    };
  }

  /** Advances in fixed steps; returns the interpolation-free step count. */
  update(dt: number) {
    this.carry += Math.min(dt, MAX_FRAME);
    let steps = 0;
    while (this.carry >= STEP) {
      this.step(STEP);
      this.carry -= STEP;
      steps++;
    }
    return steps;
  }

  step(dt: number) {
    for (const b of this.balls) {
      if (b.held) {
        this.carryBall(b, dt);
        continue;
      }
      const prevY = b.p.y;
      this.integrate(b, dt);
      for (const s of this.slabs) this.hitSlab(b, s);
      this.hitRim(b);
      if (b.shot) this.track(b, b.shot, prevY, dt);
      // Nothing should escape the cage, but a lost ball would end the game.
      if (b.p.y < 0.3 || b.p.z > 0.6 || b.p.z < CAGE.backZ - 0.2 || !Number.isFinite(b.p.y)) this.recover(b);
    }
    for (let i = 0; i < this.balls.length; i++) {
      for (let j = i + 1; j < this.balls.length; j++) this.hitPair(this.balls[i], this.balls[j]);
    }
  }

  private carryBall(b: Ball, dt: number) {
    const { p, v, w, grip } = b;
    if (!grip) return;
    const { force, stiffness, damping } = b.fed ? FEED : b.driven ? DRIVE : ARMS;
    const pull = v3(
      (grip.x - p.x) * stiffness - v.x * damping * 2,
      (grip.y - p.y) * stiffness - v.y * damping * 2,
      (grip.z - p.z) * stiffness - v.z * damping * 2
    );
    const most = force / this.spec.mass;
    const k = Math.min(1, most / (Math.hypot(pull.x, pull.y, pull.z) || 1));
    v.x += pull.x * k * dt;
    v.y += (pull.y * k - GRAVITY) * dt;
    v.z += pull.z * k * dt;
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    w.x = w.y = w.z = 0;
    if (b.fed && Math.hypot(grip.x - p.x, grip.y - p.y, grip.z - p.z) < CAUGHT) b.fed = false;
    // It still has to come up over the rail.
    for (const s of this.slabs) this.hitSlab(b, s);
  }

  private recover(b: Ball) {
    if (b.shot) this.events.onMiss?.(b, b.shot);
    b.shot = null;
    b.p = v3((b.id / 5 - 0.5) * 0.6, 1, -0.5);
    b.v = v3();
    b.w = v3();
  }

  private integrate(b: Ball, dt: number) {
    const speed = Math.hypot(b.v.x, b.v.y, b.v.z);
    const drag = this.drag * speed;
    const { v, w, p, q } = b;
    v.x += (-drag * v.x + MAGNUS * (w.y * v.z - w.z * v.y)) * dt;
    v.y += (-GRAVITY - drag * v.y + MAGNUS * (w.z * v.x - w.x * v.z)) * dt;
    v.z += (-drag * v.z + MAGNUS * (w.x * v.y - w.y * v.x)) * dt;
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    const damp = 1 - 0.25 * dt;
    w.x *= damp;
    w.y *= damp;
    w.z *= damp;
    // q += 0.5 * w * q * dt
    const h = 0.5 * dt;
    const { x, y, z, w: s } = q;
    q.x += h * (w.x * s + w.y * z - w.z * y);
    q.y += h * (w.y * s + w.z * x - w.x * z);
    q.z += h * (w.z * s + w.x * y - w.y * x);
    q.w += h * (-w.x * x - w.y * y - w.z * z);
    const n = 1 / Math.hypot(q.x, q.y, q.z, q.w);
    q.x *= n;
    q.y *= n;
    q.z *= n;
    q.w *= n;
  }

  /** Resolves a contact with normal n (towards the ball) and penetration depth. */
  private contact(
    b: Ball,
    nx: number,
    ny: number,
    nz: number,
    depth: number,
    bounce: number,
    friction: number,
    on: Surface
  ) {
    const { p, v, w } = b;
    p.x += nx * depth;
    p.y += ny * depth;
    p.z += nz * depth;
    const vn = v.x * nx + v.y * ny + v.z * nz;
    if (vn >= 0) return;
    // Slow contacts don't bounce, or balls at rest would buzz.
    const e = vn < -0.35 ? bounce : 0;
    const jn = -(1 + e) * vn;
    v.x += jn * nx;
    v.y += jn * ny;
    v.z += jn * nz;
    // Surface velocity at the contact point: v + w x (-r n)
    const r = this.radius;
    let tx = v.x - r * (w.y * nz - w.z * ny);
    let ty = v.y - r * (w.z * nx - w.x * nz);
    let tz = v.z - r * (w.x * ny - w.y * nx);
    const tn = tx * nx + ty * ny + tz * nz;
    tx -= tn * nx;
    ty -= tn * ny;
    tz -= tn * nz;
    const slip = Math.hypot(tx, ty, tz);
    if (slip > 1e-6) {
      const jt = Math.min(friction * jn, slip * ROLL_SHARE) / slip;
      const ix = -jt * tx;
      const iy = -jt * ty;
      const iz = -jt * tz;
      v.x += ix;
      v.y += iy;
      v.z += iz;
      // dw = (-r n) x J / I, with I / m = 2/3 r^2
      const k = -1.5 / r;
      w.x += k * (ny * iz - nz * iy);
      w.y += k * (nz * ix - nx * iz);
      w.z += k * (nx * iy - ny * ix);
    }
    if (-vn > 0.35) this.events.onHit?.(on, -vn, b);
  }

  private hitSlab(b: Ball, s: Slab) {
    const dx = b.p.x - s.c.x;
    const dy = b.p.y - s.c.y;
    const dz = b.p.z - s.c.z;
    // World to slab space: rotate by -angle about x.
    const ly = dy * s.cos + dz * s.sin;
    const lz = -dy * s.sin + dz * s.cos;
    const cx = clamp(dx, -s.h.x, s.h.x);
    const cy = clamp(ly, -s.h.y, s.h.y);
    const cz = clamp(lz, -s.h.z, s.h.z);
    let nx = dx - cx;
    let ny = ly - cy;
    let nz = lz - cz;
    const d2 = nx * nx + ny * ny + nz * nz;
    if (d2 >= this.radius * this.radius) return;
    let depth: number;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      nx /= d;
      ny /= d;
      nz /= d;
      depth = this.radius - d;
    } else {
      // Centre is inside: push out of the nearest face.
      const ox = s.h.x - Math.abs(dx);
      const oy = s.h.y - Math.abs(ly);
      const oz = s.h.z - Math.abs(lz);
      nx = ny = nz = 0;
      if (oy <= ox && oy <= oz) ny = Math.sign(ly) || 1;
      else if (ox <= oz) nx = Math.sign(dx) || 1;
      else nz = Math.sign(lz) || 1;
      depth = Math.min(ox, oy, oz) + this.radius;
    }
    if (b.shot && s.surface === 'board') b.shot.touchedBoard = true;
    if (b.shot && s.surface === 'rim') b.shot.touchedRim = true;
    this.contact(b, nx, ny * s.cos - nz * s.sin, ny * s.sin + nz * s.cos, depth, s.bounce, s.friction, s.surface);
  }

  private hitRim(b: Ball) {
    const dx = b.p.x - RIM.x;
    const dy = b.p.y - RIM.y;
    const dz = b.p.z - RIM.z;
    const reach = this.radius + RIM.tube;
    if (Math.abs(dy) > reach) return;
    const flat = Math.hypot(dx, dz);
    if (flat < 1e-6 || flat > RIM.radius + reach) return;
    // Nearest point on the ring's centre line.
    const nx = dx - (dx / flat) * RIM.radius;
    const nz = dz - (dz / flat) * RIM.radius;
    const d = Math.hypot(nx, dy, nz);
    if (d >= reach || d < 1e-6) return;
    if (b.shot) b.shot.touchedRim = true;
    this.contact(b, nx / d, dy / d, nz / d, reach - d, 0.5, 0.4, 'rim');
  }

  private hitPair(a: Ball, b: Ball) {
    const nx = b.p.x - a.p.x;
    const ny = b.p.y - a.p.y;
    const nz = b.p.z - a.p.z;
    const d2 = nx * nx + ny * ny + nz * nz;
    const min = this.radius * 2;
    if (d2 >= min * min || d2 < 1e-12) return;
    if (a.held && b.held) return;
    const d = Math.sqrt(d2);
    const ux = nx / d;
    const uy = ny / d;
    const uz = nz / d;
    const wa = a.held ? 0 : b.held ? 1 : 0.5;
    const wb = 1 - wa;
    const push = min - d;
    a.p.x -= ux * push * wa;
    a.p.y -= uy * push * wa;
    a.p.z -= uz * push * wa;
    b.p.x += ux * push * wb;
    b.p.y += uy * push * wb;
    b.p.z += uz * push * wb;
    const vn = (b.v.x - a.v.x) * ux + (b.v.y - a.v.y) * uy + (b.v.z - a.v.z) * uz;
    if (vn >= 0) return;
    const j = -(1 + (vn < -0.35 ? 0.55 : 0)) * vn;
    a.v.x -= j * ux * wa;
    a.v.y -= j * uy * wa;
    a.v.z -= j * uz * wa;
    b.v.x += j * ux * wb;
    b.v.y += j * uy * wb;
    b.v.z += j * uz * wb;
    if (-vn > 0.5) this.events.onHit?.('ball', -vn, a);
  }

  private track(b: Ball, shot: Shot, prevY: number, dt: number) {
    shot.age += dt;
    shot.apex = Math.max(shot.apex, b.p.y);
    const falling = b.v.y < 0;
    const flat = Math.hypot(b.p.x - RIM.x, b.p.z - RIM.z);
    if (falling && prevY >= RIM.y && b.p.y < RIM.y) {
      if (!shot.crossing) shot.crossing = { x: b.p.x - RIM.x, z: b.p.z - RIM.z };
      if (flat < RIM.radius) {
        shot.entered = true;
        shot.entryAngle = (Math.atan2(-b.v.y, Math.hypot(b.v.x, b.v.z)) * 180) / Math.PI;
      }
    }
    if (shot.entered) {
      // The net grips the ball: bleed sideways speed while it's inside.
      if (b.p.y > RIM.y - 0.24 && flat < RIM.radius) {
        const grip = 1 - 7 * dt;
        b.v.x *= grip;
        b.v.z *= grip;
        if (b.v.y < -1.6) b.v.y *= 1 - 5 * dt;
      }
      // It can still pop back out, so only count it one ball below the ring.
      if (b.p.y > RIM.y + this.radius) shot.entered = false;
      else if (b.p.y < RIM.y - this.radius * 1.1) {
        b.shot = null;
        this.events.onScore?.(b, shot);
        return;
      }
    }
    const settled = b.p.y < BOARD.bottom && falling && shot.age > 0.25;
    if ((settled && !shot.entered) || shot.age > 6) {
      b.shot = null;
      this.events.onMiss?.(b, shot);
    }
  }
}

/**
 * Launch velocity that drops a ball from `from` into the ring, peaking `lift`
 * metres above the rim, or `x` on the same line if that's not where it's aimed. Ideal
 * arc first, then a few shooting-method passes to absorb drag and spin.
 */
export function solveShot(from: Vec3, lift = ARC_LIFT, spin: Vec3 = v3(), spec = FULL_BALL, x = RIM.x): Vec3 {
  const apex = Math.max(RIM.y, from.y) + lift;
  const vy = Math.sqrt(2 * GRAVITY * (apex - from.y));
  const t = vy / GRAVITY + Math.sqrt((2 * (apex - RIM.y)) / GRAVITY);
  const out = v3((x - from.x) / t, vy, (RIM.z - from.z) / t);
  for (let pass = 0; pass < 6; pass++) {
    const land = fly(from, out, spin, spec);
    if (!land) break;
    out.x += (x - land.x) / t;
    out.z += (RIM.z - land.z) / t;
  }
  return out;
}

/** Where a free-flying ball crosses rim height on the way down. */
export function fly(from: Vec3, velocity: Vec3, spin: Vec3 = v3(), spec = FULL_BALL): Vec3 | null {
  const k = dragOf(spec);
  const p = { ...from };
  const v = { ...velocity };
  const dt = 1 / 240;
  for (let i = 0; i < 720; i++) {
    const drag = k * Math.hypot(v.x, v.y, v.z);
    const ax = -drag * v.x + MAGNUS * (spin.y * v.z - spin.z * v.y);
    const ay = -GRAVITY - drag * v.y + MAGNUS * (spin.z * v.x - spin.x * v.z);
    const az = -drag * v.z + MAGNUS * (spin.x * v.y - spin.y * v.x);
    v.x += ax * dt;
    v.y += ay * dt;
    v.z += az * dt;
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    if (v.y < 0 && p.y <= RIM.y) return p;
  }
  return null;
}
