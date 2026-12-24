/**
 * Judges a release the way a shooting coach would, from tracked hands alone. No
 * DOM and no scene, so it can be tested with synthetic motion.
 */
import type { Form } from './types';

/** Metres. Ball above the eyes when it leaves. */
const HIGH = 1.5;
/** Sideways travel of the fingertips for each unit they fall. */
const STRAIGHT = 0.28;
/** After the ball leaves: how long to hold the fold, ms, how far it may open again, and the wrist sink, in palms. */
const FOLLOW = { ms: 280, opens: 0.35, sink: 0.6 };

/** One look at the shooting hand: `wrist` height and palm `size`, in frame heights. Null when the tracker can't see it. */
export type Shooter = { upright: number; wrist: number; size: number } | null;

export class FormJudge {
  /** Height the ball left from, in metres. */
  height = 0;
  private broke = false;
  /** The furthest it has folded. The ball leaves before the wrist is done. */
  private folded = Infinity;
  private readonly wrist: number | null;

  /** `slope` as in `aimFrom`. */
  constructor(
    private readonly t: number,
    private readonly slope: number,
    private readonly guide: boolean | null,
    shooter: Shooter
  ) {
    this.wrist = shooter?.wrist ?? null;
  }

  /** Follow-through. A hand folded at the camera often can't be seen, which isn't the player's fault. */
  watch(t: number, shooter: Shooter) {
    if (!shooter || t - this.t > FOLLOW.ms) return;
    const sunk = this.wrist !== null && (this.wrist - shooter.wrist) / shooter.size > FOLLOW.sink;
    this.folded = Math.min(this.folded, shooter.upright);
    if (sunk || shooter.upright > this.folded + FOLLOW.opens) this.broke = true;
  }

  get form(): Form {
    return {
      high: this.height >= HIGH,
      guide: this.guide,
      straight: Math.abs(this.slope) <= STRAIGHT,
      follow: !this.broke,
    };
  }
}

export function bonusFor(form: Form | null): 0 | 1 | 2 {
  if (!form) return 0;
  const off = Object.values(form).filter((ok) => ok === false).length;
  return off === 0 ? 2 : off === 1 ? 1 : 0;
}
