/** Ties it together: scene, physics, input, scoring and the round clock. */
import * as THREE from 'three/webgpu';
import { Sound } from './audio';
import { buildScene } from './cabinet';
import type { ArmPair } from './arms';
import { Coach } from './coach';
import { Fire } from './fire';
import { bonusFor, FormJudge, type Shooter } from './form';
import {
  aimFrom,
  assignHands,
  BREAK,
  distinct,
  Effort,
  fixFor,
  PairReader,
  palmOf,
  ShotDetector,
  FrameGuard,
  Strength,
  type Drag,
  type HandFrame,
} from './gesture';
import { Aim, pointing } from './aim';
import { Marker } from './marker';
import { span } from './arm';
import { HandModel, loadHands } from './hand';
import { isPhone } from './device';
import {
  ARC_LIFT,
  BALL_COUNT,
  BODY,
  CAMERA,
  FENCE,
  FULL_BALL,
  HOLD,
  JUNIOR,
  MINI_BALL,
  PHONE,
  PHONE_WIDE,
  RIM,
  TRAY,
} from './layout';
import { Net } from './net';
import { solveShot, World, type Ball, type Shot } from './physics';
import { Pipeline } from './pipeline';
import { CameraFailure, HandTracker } from './tracker';
import {
  CHARGE_SWEET,
  FIRE_STREAK,
  ROUND_SECONDS,
  type CreateGame,
  type Game,
  type Fix,
  type GameState,
  type InputMode,
  type ShootingHand,
} from './types';

const BEST_KEY = 'arcadeBest';
const JUNIOR_BEST_KEY = 'arcadeBestJunior';
/** Drag speed in stage heights per second. Hand gestures are tuned in `gesture.ts`. */
const DRAG_FLICK = { min: 0.9, rise: 0.1, usual: 2.1 };
/** Backspin at a normal flick, rad/s. A harder flick spins it more. */
const BACKSPIN = 14;
/** The ball has to be lifted this high, clear of the rail, before it can be shot. */
const SHOOT_FROM = 0.98;
/** Arms at full stretch: the ball is overhead and the player looks under it. */
const HIGHEST = 2;
/** How far above level the arms point, degrees, with the hands at the bottom and the top of the picture. */
const AIM_LOW = -30;
const AIM_HIGH = 40;
/** A held ball hangs this far below the hands' grip: see ARMS in physics.ts. */
const SAG = 0.098;
/** Give up on a hand that's been gone this long, ms. */
const HAND_TIMEOUT = 1500;
/** Seconds after a shot before a mouse or keyboard player gets the next ball. Hands say when they're ready. */
const REFILL = 0.45;
/** Seconds without a catch or a shot before a hint appears. */
const TIP_AFTER = 3;
/** The arms stay up this long after a shot, for the follow-through, seconds. Then they go to rest. */
const FOLLOW_THROUGH = 0.6;
/** Where they rest: as `placeWrist` takes it, low and with the elbows bent. */
const REST = { y: 0.26, bend: 95 };
/** How long the finger can still pull a ball that has just left it, ms. */
const LAST_TOUCH = 200;
/** Metres off the middle of the ring that a full-size and a mini ball still drop in from. */
const ON_TARGET = { full: 0.12, mini: 0.16 };
/** In junior mode only this much of being off counts, for power and for aim, and the ring is as wide as it gets. */
const FORGIVE = { power: 0.2, aim: 0.4, full: 0.14, mini: 0.17 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

function readBest(junior: boolean): number {
  try {
    return Math.max(0, Math.floor(Number(localStorage.getItem(junior ? JUNIOR_BEST_KEY : BEST_KEY))) || 0);
  } catch {
    return 0;
  }
}

/**
 * Why a miss missed. `power` is the launch speed against a perfect one, `aside` how far off the
 * hoop it was aimed, 0 if it was on it, null if there was no aiming.
 */
function missLabel(shot: Shot, power: number, aside: number | null): string {
  // Off the left of the ring a ball can bounce out to the right, so go by the aim. Unless power was further out.
  if (aside && Math.abs(aside) > Math.abs(power - 1) * 3) return aside < 0 ? 'left' : 'right';
  const c = aside === null ? shot.crossing : null;
  if (c && Math.abs(c.x) > Math.abs(c.z) && Math.abs(c.x) > 0.1) return c.x < 0 ? 'left' : 'right';
  // Not where it came down: an overhit shot rebounds and lands in front of the ring.
  if (power > 1.02) return 'long';
  if (power < 0.98) return 'short';
  return 'miss';
}

export const createGame: CreateGame = async (options) => {
  const { canvas, preview, reducedMotion, onState } = options;
  const progress = (v: number) => options.onProgress?.(v);
  progress(0.05);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050508);
  scene.fog = new THREE.Fog(0x07060b, 5, 15);
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 16 / 9, 0.05, 30);
  const pipeline = await Pipeline.create(canvas, scene, camera, reducedMotion);
  const { renderer } = pipeline;
  progress(0.15);

  const coarse = matchMedia('(pointer: coarse)').matches;
  /** A phone is held in one hand, which leaves the other for a ball that fits it. */
  const phone = isPhone();
  const standard = phone ? MINI_BALL : FULL_BALL;
  let spec = standard;
  const cabinet = await buildScene(scene, spec.radius, coarse ? 1024 : 1536, (v) => progress(0.15 + v * 0.55));
  const net = new Net(cabinet.netMaterial, spec.radius);
  /** The player's machine and their hands. The room and the machines either side never change size. */
  const stage = new THREE.Group();
  stage.add(cabinet.group, net.mesh);
  scene.add(stage);
  scene.traverse((o) => {
    if (o.name !== 'sister') return;
    // Their nets just hang there: same cords, never updated.
    const still = new THREE.InstancedMesh(net.mesh.geometry, cabinet.netMaterial, net.mesh.count);
    still.instanceMatrix.copy(net.mesh.instanceMatrix);
    still.frustumCulled = false;
    o.add(still);
  });
  const kit = await loadHands(cabinet, spec.radius, phone, !coarse);
  progress(0.82);
  const models = [0, 1].map(() => new HandModel(kit));
  stage.add(...models.map((model) => model.group));
  let onTarget = phone ? ON_TARGET.mini : ON_TARGET.full;
  const marker = new Marker(phone ? 1 : 1.35, onTarget);
  stage.add(marker.group);

  /* ── Light ─────────────────────────────────────────────────────────────── */

  // House light over the player's shoulder: the one that casts shadows.
  const key = new THREE.SpotLight(0xffe6c8, 84, 10, 0.66, 0.8, 1.9);
  key.position.set(0.75, 3.9, 1.5);
  key.target.position.set(0, 1.15, -1.2);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(coarse ? 1024 : 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 7;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.012;
  key.shadow.radius = 4;
  // The roof bar's blue wash and a warm bounce off the red deck.
  const wash = new THREE.PointLight(0x5aa4ff, 0.6, 3, 1.6);
  wash.position.set(0, 2.57, -1.88);
  const fire = new Fire(coarse ? 150 : 280);
  // Your own hands are close to your face and under the ball, so they get a little light of their own.
  const fill = new THREE.PointLight(0xffe4cc, 0, 1.5, 2);
  // On a phone the arm is further in, longer in the picture and mostly black sleeve.
  if (phone) fill.position.set(0, 1.85, 1);
  else fill.position.set(-0.3, 2.05, 1.1);
  stage.add(fill, fire.group);
  scene.add(key, key.target, wash, new THREE.HemisphereLight(0x8c97b4, 0x3a1a14, 0.22));

  // Reflections come from the room itself, captured from in front of the machine.
  cabinet.leds.draw({ best: 888, score: 888, time: 88, message: 'HOT HAND' }, 0);
  cabinet.chase(0, 'idle');
  // Softboxes stand in for the rest of the arcade while the capture is taken.
  const studio = new THREE.Group();
  const softbox = (color: number, power: number, w: number, h: number, at: [number, number, number]) => {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(power),
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    panel.position.set(...at);
    panel.lookAt(0, 1.45, 0.75);
    studio.add(panel);
  };
  softbox(0xfff0dc, 9, 2.4, 0.9, [0, 4, 2.4]);
  softbox(0xffd9b0, 5, 0.7, 2.6, [-3.6, 2.2, 2.6]);
  softbox(0x9cc4ff, 5, 0.7, 2.6, [3.6, 2.2, 2.6]);
  softbox(0xffe8d0, 2.5, 3, 1.2, [0, 1.8, 6]);
  scene.add(studio);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.02, 0.05, 30, { size: 256, position: new THREE.Vector3(0, 1.45, 0.75) });
  scene.environment = env.texture;
  scene.environmentIntensity = 0.62;
  scene.remove(studio);
  studio.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    (o.material as THREE.Material).dispose();
  });
  pmrem.dispose();
  progress(0.85);

  /* ── State ─────────────────────────────────────────────────────────────── */

  const sound = new Sound();
  const state: GameState = {
    phase: 'attract',
    oneHanded: phone,
    junior: false,
    mode: null,
    score: 0,
    best: readBest(false),
    isNewBest: false,
    time: ROUND_SECONDS,
    countdown: 0,
    streak: 0,
    multiplier: 1,
    onFire: false,
    made: 0,
    attempts: 0,
    hand: 'none',
    hands: 0,
    shootingHand: null,
    tip: null,
    tutorial: null,
    outOfFrame: null,
    charge: 0,
    lastShot: null,
    cameraError: null,
    cameraOn: false,
  };
  let sent = '';
  const publish = () => {
    const next = JSON.stringify(state);
    if (next === sent) return;
    sent = next;
    onState({ ...state });
  };

  let disposed = false;
  let tracker: HandTracker | null = null;
  /** Bumped on every start/quit so a slow camera prompt can't start an old round. */
  let session = 0;
  let countdownLeft = 0;
  let clock = 0;
  let message = 'HOT HAND';
  let messageUntil = 0;
  let shotId = 0;
  let celebrate = 0;
  /** Of the latest shot, m/s. */
  let launchSpeed = 0;
  let launchPower = 1;
  let shotAt = -Infinity;
  let elapsed = 0;

  const world = new World(
    {
      onHit: (surface, speed, ball) => {
        if (state.phase !== 'attract' && (surface !== 'tray' || ball.p.y > 0.7)) sound.hit(surface, speed);
      },
      onScore: (ball, shot) => {
        if (state.phase === 'tutorial') {
          coach.landed(performance.now(), 'swish', true);
          say('NICE SHOT!', 1.6);
          celebrate = 1;
          sound.score({ streak: 1, clean: true, bonus: 0, level: null });
        }
        if (state.phase !== 'playing') return;
        const clean = !shot.touchedRim && !shot.touchedBoard;
        const label = clean ? 'swish' : shot.touchedBoard ? 'bank' : 'bucket';
        const form = releases.get(ball)?.judge.form ?? null;
        const bonus = bonusFor(form);
        const before = state.multiplier;
        if (state.onFire) fire.burst(RIM);
        state.made++;
        state.streak++;
        state.multiplier = state.streak >= 6 ? 3 : state.streak >= FIRE_STREAK ? 2 : 1;
        const points = (clean ? 3 : 2) * state.multiplier + bonus;
        state.score += points;
        state.lastShot = {
          id: ++shotId,
          points,
          bonus,
          form,
          fix: null,
          label,
          entryAngle: Math.round(shot.entryAngle),
          speed: launchSpeed,
        };
        if (state.score > state.best) {
          state.best = state.score;
          state.isNewBest = true;
        }
        const hotter = state.multiplier > before;
        if (hotter) say(state.onFire ? 'TRIPLE POINTS' : 'ON FIRE!', 1.8);
        else if (bonus === 2) say('PERFECT FORM', 1.4);
        else say(clean ? 'SWISH!' : label === 'bank' ? 'BANK SHOT' : 'BUCKET', 1.4);
        state.onFire = state.streak >= FIRE_STREAK;
        celebrate = 1;
        sound.score({ streak: state.streak, clean, bonus, level: hotter ? state.multiplier : null });
        if (hotter) sound.burn(true);
        publish();
      },
      onMiss: (ball, shot) => {
        const how = releases.get(ball);
        const aside = how ? (Math.abs(how.to) > onTarget ? how.to : 0) : null;
        const label = missLabel(shot, launchPower, aside);
        const fix: Fix | null = how && (label === 'short' || label === 'long') ? fixFor(how.effort) : null;
        if (state.phase === 'tutorial') {
          coach.landed(performance.now(), label, false, fix);
          sound.miss(0);
        }
        if (state.phase !== 'playing') return;
        sound.miss(state.streak);
        state.streak = 0;
        state.multiplier = 1;
        coolDown();
        const form = releases.get(ball)?.judge.form ?? null;
        state.lastShot = { id: ++shotId, points: 0, bonus: 0, form, fix, label, speed: launchSpeed };
        publish();
      },
    },
    spec
  );
  const coolDown = () => {
    state.onFire = false;
    sound.burn(false);
  };
  const say = (text: string, seconds: number) => {
    message = text;
    messageUntil = elapsed + seconds;
  };

  const meshes = Array.from({ length: BALL_COUNT }, (_, i) => {
    world.addBall({ x: ((i % 3) - 1) * 0.27, y: 0.86 + Math.floor(i / 3) * 0.26, z: -0.34 });
    const mesh = cabinet.makeBall();
    mesh.rotation.set(i * 2.1, i * 1.3, i * 0.7);
    const { x, y, z, w } = mesh.quaternion;
    world.balls[i].q = { x, y, z, w };
    stage.add(mesh);
    return mesh;
  });
  for (let i = 0; i < 700; i++) world.step(1 / 480);

  /* ── Holding and shooting ──────────────────────────────────────────────── */

  /** A way of carrying a ball: both hands together, or the pointer/keyboard. */
  interface Holder {
    ball: Ball | null;
    /** Where the player is trying to carry it. The ball follows as its weight allows. */
    grip: THREE.Vector3;
    /** A shot taken before the ball was clear of the rail: it goes when it is. */
    pending: { flick: number; slope: number; until: number; how: Release | null } | null;
  }
  const holder = (): Holder => ({
    ball: null,
    grip: new THREE.Vector3(HOLD.x, HOLD.y, HOLD.z),
    pending: null,
  });
  const solo = holder();
  const pair = holder();
  const drag = new Strength(DRAG_FLICK.usual);
  const holders = [solo, pair];
  const reader = new PairReader(phone);
  const guard = new FrameGuard();
  /** How hard this player shoots, elbows and wrist together. */
  const effort = new Effort();
  const aim = new Aim(phone);
  /** Where the marker is, metres to the right of the hoop. A shot goes exactly there. */
  let mark = 0;
  interface Release {
    judge: FormJudge;
    effort: ReturnType<Effort['read']>;
    /** The `mark` it was aimed at. */
    to: number;
  }
  /** How each ball was last released, judged until it lands. Hands only. */
  const releases = new WeakMap<Ball, Release>();
  let judge: { of: FormJudge; hand: 0 | 1 } | null = null;
  let coach = new Coach(phone);
  /** The tutorial runs on the first camera round of a visit. After that, only on request. */
  let taught = false;
  // The imaginary ball, drawn between the hands while they're being measured.
  const ghost = cabinet.makeBall();
  ghost.material = ghost.material.clone();
  Object.assign(ghost.material, { transparent: true, opacity: 0, depthWrite: false });
  ghost.castShadow = ghost.receiveShadow = false;
  ghost.visible = false;
  stage.add(ghost);
  // Slot 0 is the player's left hand, slot 1 the right.
  const gloves = models.map((model, i) => ({
    model,
    target: new THREE.Vector3(i ? 0.2 : -0.2, 1.2, 0),
    active: false,
  }));

  /** The ball to hand over next: the handiest in the tray, or else one still rolling down to it. */
  const nextBall = (x: number): Ball | null => {
    const cost = ({ p }: Ball) => Math.abs(p.x - x) + (TRAY.front - p.z) * (p.z > TRAY.back - 0.12 ? 0.15 : 3);
    const free = world.balls.filter((b) => !b.shot && !b.held && b.p.z > FENCE.z + 0.2 && b.p.y < 1.1);
    return free.sort((a, b) => cost(a) - cost(b))[0] ?? null;
  };
  /** Tosses a ball up into the hands. Nobody has to reach for one: this game is about the release. */
  const feed = (who: Holder) => {
    const ball = nextBall(who.grip.x);
    if (!ball) return;
    who.ball = ball;
    ball.held = ball.fed = true;
    ball.grip = { x: who.grip.x, y: who.grip.y, z: who.grip.z };
  };
  /** The ball is in their hands, not still on its way. */
  const has = (who: Holder) => !!who.ball && !who.ball.fed;
  const waiting = new Set<Holder>();
  /** From a shot until the next ball is in the hands. */
  let between = false;
  /**
   * The arms on screen are at rest, whatever the player's are doing: coming down from a shot
   * isn't playing. The ball lands in them there, and then they follow the player again.
   */
  const resting = () => between && elapsed - shotAt > FOLLOW_THROUGH;
  /** Where the ball sits in resting hands. */
  const lap = new THREE.Vector3();
  /** The moment a fed ball arrives. */
  const caught = (who: Holder) => {
    progressAt = elapsed;
    sound.grab();
    if (who === pair) {
      between = false;
      reader.took(performance.now());
      state.hand = 'holding';
    }
    publish();
  };
  const drop = (who: Holder) => {
    if (!who.ball) return;
    const { p, v } = who.ball;
    // Out in front of the machine it would land on the player's feet: lob it back.
    if (p.z > TRAY.front - 0.1) v.z = (-0.34 - p.z) / Math.sqrt((2 * Math.max(0.1, p.y - 0.85)) / 9.81);
    who.ball.held = who.ball.fed = false;
    who.ball.grip = null;
    who.ball = null;
    who.pending = null;
  };
  /** `flick` and `slope` as in `aimFrom`. Hands have a `mark` to aim with instead of a slope. */
  const shoot = (who: Holder, flick: number, slope: number, how: Release | null = null) => {
    if (!has(who) || who.pending) return;
    who.pending = { flick, slope, until: elapsed + 0.7, how };
    release(who);
  };
  const release = (who: Holder) => {
    const { ball, pending } = who;
    if (!ball || !pending) return;
    if (ball.p.y < SHOOT_FROM) {
      // The arms are already up; the ball is still catching up with them.
      who.grip.y = Math.max(who.grip.y, 1.35);
      if (elapsed > pending.until) drop(who);
      return;
    }
    // Straightening arms outrun the ball for a moment. Let it leave from where the hands are.
    if (who.grip.y - ball.p.y > 0.16 && pending.until - elapsed > 0.55) return;
    const { flick, slope, how } = pending;
    if (how) {
      how.judge.height = raised;
      releases.set(ball, how);
    } else releases.delete(ball);
    who.ball = who.pending = null;
    between = who === pair;
    const push = aimFrom(flick, slope);
    // From further back the same slip of the wrist costs more, so forgive it as much more.
    const near = clamp((HOLD.z - RIM.z) / (ball.p.z - RIM.z), 0.5, 1);
    const power = 1 + (push.power - 1) * near;
    const side = push.side * near;
    const spin = { x: BACKSPIN * power, y: 0, z: 0 };
    const ideal = solveShot(ball.p, ARC_LIFT, { x: BACKSPIN, y: 0, z: 0 }, spec, RIM.x + (how?.to ?? 0));
    const launch = { x: ideal.x * power + side, y: ideal.y * power, z: ideal.z * power };
    launchPower = power;
    launchSpeed = Math.round(Math.hypot(launch.x, launch.y, launch.z) * 10) / 10;
    world.release(ball, launch, spin);
    if (state.phase === 'tutorial') coach.shot(performance.now());
    else state.attempts++;
    shotAt = elapsed;
    progressAt = elapsed;
    sound.shoot(state.onFire);
    publish();
  };

  /* ── Input: hands ──────────────────────────────────────────────────────── */

  /** How high the player is holding their hands, as metres off the floor. */
  let raised = 1.2;
  /** How bent their elbows are on average, degrees, or a likely figure if we can't see them. */
  let crook = 80;
  /** Until we know better: most people are right-handed. */
  let lastShooter: 0 | 1 = 1;
  /** This hand goes under the ball and wears the sleeve, the other one steadies the side. */
  const shooting = () => reader.shooting ?? lastShooter;
  const handOf = (hand: 0 | 1): ShootingHand => (hand ? 'right' : 'left');
  // A phone's screen is narrow, and the hand beside it is always off to one side. Keep it in the picture.
  const view = () => {
    const at = phone
      ? camera.aspect < 1
        ? PHONE
        : PHONE_WIDE
      : { fov: BODY.fov, lookY: BODY.lookY, eye: CAMERA.z, closer: 0, aside: 0.42 };
    return state.junior ? { ...at, eye: at.eye - JUNIOR.closer, closer: at.closer + JUNIOR.closer } : at;
  };
  const wide = (x: number) => {
    const { aside } = view();
    return clamp((x - 0.5) * (phone ? aside * 3.6 : 1.15), -aside, aside);
  };
  const lean = () => clamp(wide(reader.centre.x), -0.32, 0.32) * 0.7;
  /**
   * Where a wrist goes in first person. How bent the arm is says how far it is from
   * the shoulder, and the height of the hand says which way up it points.
   */
  const placeWrist = (out: THREE.Vector3, x: number, y: number, bend: number, shoulder: number) => {
    const length = span(Math.min(bend, 112));
    const up = THREE.MathUtils.degToRad(mix(AIM_LOW, AIM_HIGH, clamp((y - 0.14) / 0.54, 0, 1)));
    const flat = length * Math.cos(up);
    const across = clamp(x - shoulder, -flat * 0.8, flat * 0.8);
    return out.set(
      shoulder + across,
      BODY.y + length * Math.sin(up),
      BODY.z - view().closer - Math.sqrt(flat * flat - across * across)
    );
  };

  /** Puts the ball on the hands, a little above and beyond the wrists. `y` is their height in the picture. */
  const placeBall = (out: THREE.Vector3, x: number, y: number, bend: number, shift: number) => {
    const s = shooting() ? 1 : -1;
    placeWrist(out, x + (phone ? 0.03 : 0.13) * s, y, bend, shift + BODY.x * s);
    out.x = x;
    out.y += phone ? 0.12 : 0.15;
    out.z -= 0.08;
  };

  /**
   * How much of the aim counts. Practice shots that keep missing get some help, but never so
   * much that the marker stops following the arms.
   */
  const steer = () => (state.phase === 'tutorial' ? mix(0.25, 1, coach.assist) : 1) * (state.junior ? FORGIVE.aim : 1);

  /** The shot that has just left, while the finger is still finishing it. */
  let leaving: { ball: Ball; how: Release; t: number; steer: number } | null = null;
  /** The finger ends up somewhere else than it was aimed: the ball and the marker go with it. */
  const pull = () => {
    if (!leaving) return;
    const { ball, how } = leaving;
    const to = aim.landing * leaving.steer;
    const { p, v } = ball;
    if (ball.shot) {
      const left = (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * 9.81 * (p.y - RIM.y)))) / 9.81;
      if (left < 0.25) return;
      v.x += (to - how.to) / left;
    }
    how.to = mark = to;
    how.judge.straight = Math.abs(to) <= onTarget;
    marker.move(to);
  };

  /** When the player last caught or shot a ball, for the hints. */
  let progressAt = 0;

  const onHands = (frames: HandFrame[], t: number) => {
    const aspect = tracker?.aspect ?? 4 / 3;
    const practice = state.phase === 'tutorial';
    const live = state.phase === 'playing' || practice;
    const found = distinct(frames, aspect);
    const order = assignHands(
      gloves.map(({ active }, i) => (active ? reader.hands[i].palm : null)),
      found.map((h) => palmOf(h.image, aspect))
    );
    const slots = gloves.map((_, i) => found[order.indexOf(i)] as HandFrame | undefined);
    if (phone) {
      const mine = found[0] ? reader.place(found[0], aspect) : shooting();
      slots[mine] = found[0];
      slots[1 - mine] = undefined;
      // It was the other hand all along, or they've changed over.
      if (gloves[1 - mine].active) {
        reader.hands[1 - mine].rest();
        gloves[1 - mine].active = false;
      }
    }
    // A flick in the countdown isn't a shot, so it mustn't start the wait for the next one.
    const { drop: gone, shot, shooter } = reader.read(t, slots, aspect, live && has(pair));

    const mine = slots[shooting()];
    const { clear, palm } = reader.hands[shooting()];
    const finger = mine ? pointing(mine.image, aspect, palm.size) : null;
    if (finger && clear && !shot && !leaving) aim.look(t, finger, !!shooting());

    const [left, right] = reader.hands;
    // Nobody has two left hands, whatever the tracker says.
    const twins = gloves[0].active && gloves[1].active && left.side === right.side;
    const height = (y: number) => mix(0.95, HIGHEST, clamp((y - 0.14) / 0.6, 0, 1));
    const bends = reader.arms.each.map((arm) => (arm.visible(t) && arm.limb ? arm.limb.bend : null));
    const known = bends.filter((n) => n !== null);
    const likely = mix(105, 25, clamp((reader.centre.y - 0.2) / 0.55, 0, 1));
    crook += ((known.length ? known.reduce((a, b) => a + b) / known.length : likely) - crook) * 0.4;
    gloves.forEach((glove, i) => {
      const { anchor, side, here } = reader.hands[i];
      const settle = () =>
        placeWrist(glove.target, wide(anchor.x), anchor.y, bends[i] ?? crook, (i ? 1 : -1) * BODY.x + lean());
      const frame = slots[i];
      if (frame) {
        settle();
        const free = !has(pair) && !resting();
        if (!glove.active && free) glove.model.wrist.copy(glove.target);
        glove.active = true;
        if (free) glove.model.setPose(frame.world, twins || phone ? (i ? 'right' : 'left') : side);
      } else if (here === t) {
        // Only its wrist can be seen. If we don't know the hand yet, the other one is a good guess.
        settle();
        const other = slots[1 - i];
        if (!glove.active && other && !resting()) {
          const mirrored = other.world.map(({ x, y, z }) => ({ x: -x, y, z }));
          glove.model.setPose(mirrored, i ? 'right' : 'left');
          glove.model.wrist.copy(glove.target);
          glove.active = true;
        }
      } else if (glove.active && t - here > HAND_TIMEOUT) {
        reader.hands[i].rest();
        glove.active = false;
      }
    });

    raised = height(reader.centre.y);
    placeBall(pair.grip, clamp(wide(reader.centre.x), -0.32, 0.32), reader.centre.y, crook, lean());
    pair.grip.y += SAG;
    const see = (hand: 0 | 1): Shooter => {
      const { upright, anchor, palm } = reader.hands[hand];
      return slots[hand] ? { upright, wrist: anchor.y, size: palm.size } : null;
    };
    if (judge) judge.of.watch(t, see(judge.hand));
    if (leaving && t - leaving.t > LAST_TOUCH) leaving = null;
    if (leaving && finger) {
      aim.follow(finger);
      pull();
    }
    if (pair.ball) {
      const ease = (practice ? coach.assist : 1) * (state.junior ? FORGIVE.power : 1);
      if (shot) {
        aim.release(t);
        if (finger) aim.follow(finger);
        mark = aim.landing * steer();
        marker.aim(pair.ball.p, mark);
        const straight = Math.abs(mark) <= onTarget;
        judge = { of: new FormJudge(t, straight, reader.guided(t, shooter), see(shooter)), hand: shooter };
        lastShooter = shooter;
        const power = effort.read(shot, reader.arms.load(t));
        const how = { judge: judge.of, effort: power, to: mark };
        leaving = { ball: pair.ball, how, t, steer: steer() };
        shoot(pair, power.power * ease, 0, how);
        state.charge = 0;
      } else if (gone && !pair.pending) drop(pair);
    } else if (reader.ready(t)) {
      // In practice, let them see where the last one went first.
      const learning = coach.step === 'lift' || coach.step === 'release';
      const due = practice ? learning && !world.balls.some((b) => b.shot) : canHold();
      if (due) feed(pair);
    }

    if (practice) {
      const guide = reader.shooting === null ? null : 1 - reader.shooting;
      const near = reader.hands.map((hand) => t - hand.here < 250);
      const palm = Math.max(...reader.hands.map((hand, i) => (near[i] ? hand.palm.size : 0)));
      const { step } = coach;
      const gap = coach.watch(t, {
        heights: reader.hands.map((hand, i) => (near[i] ? hand.wrist.y / palm : null)),
        gap: reader.gap,
        centre: { x: reader.centre.x * aspect, y: reader.centre.y },
        upright: reader.hands.map((hand, i) => (slots[i] && i !== guide ? hand.upright : null)),
        holding: has(pair),
        height: raised,
        bend: reader.arms.bend(t),
        astray: Math.abs(mark) > onTarget,
      });
      if (gap !== null) reader.fit(gap);
      // The ball is up and about to go: this is how their finger looks when it's on the hoop.
      if (step === 'lift' && coach.step === 'release' && !coach.tries) aim.settle();
      if (step === 'hand' && coach.shooting !== null) {
        reader.shooting = coach.shooting;
        sound.tick();
      }
      state.tutorial = coach.view;
    }

    state.hands = gloves.filter((g) => g.active).length as GameState['hands'];
    state.hand = has(pair) ? 'holding' : state.hands ? 'seen' : 'none';
    // Not between shots: following through out of the picture is good form, and then arms may rest.
    const settling = practice && coach.settling(t, slots.filter(Boolean).length);
    const watch = (live || state.phase === 'countdown') && elapsed - shotAt > BREAK / 1000 && !settling;
    if (settling) guard.reset();
    // Not while the practice is still asking.
    const asking = state.phase === 'preparing' || (practice && coach.step === 'hand');
    state.shootingHand = asking ? null : handOf(shooting());
    if (tracker) tracker.shooter = asking ? null : (slots[shooting()] ?? null);
    const wanted = phone ? [reader.hands[shooting()]] : reader.hands;
    state.outOfFrame = watch ? guard.update(t, wanted, has(pair)) : null;
    if (state.phase === 'preparing' && state.cameraOn && state.hands >= (phone ? 1 : 2)) {
      if (taught) beginRound('camera');
      else beginTutorial();
    } else publish();
  };

  /** Elbows arrive a moment after the hands. They set the direction and the power meter. */
  const onArms = (arms: ArmPair | null, t: number) => {
    reader.readArms(t, arms, tracker?.aspect ?? 4 / 3);
    aim.elbows(t, reader.arms.turn(t), has(pair) && !pair.pending);
    models.forEach((model, i) => {
      const arm = reader.arms.each[i];
      model.setArm(arm.visible(t) && !resting() ? arm.limb : null);
    });
    const load = has(pair) && !pair.pending ? reader.arms.load(t) : null;
    const over = load === null ? 0 : effort.loaded(load);
    const level = CHARGE_SWEET + over * (over > 0 ? 1 - CHARGE_SWEET : CHARGE_SWEET * 0.8);
    state.charge = load === null ? 0 : Math.round(clamp(level, 0.04, 1) * 50) / 50;
    publish();
  };

  /* ── Input: pointer ────────────────────────────────────────────────────── */

  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HOLD.z);
  const pointer = new THREE.Vector2();
  const hitPoint = new THREE.Vector3();
  const unscale = new THREE.Matrix4();
  let dragging: number | null = null;
  const detector = new ShotDetector(DRAG_FLICK.min, DRAG_FLICK.rise);
  const flicked = (flick: Drag) => {
    const ease = state.junior ? FORGIVE.power : 1;
    if (state.phase === 'playing') shoot(solo, drag.read(flick.speed) * ease, flick.slope * ease);
  };
  const locate = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
    ray.setFromCamera(pointer, camera);
    ray.ray.applyMatrix4(unscale.copy(stage.matrixWorld).invert());
    ray.ray.intersectPlane(plane, hitPoint);
    return { t: e.timeStamp, x: (e.clientX - box.left) / box.height, y: 1 - (e.clientY - box.top) / box.height };
  };
  /** Loading up during the countdown is fine too. */
  const canHold = () => state.phase === 'countdown' || (state.phase === 'playing' && clock > 0);
  const follow = () => solo.grip.set(clamp(hitPoint.x, -0.36, 0.36), clamp(hitPoint.y, 0.95, 1.6), HOLD.z);

  const onDown = (e: PointerEvent) => {
    if (state.mode !== 'pointer' || state.phase !== 'playing' || !has(solo) || !e.isPrimary) return;
    if (keys.charging || dragging !== null || solo.pending) return;
    const at = locate(e);
    if (at.y > 0.6) return;
    e.preventDefault();
    dragging = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    detector.reset();
    detector.update(at.t, at.x, at.y);
    follow();
  };
  const onMove = (e: PointerEvent) => {
    if (state.phase !== 'playing' || e.pointerId !== dragging) return;
    // Coalesced events give the true speed even when the frame rate dips.
    const events = e.getCoalescedEvents?.() ?? [];
    for (const each of events.length ? events : [e]) {
      const at = locate(each);
      const flick = detector.update(at.t, at.x, at.y);
      if (flick) {
        dragging = null;
        return flicked(flick);
      }
    }
    follow();
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== dragging) return;
    dragging = null;
    const flick = detector.end(e.timeStamp);
    if (flick) flicked(flick);
  };

  /* ── Input: keyboard ───────────────────────────────────────────────────── */

  const keys = { left: false, right: false, charging: false, phase: 0, x: 0 };
  const onKey = (e: KeyboardEvent) => {
    if (state.phase !== 'playing') return;
    const down = e.type === 'keydown';
    const target = e.target as HTMLElement | null;
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      keys[e.code === 'ArrowLeft' ? 'left' : 'right'] = down;
      e.preventDefault();
    } else if (e.code === 'Space' && !target?.closest?.('button, a, input, textarea, summary')) {
      e.preventDefault();
      if (down && !e.repeat && has(solo) && !solo.pending && dragging === null) {
        keys.charging = true;
        keys.phase = 0;
      } else if (!down && keys.charging) {
        keys.charging = false;
        const error = state.charge - CHARGE_SWEET;
        state.charge = 0;
        // Off-centre aim drifts, like a real shot from the side would if rushed.
        const ease = state.junior ? FORGIVE.power : 1;
        shoot(solo, error * 1.6 * ease, keys.x * 0.6 * ease);
      }
    }
  };

  /* ── Round flow ────────────────────────────────────────────────────────── */

  const restHands = () => {
    for (const glove of gloves) {
      glove.model.hide();
      glove.active = false;
    }
    between = false;
    reader.rest();
  };
  const stopTracker = () => {
    tracker?.stop();
    tracker = null;
    restHands();
    guard.reset();
    state.outOfFrame = null;
    state.hand = 'none';
    state.hands = 0;
    state.cameraOn = false;
  };
  const letGo = () => {
    holders.forEach(drop);
    between = false;
    judge = null;
    leaving = null;
    coolDown();
    detector.reset();
    dragging = null;
    state.tip = null;
    keys.charging = keys.left = keys.right = false;
    state.charge = 0;
  };
  const beginTutorial = () => {
    letGo();
    tracker?.pause(false);
    coach = new Coach(phone);
    reader.forget();
    lastShooter = 1;
    reader.fit();
    effort.reset();
    aim.reset();
    Object.assign(state, {
      phase: 'tutorial',
      mode: 'camera',
      score: 0,
      time: ROUND_SECONDS,
      streak: 0,
      multiplier: 1,
      onFire: false,
      made: 0,
      attempts: 0,
      lastShot: null,
      cameraError: null,
      tutorial: coach.view,
      shootingHand: null,
    });
    say('WARM UP', 2);
    publish();
  };
  const beginRound = (mode: InputMode) => {
    letGo();
    tracker?.pause(false);
    // What the tutorial learnt about the player's strength carries over.
    drag.reset();
    if (mode === 'camera') taught = true;
    Object.assign(state, {
      phase: 'countdown',
      mode,
      score: 0,
      isNewBest: false,
      time: ROUND_SECONDS,
      countdown: 3,
      streak: 0,
      multiplier: 1,
      onFire: false,
      made: 0,
      attempts: 0,
      lastShot: null,
      cameraError: null,
      tutorial: null,
      shootingHand: mode === 'camera' ? handOf(shooting()) : null,
    });
    keys.x = 0;
    countdownLeft = 3;
    clock = ROUND_SECONDS;
    sound.tick();
    say('GET READY', 3);
    publish();
  };
  const endRound = () => {
    letGo();
    state.phase = 'over';
    // The camera stays open for the next round, but nobody needs to look for hands.
    tracker?.pause(true);
    restHands();
    state.time = 0;
    sound.buzzer(state.isNewBest);
    say(state.isNewBest ? 'NEW RECORD' : 'GAME OVER', 6);
    try {
      localStorage.setItem(state.junior ? JUNIOR_BEST_KEY : BEST_KEY, String(state.best));
    } catch {
      // Private mode: the record just won't survive the visit.
    }
    publish();
  };

  const start: Game['start'] = async (mode, { tutorial = false } = {}) => {
    if (disposed || state.phase === 'preparing') return;
    sound.unlock();
    const mine = ++session;
    if (mode === 'pointer') {
      stopTracker();
      return beginRound(mode);
    }
    if (tutorial) taught = false;
    if (tracker) return taught ? beginRound(mode) : beginTutorial();
    Object.assign(state, { phase: 'preparing', mode, cameraError: null });
    publish();
    const lost = () => {
      if (disposed || session !== mine) return;
      quit();
      state.cameraError = 'failed';
      publish();
    };
    const next = new HandTracker(preview, onHands, onArms, lost, phone ? 1 : 2);
    tracker = next;
    try {
      await next.start();
    } catch (error) {
      if (session !== mine) return;
      tracker = null;
      stopTracker();
      Object.assign(state, {
        phase: 'attract',
        mode: null,
        cameraError: error instanceof CameraFailure ? error.reason : 'failed',
      });
      return publish();
    }
    if (session !== mine || disposed) return next.stop();
    // The first detections compile shaders and can take seconds. Rather than burn
    // the clock on that, start the round when a hand is actually being tracked.
    state.cameraOn = true;
    publish();
  };

  function quit() {
    session++;
    letGo();
    stopTracker();
    Object.assign(state, { phase: 'attract', mode: null, countdown: 0, time: ROUND_SECONDS, tutorial: null });
    say('HOT HAND', 0);
    publish();
  }

  /* ── Frame ─────────────────────────────────────────────────────────────── */

  const play = { eye: new THREE.Vector3(), look: new THREE.Vector3() };
  const show = { eye: new THREE.Vector3(), look: new THREE.Vector3() };
  const look = new THREE.Vector3();
  let shotBlend = 0;
  const at = new THREE.Vector3();
  /** How well each ball is burning, 0..1. */
  const heat = new Map<Ball, number>();
  const trail = world.balls.map((b) => new THREE.Vector3(b.p.x, b.p.y, b.p.z));

  /** 0 standing back with the mouse, 1 looking out over your own arms. */
  let firstPerson = 0;
  const frameCamera = (dt: number) => {
    const { eye, fov, lookY, closer } = view();
    for (const model of models) model.closer = closer;
    const portrait = clamp((1.25 - camera.aspect) / 0.7, 0, 1);
    // Playing: standing at the rail. A little sway keeps the parallax alive.
    const sway = reducedMotion ? 0 : 1;
    play.eye.set(
      CAMERA.x + Math.sin(elapsed * 0.5) * 0.008 * sway,
      CAMERA.y + Math.sin(elapsed * 0.83) * 0.005 * sway,
      mix(
        CAMERA.z - (state.junior ? JUNIOR.closer : 0) + portrait * 0.3,
        eye + (phone ? 0 : portrait * 0.3),
        firstPerson
      )
    );
    const hands = state.mode === 'camera' && state.phase !== 'attract' && state.phase !== 'preparing' ? 1 : 0;
    firstPerson += (hands - firstPerson) * (reducedMotion ? 1 : 1 - Math.exp(-dt * 3));
    fill.intensity = firstPerson * (phone ? 1.1 : 0.75);
    play.look.set(0, mix(CAMERA.lookY, lookY, firstPerson), CAMERA.lookZ);
    // Attract: a slow arc across the front three-quarters.
    const a = reducedMotion ? -0.6 : -0.6 + Math.sin(elapsed * 0.16) * 0.3;
    const r = 4 + portrait * 1.6;
    show.eye.set(Math.sin(a) * r, 1.7 + Math.sin(elapsed * 0.21) * 0.1 * sway, -0.75 + Math.cos(a) * r);
    show.look.set(mix(0.2, 0, portrait), 1.2, -0.95);

    const goal = state.phase === 'attract' || state.phase === 'preparing' ? 0 : 1;
    shotBlend = reducedMotion ? goal : clamp(shotBlend + (goal ? dt : -dt) / 1.7, 0, 1);
    const k = smooth(shotBlend);
    // It's played from inside the stage, and shown from the room.
    camera.position.lerpVectors(show.eye, at.copy(play.eye).multiplyScalar(stage.scale.x), k);
    look.lerpVectors(show.look, at.copy(play.look).multiplyScalar(stage.scale.x), k);
    camera.fov = mix(40, mix(CAMERA.fov, fov, firstPerson) + (phone ? 1 - firstPerson : 1) * portrait * 6, k);
    camera.updateProjectionMatrix();
    camera.lookAt(look);
  };

  const tick = (dt: number) => {
    elapsed += dt;
    const size = state.junior ? JUNIOR.size : 1;
    const grown = size - stage.scale.x;
    if (grown)
      stage.scale.setScalar(
        Math.abs(grown) < 1e-3 || reducedMotion ? size : stage.scale.x + grown * (1 - Math.exp(-dt * 7))
      );
    if (state.phase === 'tutorial' && coach.finished(performance.now())) beginRound('camera');
    if (state.phase === 'countdown') {
      countdownLeft -= dt;
      const left = Math.ceil(countdownLeft);
      if (left !== state.countdown) {
        state.countdown = Math.max(0, left);
        sound.tick(left <= 0);
        if (left <= 0) {
          state.phase = 'playing';
          progressAt = elapsed;
          say('SHOOT!', 1.5);
        }
        publish();
      }
    } else if (state.phase === 'playing') {
      clock -= dt;
      const left = Math.max(0, Math.ceil(clock));
      if (left !== state.time) {
        state.time = left;
        if (left > 0 && left <= 5) sound.tick();
        publish();
      }
      // Buzzer-beater: a ball already in the air still counts.
      if (clock <= 0 && (clock < -2 || !world.balls.some((b) => b.shot))) endRound();
      else if (clock <= 0) holders.forEach(drop);

      const stuck = state.mode === 'camera' && state.hands > 0 && elapsed - progressAt > TIP_AFTER;
      const tip = !stuck ? null : has(pair) ? 'flick' : 'ready';
      if (tip !== state.tip) {
        state.tip = tip;
        publish();
      }
    }

    if (keys.left || keys.right) keys.x = clamp(keys.x + (keys.right ? 1 : -1) * dt * 0.7, -0.4, 0.4);
    if (keys.charging && solo.ball) {
      keys.phase += dt / 0.95;
      const saw = keys.phase % 2;
      state.charge = Math.max(0.01, saw < 1 ? saw : 2 - saw);
      solo.grip.set(keys.x, 1.32 - state.charge * 0.12, HOLD.z);
      publish();
    } else if (dragging === null && !solo.pending) solo.grip.set(keys.x, HOLD.y, HOLD.z);
    if (state.mode === 'pointer' && canHold() && !solo.ball && elapsed - shotAt > REFILL) feed(solo);

    for (const who of holders) release(who);
    if (pair.ball) pair.ball.driven = !!pair.pending || reader.arms.driving(performance.now());
    for (const { ball, grip } of holders) if (ball) ball.grip = { x: grip.x, y: grip.y, z: grip.z };
    const idle = resting();
    if (idle) placeBall(lap, 0, REST.y, REST.bend, lean());
    if (idle && pair.ball) pair.ball.grip = { x: lap.x, y: lap.y + SAG, z: lap.z };

    for (const who of holders) if (who.ball?.fed) waiting.add(who);
    world.update(dt);
    for (const who of waiting) {
      if (who.ball?.fed) continue;
      waiting.delete(who);
      if (who.ball) caught(who);
    }
    // It stops where it was once the ball has gone, to compare with where that lands.
    const live = state.phase === 'countdown' || state.phase === 'playing' || state.phase === 'tutorial';
    const steering = live && has(pair) && !pair.pending;
    if (steering && pair.ball) {
      mark = aim.off * steer();
      marker.aim(pair.ball.p, mark);
    } else if (!live) marker.clear();
    marker.update(dt, steering);
    // Free hands ease between camera frames. Hands on the ball go where it goes,
    // so its weight shows: they dip with it and strain to lift it.
    const holding = has(pair);
    const dip = Math.asin((play.eye.y - play.look.y) / play.eye.distanceTo(play.look));
    const sight = { eye: play.eye, slope: Math.tan(dip + (camera.fov * Math.PI) / 360), lean: lean() };
    for (const [i, { active, model, target }] of gloves.entries()) {
      model.shoots = i === shooting();
      // Arms seen from anywhere but behind them are arms cut off at the shoulder. And on a phone,
      // the other one is holding it.
      if (shotBlend < 0.85 || (phone && !model.shoots)) {
        model.hide();
        continue;
      }
      if (pair.ball && holding) {
        const { x, y, z } = pair.ball.p;
        model.hold(at.set(x, y, z), i ? 'right' : 'left', model.shoots, model.shoots ? aim.lean : 0);
      } else if (resting()) {
        model.hold(lap, i ? 'right' : 'left', model.shoots);
      } else if (!active) {
        model.hide();
        continue;
      }
      const goal = holding || resting() ? model.grip : target;
      const hurry = holding ? mix(14, 90, clamp((elapsed - progressAt) / 0.25, 0, 1)) : resting() ? 7 : 20;
      model.wrist.lerp(goal, 1 - Math.exp(-dt * hurry));
      model.update(dt, sight);
    }
    const imagining = state.phase === 'tutorial' && coach.step === 'hold' && state.hands === 2;
    const faint = imagining ? 0.16 + coach.progress * 0.5 : 0;
    ghost.material.opacity += (faint - ghost.material.opacity) * (1 - Math.exp(-dt * 10));
    ghost.visible = ghost.material.opacity > 0.01;
    ghost.position.lerp(pair.grip, 1 - Math.exp(-dt * 20));
    net.update(dt, world.balls);
    let hottest = 0;
    world.balls.forEach((ball, i) => {
      const mesh = meshes[i];
      mesh.position.set(ball.p.x, ball.p.y, ball.p.z);
      mesh.quaternion.set(ball.q.x, ball.q.y, ball.q.z, ball.q.w);
      // Low in the hands, so it doesn't hide the hoop, and roaring once it flies.
      const goal = !state.onFire ? 0 : ball.shot ? 1 : ball.held && !ball.fed ? 0.45 : 0;
      const was = heat.get(ball) ?? 0;
      const level = was + (goal - was) * (1 - Math.exp(-dt * (goal > was ? 9 : 3)));
      heat.set(ball, level);
      mesh.material.emissiveIntensity = level * (reducedMotion ? 7 : 7 + Math.sin(elapsed * 31 + i));
      const from = trail[i];
      if (level > 0.04 && !reducedMotion) fire.feed(dt, from, ball.p, ball.v, spec.radius, level);
      from.set(ball.p.x, ball.p.y, ball.p.z);
      if (level > hottest) {
        hottest = level;
        fire.light.position.set(ball.p.x, ball.p.y + 0.05, ball.p.z + 0.02);
      }
    });
    const flicker = reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(elapsed * 23) * Math.sin(elapsed * 14.3);
    fire.light.intensity = hottest * 5 * flicker;
    fire.update(dt, camera);

    celebrate = Math.max(0, celebrate - dt * 0.9);
    pipeline.flash.value = reducedMotion ? 0 : celebrate * celebrate * 0.5;
    cabinet.flare(reducedMotion ? 0 : celebrate);
    cabinet.chase(
      reducedMotion ? 0 : elapsed,
      celebrate > 0.25 && !reducedMotion ? 'score' : state.onFire ? 'fire' : state.phase === 'playing' ? 'play' : 'idle'
    );
    if (elapsed > messageUntil) {
      if (state.phase === 'tutorial') message = 'PRACTICE';
      else if (state.phase === 'playing') message = state.onFire ? `ON FIRE X${state.multiplier}` : 'HOT HAND';
      else
        message =
          state.phase === 'over'
            ? `${state.made}/${state.attempts} MADE`
            : `${state.junior ? 'JUNIOR COURT' : 'STEP UP AND SHOOT'} * 45 SECONDS * CAN YOU HEAT UP?`;
    }
    cabinet.leds.draw(
      { best: state.best, score: state.score, time: state.time, message },
      reducedMotion ? 120 : elapsed * 26
    );
    frameCamera(dt);
  };

  /* ── Loop and lifecycle ────────────────────────────────────────────────── */

  let last = 0;
  let visible = true;
  let running = false;
  /** Screens nobody is playing on don't need to be silky, and the machine gets to cool down. */
  const live = () => ['tutorial', 'countdown', 'playing'].includes(state.phase);
  const loop = (now: number) => {
    // Displays that run at 120 Hz would double the heat for little you can see.
    if (now - last < 1000 / (live() ? 60 : 30) - 3.5) return;
    const dt = clamp((now - last) / 1000, 0, 0.1);
    last = now;
    tick(dt);
    pipeline.render();
    // Skip the first second: shader compilation isn't a sign of a slow GPU.
    if (elapsed > 1.5 && dt < 0.1 && live()) pipeline.watch(dt);
  };
  const sync = () => {
    const should =
      !disposed && !document.hidden && (live() || (visible && (document.hasFocus() || state.phase === 'preparing')));
    if (should === running) return;
    running = should;
    last = performance.now();
    void renderer.setAnimationLoop(should ? loop : null);
  };
  const onVisibility = () => {
    // Coming back to a round that ran on without you is no fun: end it cleanly.
    // Hidden tab, camera off: always, including at the end screen.
    if (document.hidden && (tracker || state.phase === 'playing' || state.phase === 'countdown')) quit();
    sync();
  };
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  const sized = new ResizeObserver(() => {
    if (canvas.clientWidth && canvas.clientHeight) pipeline.resize(canvas.clientWidth, canvas.clientHeight);
  });

  pipeline.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720);
  frameCamera(0);
  tick(1 / 60);
  // Compile the hands too, or the first one into view would cost a dropped frame.
  ghost.visible = true;
  fire.show(true);
  for (const model of models) model.group.visible = true;
  await renderer.compileAsync(scene, camera);
  ghost.visible = false;
  fire.show(false);
  for (const model of models) model.group.visible = false;
  pipeline.render();
  progress(1);

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', sync);
  window.addEventListener('blur', sync);
  seen.observe(canvas);
  sized.observe(canvas);
  sync();
  publish();

  const game: Game = {
    start,
    quit,
    setJunior(on) {
      if (disposed || state.phase !== 'attract' || state.junior === on) return;
      state.junior = on;
      state.best = readBest(on);
      // Somebody else is about to play.
      taught = false;
      reader.easy = on;
      spec = on ? (phone ? JUNIOR.mini : JUNIOR.full) : standard;
      onTarget = marker.onTarget = (on ? FORGIVE : ON_TARGET)[phone ? 'mini' : 'full'];
      world.use(spec);
      kit.ballRadius = net.ballRadius = spec.radius;
      for (const ball of [...meshes, ghost]) ball.scale.setScalar(spec.radius / standard.radius);
      publish();
    },
    skipTutorial() {
      if (state.phase === 'tutorial') beginRound('camera');
    },
    setShootingHand(hand) {
      const asking = state.phase === 'tutorial' && coach.step === 'hand';
      if (disposed || state.mode !== 'camera' || state.phase === 'preparing' || asking) return;
      lastShooter = hand === 'right' ? 1 : 0;
      reader.pick(performance.now(), lastShooter);
      // Its finger was the one pulling the last shot.
      leaving = null;
      state.shootingHand = hand;
      sound.tick();
      publish();
    },
    setMuted: (muted) => sound.setMuted(muted),
    dispose() {
      if (disposed) return;
      disposed = true;
      session++;
      stopTracker();
      sync();
      seen.disconnect();
      sized.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', sync);
      window.removeEventListener('blur', sync);
      sound.dispose();
      env.dispose();
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const material of [o.material].flat() as THREE.MeshStandardMaterial[]) {
          for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
          material.dispose();
        }
      });
      pipeline.dispose();
    },
  };
  // Browser tests read this; it exposes nothing a visitor couldn't already see.
  if (import.meta.env.DEV)
    Object.assign(window, {
      __arcade: {
        game,
        state,
        world,
        pipeline,
        fire,
        solo,
        pair,
        coach: () => coach,
        gloves,
        reader,
        effort,
        camera,
        scene,
        onHands,
        RIM,
        tracker: () => tracker,
        mark: () => mark,
      },
    });
  return game;
};
