/** Contract between the game engine (`./game`) and the page UI. */

export type InputMode = 'camera' | 'pointer';

export type Phase =
  /** Engine is up and the camera drifts around the cabinet. */
  | 'attract'
  /** Camera prompt, tracker download, then waiting for both hands (see `cameraOn`). */
  | 'preparing'
  /** First camera round of a visit: see `Tutorial`. No clock, no score. Leads into `countdown`. */
  | 'tutorial'
  | 'countdown'
  | 'playing'
  | 'over';

/** `holding` once both hands have the ball between them. */
export type HandStatus = 'none' | 'seen' | 'holding';

/** The hand that shoots. The other one is the guide. */
export type ShootingHand = 'left' | 'right';

/**
 * Something the player seems stuck on, for a short on-screen hint. Balls arrive in
 * the hands by themselves: `ready` means one is waiting for them to be up and open
 * again after a shot, `flick` that they have one and aren't folding the wrist.
 */
export type Tip = 'ready' | 'flick';

/**
 * The webcam can't see the hands properly, from the player's point of view:
 * a hand is leaving (or left) past that edge of the picture, the player is too
 * `close` for both to fit, or one or both hands are simply `missing`.
 */
export type OutOfFrame = 'left' | 'right' | 'top' | 'bottom' | 'close' | 'missing';

/** Short coaching line for what the player is doing right now. */
export type TutorialHint =
  /** hand: both hands are still up, so there's no telling which one shoots. */
  | 'lowerOne'
  /** hold: hands too far apart, too close together, or moving too much to measure. */
  | 'closer'
  | 'wider'
  | 'still'
  /** lift: the next ball is waiting for both hands to be up and open again. */
  | 'ready'
  /** lift: the elbows are out of the picture, or nearly straight with no power loaded. */
  | 'stepBack'
  | 'bend'
  /** release: nothing yet (or only the arms moved), a fold that stopped halfway, one too slow to
   *  count, or dropping the arm while folding. */
  | 'fold'
  | 'further'
  | 'faster'
  | 'armUp'
  /** release: the elbows, or the middle finger, point past the hoop. The marker in the scene shows by how much. */
  | 'aim'
  /** After a practice shot that missed: elbows bent too little or too much, a wrist too slow or too fast, off line. */
  | 'bendMore'
  | 'bendLess'
  | 'soft'
  | 'hard'
  | 'left'
  | 'right'
  | 'again';

export interface Tutorial {
  /**
   * Both hands are up: `hand` asks the player to lower the one they don't shoot
   * with (see `GameState.shootingHand`). Then `hold` an imaginary ball while the gap between the hands is measured, `lift`
   * the real one, `release` it. After a miss it goes back to `lift`. `done` shows
   * for a moment once a practice shot has gone in. One-handed, `hand` only asks to see
   * the hand that shoots, and `hold` is skipped.
   */
  step: 'hand' | 'hold' | 'lift' | 'release' | 'done';
  /** 0..1 and live: how long the one hand has been up, how long the hold has been steady, how high the ball is, how far the wrist has folded. */
  progress: number;
  /** Outranks the step's own instruction while set. */
  hint: TutorialHint | null;
  /** Practice shots taken. */
  tries: number;
}

export type CameraError = 'denied' | 'missing' | 'unsupported' | 'failed';

/** What was right about a release. Camera rounds only: a mouse has no wrist. */
export interface Form {
  /** Let go from above the eyes. */
  high: boolean;
  /** The other hand stayed up on the ball. Null when that one is holding the phone. */
  guide: boolean | null;
  /** The elbows and middle finger pointed at the hoop: the marker was on it. */
  straight: boolean;
  /** Kept the wrist folded and the arm up after letting go. */
  follow: boolean;
}

/** What to change after a shot that was short or long. */
export type Fix = 'bendMore' | 'bendLess' | 'faster' | 'slower';

export interface ShotResult {
  /** Increments per resolved shot, so the UI can key animations on it. */
  id: number;
  /** Bonus included. */
  points: number;
  /** Part of `points`, for form: 2 for all of it, 1 with one thing off. Only on makes. */
  bonus: 0 | 1 | 2;
  /** Also set on misses, so the UI can say what to fix. Null for mouse and keyboard. */
  form: Form | null;
  /** Set when the shot was short or long: the bigger cause, elbow or wrist. Null for mouse and keyboard. */
  fix: Fix | null;
  /** "swish", "bank", "bucket", "short", "long", "left", "right" or "miss" */
  label: string;
  /** Angle the ball dropped into the ring at, in degrees. Only on makes. */
  entryAngle?: number;
  /** Launch speed in m/s. It comes from how fast the player flicked. */
  speed: number;
}

export interface GameState {
  phase: Phase;
  /**
   * On a phone: one hand holds it, the other shoots a mini ball. Never changes.
   * `hands` is then 0 or 1, the tutorial has no `hold` step, and `Form.guide` is null.
   */
  oneHanded: boolean;
  /** For kids: a smaller machine and ball, and easier shots. `best` is then the junior best. */
  junior: boolean;
  mode: InputMode | null;
  score: number;
  best: number;
  isNewBest: boolean;
  /** Whole seconds left. */
  time: number;
  /** 3, 2, 1 during `countdown`, otherwise 0. */
  countdown: number;
  streak: number;
  /** 1, 2 or 3. */
  multiplier: number;
  /** `streak` has reached `FIRE_STREAK`: the ball burns until the next miss. */
  onFire: boolean;
  made: number;
  attempts: number;
  hand: HandStatus;
  /** Hands currently tracked. */
  hands: 0 | 1 | 2;
  /**
   * Camera rounds only: the hand the game takes shots from. Set by the tutorial, or right
   * until the first shots say otherwise when that was skipped, and corrected if the other hand
   * keeps shooting, unless `setShootingHand` had the last word. Null until the tutorial has asked.
   */
  shootingHand: ShootingHand | null;
  /** Camera rounds only: set after a few seconds without progress, cleared by doing it. */
  tip: Tip | null;
  /** Set only while `phase` is `tutorial`. */
  tutorial: Tutorial | null;
  /** Camera rounds, tutorial and countdown included: warn the player to get back in view. */
  outOfFrame: OutOfFrame | null;
  /**
   * 0..1, power loaded into the shot, spot on at `CHARGE_SWEET`. From how long Space is
   * held, or in camera rounds from how far the elbows bend. 0 when there's nothing to show.
   */
  charge: number;
  lastShot: ShotResult | null;
  cameraError: CameraError | null;
  /**
   * The webcam is live. During `preparing` this means everything is loaded and
   * the round starts as soon as both hands are in view.
   */
  cameraOn: boolean;
}

export interface GameOptions {
  canvas: HTMLCanvasElement;
  /** Small mirrored self-view with the hand skeleton. Drawn by the engine. */
  preview: HTMLCanvasElement;
  reducedMotion: boolean;
  onState: (state: GameState) => void;
  /** 0..1 while the scene is being built. */
  onProgress?: (value: number) => void;
}

export interface Game {
  /**
   * Starts a round. For `camera`, call it from a click: it asks for the webcam.
   * Pointer rounds count down straight away. Camera rounds resolve once the webcam
   * is live. When both hands appear, the first one of a visit runs the tutorial and
   * later ones count down; if the camera can't be used, it
   * resolves with the phase back at `attract` and `cameraError` set. `tutorial: true`
   * runs the tutorial again and forgets what it learnt, for a new player.
   */
  start: (mode: InputMode, options?: { tutorial?: boolean }) => Promise<void>;
  /** Junior mode on or off. Only between games, while `phase` is `attract`: otherwise it does nothing. */
  setJunior: (on: boolean) => void;
  /** Goes straight from the tutorial to the countdown. */
  skipTutorial: () => void;
  /**
   * The player says which hand they shoot with, at any time from the tutorial's second step to
   * game over. It sticks until the tutorial runs again. Does nothing when `shootingHand` is null.
   */
  setShootingHand: (hand: ShootingHand) => void;
  /** Ends the round, turns the webcam off and goes back to `attract`. */
  quit: () => void;
  setMuted: (muted: boolean) => void;
  /** Stops the loop, the webcam and frees the GPU. Safe to call twice. */
  dispose: () => void;
}

export type CreateGame = (options: GameOptions) => Promise<Game>;

export const ROUND_SECONDS = 45;
/** Baskets in a row that set the ball on fire. */
export const FIRE_STREAK = 3;
/** Where on the 0..1 `charge` meter a shot is spot on. */
export const CHARGE_SWEET = 0.72;
