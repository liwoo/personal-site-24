/**
 * Cabinet dimensions in metres, shared by the physics and the meshes so what you
 * see is what the ball hits. Player stands at +z looking towards -z; the floor
 * is y = 0. Modelled on a street-basketball redemption machine.
 */
export const HALF_WIDTH = 0.5;
export interface BallSpec {
  radius: number;
  mass: number;
}
/** FIBA size 7: 75 to 77 cm round, 580 to 620 g. */
export const FULL_BALL: BallSpec = { radius: 0.1205, mass: 0.6 };
/** A size 1 mini ball, 46 cm round: the biggest one hand can really hold. */
export const MINI_BALL: BallSpec = { radius: 0.073, mass: 0.25 };
/**
 * Junior mode, for kids. The machine and the player beside it are built to `size`: everything
 * else in here is before that, so the rules and the hands don't have to know. They stand
 * `closer`, and get a smaller, lighter ball for the same ring.
 */
export const JUNIOR = {
  size: 0.8,
  closer: 0.2,
  full: { radius: 0.1, mass: 0.3 } as BallSpec,
  mini: { radius: 0.063, mass: 0.15 } as BallSpec,
};
export const BALL_COUNT = 5;

export const TRAY = { front: -0.1, back: -0.56, floorFront: 0.66, floorBack: 0.69, railY: 0.86 };

/** Sloped deck that rolls the balls back to the tray. */
export const RAMP = { frontZ: -0.56, frontY: 0.69, backZ: -2.3, backY: 1.12 };

/** Low fence the ball has to clear. */
export const FENCE = { z: -1.02, bottom: 1.1, top: 1.36 };

export const BOARD = { z: -2.18, bottom: 1.3, top: 2.44, halfWidth: 0.44, thickness: 0.03 };

/** Regulation ring, 45 cm across, set closer to the board than on a court. */
export const RIM = { x: 0, y: 1.78, radius: 0.225, tube: 0.009, z: -2.18 + 0.225 + 0.07 };

export const CAGE = { frontBottomZ: -0.5, frontTopZ: -1.3, backZ: -2.34, top: 2.62 };

export const CAMERA = { x: 0, y: 1.74, z: 1.02, fov: 56, lookY: 1.24, lookZ: -2.05 };

/** How far above the ring a shot peaks. Steep enough to leave room for a swish. */
export const ARC_LIFT = 0.5;

/** Where a held ball rests when the hand is centred. */
export const HOLD = { x: 0, y: 1.2, z: -0.14 };

/**
 * Playing with your hands is first person. The eye stays where it is, and these are
 * the shoulders: just under the picture, far enough forward for the arms to be seen.
 */
export const BODY = { x: 0.21, y: 1.46, z: 0.8, fov: 66, lookY: 1.7 };
/**
 * On a phone, with one hand. The arm is `closer` to the hoop, but the eye stays back behind
 * a longer lens: on such a small screen the hoop has to be big, and the hand mustn't hide it.
 */
export const PHONE = { closer: 0.3, eye: 1.15, fov: 50, lookY: 1.66, aside: 0.11 };
/** The same, with the phone on its side. That shows the whole arm, so the shoulder has to be back beside the eye. */
export const PHONE_WIDE = { closer: 0, eye: 1.02, fov: 49, lookY: 1.77, aside: 0.2 };
