import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { ArrowLeftRight, Check, Flame, Hand, Maximize, Minimize, Volume2, VolumeX, X } from 'lucide-react';
import { isPhone } from '~/lib/arcade/device';
import {
  CHARGE_SWEET,
  FIRE_STREAK,
  type CameraError,
  type Fix,
  type Form,
  type Game,
  type GameState,
  type InputMode,
  type OutOfFrame,
  type ShootingHand,
  type ShotResult,
  type Tutorial,
  type TutorialHint,
} from '~/lib/arcade/types';

/**
 * Hot Hand, the /arcade game. This island is the shell: poster, overlays, HUD
 * and lifecycle. The 3D engine (`~/lib/arcade/game`) is a dynamic import, so
 * three.js never loads with the page.
 */

interface Props {
  /** Shown until the engine has something to draw. */
  poster: { src: string; srcSet?: string; width: number; height: number };
}

/** One mount of the stage. A fresh object per mount keeps late promises from touching a newer one. */
interface Life {
  closed: boolean;
  game: Game | null;
  loading: Promise<Game | null> | null;
}

type Engine = 'idle' | 'loading' | 'ready' | 'offline' | 'unsupported';
type View = 'start' | 'loading' | 'preparing' | 'live' | 'over' | 'failed';

const PRIVACY = 'Your camera video is processed on your device. It is never uploaded or stored.';

const CAMERA_ERRORS: Record<CameraError, { title: string; body: string; retry: boolean }> = {
  denied: {
    title: 'The camera is blocked',
    body: "Allow it in your browser's site settings and try again, or play by dragging the ball.",
    retry: true,
  },
  missing: {
    title: 'No camera found',
    body: 'Plug one in and try again, or play by dragging the ball.',
    retry: true,
  },
  unsupported: {
    title: "This browser can't track your hands",
    body: 'You can still play by dragging the ball.',
    retry: false,
  },
  failed: {
    title: "Hand tracking didn't start",
    body: 'Another app may be using the camera. Close it and try again, or play by dragging the ball.',
    retry: true,
  },
};

const CAMERA_LOADING = {
  title: 'Getting the camera ready…',
  body: 'Say yes if your browser asks. The first load takes a few seconds.',
};

type Step = Tutorial['step'];
type Prompt = { title: string; body: string };
type Edge = 'left' | 'right' | 'top' | 'bottom';

/** Everything that reads differently with a phone in one hand. */
interface Copy {
  /** While the camera is on and waiting for hands. */
  prompt: Prompt;
  /** ...and when it can only see 1 of the 2. */
  otherHand?: Prompt;
  /** Tutorial steps, in order. */
  steps: Step[];
  /** 2 lines on the card at most: about 27 characters each. Same for `coaching`. */
  instructions: Record<Step, string>;
  /** Once the game knows which hand shoots: 1 step confirms the pick, `release` names the arm. */
  handed: Record<ShootingHand, Partial<Record<Step, string>>>;
  coaching: Record<TutorialHint, string>;
  tips: Record<NonNullable<GameState['tip']>, string>;
  /** Why a shot fell short or went long. */
  fixes: Record<Fix, string>;
  /** What to do comes first: it's read at a glance, mid-shot. */
  warnings: Record<OutOfFrame, { action: string; reason: string; edges: Edge[] }>;
}

const LEAVING = 'Your hand is leaving the frame';
const ALL_EDGES: Edge[] = ['left', 'right', 'top', 'bottom'];

const TWO_HANDED: Copy = {
  prompt: { title: 'Hold up both hands to start', body: "Palms facing the camera, about an arm's length away." },
  otherHand: {
    title: 'Hold up your other hand too',
    body: 'It takes both to hold the ball. Palms facing the camera.',
  },
  steps: ['hand', 'hold', 'lift', 'release'],
  instructions: {
    hand: 'Keep your shooting hand up and lower the other',
    hold: 'Hold an imaginary basketball and keep still',
    lift: 'Raise the ball above your eyes, elbows bent',
    release: 'Straighten your arm and fold your wrist in one go',
    done: "That's it. Game on.",
  },
  handed: {
    left: {
      hold: 'Left-handed, got it. Hold an imaginary ball still',
      release: 'Straighten your left arm, fold the wrist in one go',
    },
    right: {
      hold: 'Right-handed, got it. Hold an imaginary ball still',
      release: 'Straighten your right arm, fold the wrist in one go',
    },
  },
  coaching: {
    lowerOne: "Lower the hand you don't shoot with",
    closer: 'Hands closer together',
    wider: 'Hands a little wider',
    still: 'Hold still for a second',
    ready: 'Hands back up for the next ball',
    stepBack: 'Step back until your elbows show',
    bend: 'Bend your elbows to about a right angle',
    fold: 'Fold your wrist too, like reaching into a jar',
    further: 'Further, until your fingers point down',
    faster: 'Quicker, in one snap',
    armUp: 'Keep your arm up as you fold',
    aim: 'Point elbows and fingers at the hoop',
    bendMore: 'Short. Bend your elbows more',
    bendLess: 'Long. Bend your elbows less',
    soft: 'Short. Snap your wrist faster',
    hard: 'Long. Ease off the wrist',
    left: 'Went left. Point elbows and fingers at the hoop',
    right: 'Went right. Point elbows and fingers at the hoop',
    again: 'So close. Go again',
  },
  tips: {
    ready: 'Hands back up for the next ball',
    flick: 'Straighten your arm, fold your wrist',
  },
  fixes: {
    bendMore: 'Bend your elbows more',
    bendLess: 'Bend your elbows less',
    faster: 'Snap your wrist faster',
    slower: 'Ease off the wrist',
  },
  warnings: {
    left: { action: 'Move right', reason: LEAVING, edges: ['left'] },
    right: { action: 'Move left', reason: LEAVING, edges: ['right'] },
    top: { action: 'Lower your hands', reason: LEAVING, edges: ['top'] },
    bottom: { action: 'Raise your hands', reason: LEAVING, edges: ['bottom'] },
    close: { action: 'Step back', reason: 'So both hands fit', edges: ALL_EDGES },
    missing: { action: 'Show both hands', reason: 'The camera needs to see them', edges: ALL_EDGES },
  },
};

/** On a phone. There's no `hold` to confirm the hand on, so `lift` does it. */
const ONE_HANDED: Copy = {
  prompt: {
    title: 'Show the camera your shooting hand',
    body: "Hold the phone in the other, about eye level and arm's length.",
  },
  steps: ['hand', 'lift', 'release'],
  instructions: {
    ...TWO_HANDED.instructions,
    hand: 'Hold up the hand you shoot with for a second',
    lift: 'Raise the ball above your eyes, elbow bent',
  },
  handed: {
    left: { ...TWO_HANDED.handed.left, lift: 'Left-handed. Raise the ball above your eyes' },
    right: { ...TWO_HANDED.handed.right, lift: 'Right-handed. Raise the ball above your eyes' },
  },
  coaching: {
    ...TWO_HANDED.coaching,
    ready: 'Hand back up for the next ball',
    stepBack: 'Hold the phone further away',
    bend: 'Bend your elbow to about a right angle',
    aim: 'Point elbow and fingers at the hoop',
    bendMore: 'Short. Bend your elbow more',
    bendLess: 'Long. Bend your elbow less',
    left: 'Went left. Point elbow and fingers at the hoop',
    right: 'Went right. Point elbow and fingers at the hoop',
  },
  tips: { ...TWO_HANDED.tips, ready: 'Hand back up for the next ball' },
  fixes: { ...TWO_HANDED.fixes, bendMore: 'Bend your elbow more', bendLess: 'Bend your elbow less' },
  warnings: {
    left: { action: 'Move your hand right', reason: LEAVING, edges: ['left'] },
    right: { action: 'Move your hand left', reason: LEAVING, edges: ['right'] },
    top: { action: 'Lower your hand', reason: LEAVING, edges: ['top'] },
    bottom: { action: 'Raise your hand', reason: LEAVING, edges: ['bottom'] },
    close: { action: 'Move the phone away', reason: 'So your whole hand fits', edges: ALL_EDGES },
    missing: { action: 'Show your shooting hand', reason: 'The camera needs to see it', edges: ALL_EDGES },
  },
};

const instruction = (copy: Copy, step: Step, hand: ShootingHand | null) =>
  (hand && copy.handed[hand][step]) || copy.instructions[step];

/** Line art on a 120 x 88 grid. The page's Shoot step draws the same release. */
export const RELEASE_ART = {
  guide:
    'M27 86V67c0-7-5-11-6-18l-4-18a3 3 0 0 1 5.8-1.4L26 42l-1.5-22a3 3 0 0 1 6-.4L32 39l1.5-24a3 3 0 0 1 6 .4L38.5 40 43 21a3 3 0 0 1 5.8 1.4L45 46c.5 3 3 2.5 5 0l5-6a3 3 0 0 1 4.6 3.8L52 55c-4 5-7 7-7 13l1 18',
  folded:
    'M69 86c0-18 1-34 3-49 1-10 7-15 15-15 9 0 15 5 18 14l3 10a2.6 2.6 0 0 1-5 1.5l-3-8M103 47.5l-1 1.5a2.6 2.6 0 0 1-4.5-1L95 40M97.5 48a2.6 2.6 0 0 1-4.5-1l-2-8c-4 0-6 2-6 6-1 14 0 28 3 41',
  arrow: 'M96 10c9 2 16 8 19 17M115.5 20v7.5L109 25',
};
/** The shot from the side: elbows bent under the ball, then the arm straight and the wrist folded over. */
export const SHOT_ART = {
  body: 'M42 46a10 10 0 1 1-20 0 10 10 0 0 1 20 0M33 57l2 10-2 23',
  low: 'M35 67l14 15 17-8c4-2 9-2 13-1M85 60a11 11 0 1 1-22 0 11 11 0 0 1 22 0M63 60h22M74 49v22',
  bent: 'M35 67l31-5-4-29c-2-5-7-6-12-6M71 15a11 11 0 1 1-22 0 11 11 0 0 1 22 0M49 15h22M60 4v22',
  rightAngle: 'M58 63.4l-1-8 8-1.4',
  up: 'M98 46V16M92 22l6-6 6 6',
  straight: 'M35 67l41-41c4-4 9-4 12 1l5 11M115 14a9 9 0 1 1-18 0 9 9 0 0 1 18 0M97 14h18M106 5v18',
};
/** One hand cupping the left of a ball; mirrored for the right. */
const CUPPED =
  'M20 112c0-22 2-40 5-52-3-10-1-24 5-36 1.7-3.5 7-2.5 6.5 2-1.5 11-1.5 21 6 28.5a3.2 3.2 0 0 1-3.5 5.2C36.5 59 35 62 34.5 67L33 112M31.5 32c-2 6-2.5 11-2 16';

const ART_CSS = `
.hh-lower-l,.hh-lower-r{animation:hh-lower 4s ease-in-out infinite}
.hh-lower-r{animation-delay:-2s}
.hh-still{opacity:0}
.hh-show{animation:hh-show 2.4s ease-out infinite}
.hh-squeeze-l,.hh-squeeze-r{animation:hh-squeeze 1.2s ease-in-out infinite alternate}
.hh-squeeze-l{--hh-from:-6px}.hh-squeeze-r{--hh-from:6px}
.hh-before{opacity:0;animation:hh-before 1.8s linear infinite}
.hh-after{animation:hh-after 1.8s linear infinite}
@keyframes hh-lower{0%,8%,50%,to{transform:none}18%,40%{transform:translateY(58px)}}
@keyframes hh-show{0%{transform:translateY(16px);opacity:0}25%,90%{transform:none;opacity:1}to{transform:none;opacity:0}}
@keyframes hh-squeeze{from{transform:translateX(var(--hh-from))}60%,to{transform:none}}
@keyframes hh-before{0%,42%{opacity:1}46%,100%{opacity:0}}
@keyframes hh-after{0%,42%{opacity:0}46%,100%{opacity:1}}
@media (prefers-reduced-motion:reduce){[class^="hh-"]{animation:none}.hh-still{opacity:1}}
`;

/** In the order they happen, which is also the order to fix them in. The fix for `straight` is `coaching.aim`. */
const FORM_POINTS: { key: keyof Form; name: string; fix?: string }[] = [
  { key: 'high', name: 'High', fix: 'Let go above your eyes' },
  { key: 'guide', name: 'Guide', fix: 'Keep your other hand up' },
  { key: 'straight', name: 'Straight' },
  { key: 'follow', name: 'Follow', fix: 'Hold your follow-through' },
];

/** The guide hand isn't judged when it's holding the phone. */
const pointsOf = (form: Form) => FORM_POINTS.filter(({ key }) => form[key] !== null);

/** A warning that comes back within this long isn't read out again. */
const WARNING_MEMORY_MS = 6000;

const FAILURES: Record<'offline' | 'unsupported', { title: string; body: string }> = {
  offline: { title: "The game didn't load", body: 'Check your connection, then reload the page.' },
  unsupported: {
    title: "The game can't run here",
    body: "It needs WebGL, and this browser couldn't start it. Try another browser, or turn on hardware acceleration.",
  },
};

/** `.glass` without the blur: re-blurring a live canvas every frame costs frame rate. */
const HUD = 'glass ![backdrop-filter:none] ![-webkit-backdrop-filter:none]';
/** Darker, for text that sits over the cabinet's lit sign. */
const OVER_SIGN = '!bg-black/75';
/**
 * How big the self-view is, for it and for whatever has to stay clear of it. Its height is set on
 * small screens and its width on bigger ones; the camera's shape gives the other.
 */
const SELF_VIEW =
  '[--hh-cam-h:5.5rem] data-[immersive]:[--hh-cam-h:min(9rem,17dvh)] data-[immersive]:landscape:[--hh-cam-h:min(11rem,30dvh)] [--hh-cam-w:min(30%,45vh)] lg:[--hh-cam-w:min(26%,45vh)]';
/** Bottom of a phone's full screen: above the self-view, or level with it and stopping short of it in landscape. */
const LOW =
  'group-data-[immersive]:left-[var(--hh-l)] group-data-[immersive]:right-[var(--hh-r)] group-data-[immersive]:top-auto group-data-[immersive]:bottom-[calc(var(--hh-b)+var(--hh-cam-h)+2.25rem)] group-data-[immersive]:landscape:bottom-[var(--hh-b)] group-data-[immersive]:landscape:right-[calc(var(--hh-r)+var(--hh-cam-h)*1.78+1.25rem)]';
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const CALLOUT_MS = 1800;

/** Gap between the stage's edges and whatever sits on them. Full screen, that includes the notch and the home bar. */
const insets = (immersive: boolean) => {
  const inset = (side: string) => (immersive ? `max(0.75rem, env(safe-area-inset-${side}, 0px))` : '0.75rem');
  return {
    '--hh-t': inset('top'),
    '--hh-r': inset('right'),
    '--hh-b': inset('bottom'),
    '--hh-l': inset('left'),
  } as CSSProperties;
};

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The speed is what the player can act on: too soft falls short, too hard goes long. */
function shotText({ label, points, bonus, speed }: ShotResult) {
  // The bonus gets its own line, so the 2 numbers add up to what the score gained.
  return `${capitalise(label)}${points ? ` +${points - bonus}` : ''} · ${speed.toFixed(1)} m/s`;
}

/** The bonus if there is one, otherwise the 1 thing to fix: power or aim first, then form. Nothing for mouse and keyboard. */
function noteText({ bonus, fix, form, label }: ShotResult, copy: Copy) {
  if (bonus) return bonus === 2 ? 'Perfect form +2' : 'Good form +1';
  if (fix) return copy.fixes[fix];
  if (!form) return '';
  const missed = pointsOf(form).find(({ key }) => !form[key]);
  if (label === 'left' || label === 'right' || missed?.key === 'straight') return copy.coaching.aim;
  return missed?.fix ?? 'Your form was spot on';
}

export function HotHand(props: Props) {
  const [visit, setVisit] = useState(0);

  // Leaving disposes the engine. If the browser brings the page back from its
  // back/forward cache, remount for a fresh canvas and WebGL context.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setVisit((n) => n + 1);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  return <Stage key={visit} {...props} />;
}

function Stage({ poster }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const lifeRef = useRef<Life | null>(null);
  /** Bumped by every play and quit, so a cancelled start can't carry on. */
  const ticketRef = useRef(0);
  const mutedRef = useRef(false);
  const juniorRef = useRef(false);

  const [engine, setEngine] = useState<Engine>('idle');
  const [progress, setProgress] = useState(0);
  const [state, setState] = useState<GameState | null>(null);
  const [pending, setPending] = useState<InputMode | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [junior, setJunior] = useState(false);
  const [fullscreen, setFullscreen] = useState({ supported: false, on: false });
  const [callout, setCallout] = useState<ShotResult | null>(null);
  const [shotLine, setShotLine] = useState('');
  // Asked after mount, so hydration matches. The engine has the last word once it's up.
  const [phone, setPhone] = useState(false);
  useEffect(() => setPhone(isPhone()), []);
  const oneHanded = state?.oneHanded ?? phone;
  const copy = oneHanded ? ONE_HANDED : TWO_HANDED;

  // Lifecycle. The engine holds the webcam and the GPU, so it goes on unmount,
  // on page hide and before a client-side navigation swaps the page.
  useEffect(() => {
    const life: Life = { closed: false, game: null, loading: null };
    lifeRef.current = life;
    const close = () => {
      life.closed = true;
      life.game?.dispose();
      life.game = null;
    };
    window.addEventListener('pagehide', close);
    document.addEventListener('astro:before-swap', close);
    return () => {
      window.removeEventListener('pagehide', close);
      document.removeEventListener('astro:before-swap', close);
      close();
    };
  }, []);

  const load = useCallback((): Promise<Game | null> => {
    const life = lifeRef.current;
    if (!life || life.closed) return Promise.resolve(null);
    if (life.loading) return life.loading;

    const run = async () => {
      let failure: Engine = 'offline';
      try {
        const { createGame } = await import('~/lib/arcade/game');
        const canvas = canvasRef.current;
        const preview = previewRef.current;
        if (life.closed || !canvas || !preview) return null;

        failure = 'unsupported';
        const game = await createGame({
          canvas,
          preview,
          reducedMotion: reducedMotion(),
          onState: (next) => {
            if (!life.closed) setState(next);
          },
          onProgress: (value) => {
            if (!life.closed) setProgress(value);
          },
        });
        if (life.closed) {
          game.dispose();
          return null;
        }
        life.game = game;
        game.setMuted(mutedRef.current);
        // Here, so it's in place before `play` gets the game: once a round starts it can't change.
        game.setJunior(juniorRef.current);
        setEngine('ready');
        return game;
      } catch (error) {
        console.error('Hot Hand failed to load', error);
        if (!life.closed) setEngine(failure);
        return null;
      }
    };

    setEngine('loading');
    life.loading = run();
    return life.loading;
  }, []);

  // Preload once the stage is near and the page is idle, unless the visitor
  // asked to save data. Pressing a play button loads it either way.
  useEffect(() => {
    const stage = stageRef.current;
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (!stage || connection?.saveData) return;

    let idle = 0;
    let timer = 0;
    const schedule = () => {
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(() => void load(), { timeout: 4000 });
      else timer = globalThis.setTimeout(() => void load(), 1200) as unknown as number;
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        if (document.readyState === 'complete') schedule();
        else window.addEventListener('load', schedule, { once: true });
      },
      { rootMargin: '200px' }
    );
    observer.observe(stage);
    return () => {
      observer.disconnect();
      window.removeEventListener('load', schedule);
      if (idle) window.cancelIdleCallback(idle);
      globalThis.clearTimeout(timer);
    };
  }, [load]);

  const play: Game['start'] = async (mode, options) => {
    const ticket = ++ticketRef.current;
    setPending(mode);
    setStartFailed(false);
    // On a phone it's about to fill the screen, and the page should be where it was afterwards.
    if (!oneHanded) {
      stageRef.current?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }

    const game = await load();
    if (ticket !== ticketRef.current) return;
    try {
      await game?.start(mode, options);
    } catch (error) {
      console.error('Hot Hand failed to start', error);
      if (ticket !== ticketRef.current) return;
      game?.quit();
      setStartFailed(true);
    }
    if (ticket === ticketRef.current) setPending(null);
  };

  const quit = useCallback(() => {
    ticketRef.current += 1;
    setPending(null);
    lifeRef.current?.game?.quit();
    if (document.fullscreenElement === stageRef.current) void document.exitFullscreen();
  }, []);

  const toggleMuted = () => {
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
    lifeRef.current?.game?.setMuted(mutedRef.current);
  };

  const chooseJunior = (on: boolean) => {
    juniorRef.current = on;
    setJunior(on);
    lifeRef.current?.game?.setJunior(on);
  };

  const toggleFullscreen = () => {
    const change = document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.requestFullscreen();
    change?.catch(() => {});
  };

  useEffect(() => {
    const sync = () =>
      setFullscreen({
        supported: Boolean(document.fullscreenEnabled),
        on: document.fullscreenElement !== null && document.fullscreenElement === stageRef.current,
      });
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const phase = state?.phase ?? 'attract';
  const mode = state?.mode ?? null;

  let view: View = 'start';
  if (engine === 'offline' || engine === 'unsupported') view = 'failed';
  else if (phase === 'tutorial' || phase === 'countdown' || phase === 'playing') view = 'live';
  else if (pending && engine !== 'ready') view = 'loading';
  else if (pending || phase === 'preparing') view = 'preparing';
  else if (phase === 'over') view = 'over';

  // The engine can drop back to attract by itself (hidden tab, lost camera) while
  // the browser's camera prompt still holds `start()` open. Don't wait for it.
  const lastPhaseRef = useRef(phase);
  useEffect(() => {
    if (lastPhaseRef.current === 'preparing' && phase === 'attract') setPending(null);
    lastPhaseRef.current = phase;
  }, [phase]);

  // Dev Mode hides this whole page. Don't leave a round, or the webcam, running behind it.
  const busy = view !== 'start' && view !== 'failed';
  useEffect(() => {
    if (!busy) return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      if (root.classList.contains('dev-mode')) quit();
    });
    observer.observe(root, { attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [busy, quit]);

  // On a phone a game fills the screen. In CSS, because Safari on iPhone has no element
  // fullscreen. The page behind it stays put, and `viewport-fit` lets the stage reach
  // under the notch: `insets` keeps the controls out of there.
  const immersive = oneHanded && busy;
  useEffect(() => {
    if (!immersive) return;
    const { style } = document.documentElement;
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const before = { overflow: style.overflow, viewport: viewport?.content ?? '' };
    style.overflow = 'hidden';
    if (viewport) viewport.content = `${before.viewport}, viewport-fit=cover`;
    const restore = () => {
      style.overflow = before.overflow;
      if (viewport) viewport.content = before.viewport;
    };
    // Astro unmounts islands after the swap, which is too late for the page coming in.
    document.addEventListener('astro:before-swap', restore);
    return () => {
      document.removeEventListener('astro:before-swap', restore);
      restore();
    };
  }, [immersive]);

  // Focus follows the overlay, landing on the panel and not on a button: a
  // Space still held from the last shot would press it.
  const lastViewRef = useRef<View>(view);
  useEffect(() => {
    if (lastViewRef.current === view) return;
    lastViewRef.current = view;
    const stage = stageRef.current;
    const active = document.activeElement;
    const elsewhere = active && active !== document.body && !stage?.contains(active);
    if (!stage || elsewhere || ticketRef.current === 0) return;
    const target = view === 'live' ? surfaceRef.current : stage.querySelector<HTMLElement>('[data-arcade-panel]');
    target?.focus({ preventScroll: true });
  }, [view]);

  // Last shot: a short callout on screen and one line for screen readers.
  const shot = state?.lastShot ?? null;
  const shotId = shot?.id;
  const onFireRef = useRef(false);
  useEffect(() => {
    const wasOnFire = onFireRef.current;
    onFireRef.current = state?.onFire ?? false;
    setCallout(shot);
    if (shot && state) {
      const lines = [shotText(shot), noteText(shot, copy)];
      if (state.onFire && !wasOnFire) lines.push(`You're on fire, x${state.multiplier}`);
      if (!state.onFire && wasOnFire) lines.push("The fire's out");
      lines.push(`Score ${state.score}, ${state.made} of ${state.attempts}`);
      setShotLine(`${lines.filter(Boolean).join('. ')}.`);
    } else setShotLine('');
    if (!shot) return;
    const timer = window.setTimeout(() => setCallout(null), CALLOUT_MS);
    return () => window.clearTimeout(timer);
    // Keyed on the shot id: the engine sends a new state object many times a second.
    // eslint-disable-next-line
  }, [shotId]);

  // Out of frame: its own live region, so it can't cut off a shot result. The text
  // stays for a while after the warning clears, so flicker doesn't repeat it.
  const outOfFrame = view === 'live' ? (state?.outOfFrame ?? null) : null;
  const [warningLine, setWarningLine] = useState('');
  useEffect(() => {
    if (outOfFrame) {
      const { action, reason } = copy.warnings[outOfFrame];
      setWarningLine(`${action}. ${reason}.`);
      return;
    }
    const timer = window.setTimeout(() => setWarningLine(''), WARNING_MEMORY_MS);
    return () => window.clearTimeout(timer);
  }, [outOfFrame, copy]);

  // A change of shooting hand, pressed or worked out by the game. Its own live region too: a shot
  // result or a warning is often right behind it. The first pick is the tutorial's to confirm.
  const shootingHand = state?.shootingHand ?? null;
  const lastHandRef = useRef(shootingHand);
  const [handLine, setHandLine] = useState('');
  useEffect(() => {
    setHandLine(shootingHand && lastHandRef.current ? `Now shooting with your ${shootingHand} hand.` : '');
    lastHandRef.current = shootingHand;
  }, [shootingHand]);

  // Tutorial: read out a new step or a new hint. A hint that clears keeps its line,
  // so one that comes and goes is only heard once.
  const tutorial = phase === 'tutorial' ? (state?.tutorial ?? null) : null;
  const step = tutorial?.step;
  const coaching = tutorial?.hint ?? null;
  const readStepRef = useRef<Step>();
  const [coachLine, setCoachLine] = useState('');
  useEffect(() => {
    if (step !== readStepRef.current) {
      readStepRef.current = step;
      setCoachLine(step ? stepLine(copy, step, coaching, shootingHand) : '');
    } else if (coaching) setCoachLine(`${copy.coaching[coaching]}.`);
    // Not keyed on the hand: it comes with the next step, and alone it's no reason to read a step again.
    // eslint-disable-next-line
  }, [step, coaching]);

  const skipTutorial = () => {
    lifeRef.current?.game?.skipTutorial();
    // The button is about to go. Hand focus on, so it isn't dropped on the page.
    surfaceRef.current?.focus({ preventScroll: true });
  };

  const cameraError = view === 'start' && state?.cameraError ? CAMERA_ERRORS[state.cameraError] : null;
  const cameraOn = state?.cameraOn ?? false;

  const handPrompt = (state?.hands === 1 && copy.otherHand) || copy.prompt;

  // The 2 modes keep separate bests.
  const bestName = state?.junior ? 'junior best' : 'best';

  let announcement = '';
  if (view === 'loading') announcement = 'Loading the game.';
  else if (view === 'preparing' && cameraOn) announcement = `Camera on. ${handPrompt.title}. ${handPrompt.body}`;
  else if (phase === 'tutorial') announcement = coachLine;
  else if (view === 'live') announcement = phase === 'countdown' ? 'Get ready.' : shotLine;
  else if (view === 'over' && state) {
    announcement = `Round over. Final score ${state.score}${state.isNewBest ? `, a new ${bestName}` : ''}. ${state.made} of ${plural(state.attempts, 'shot')}.`;
  } else if (cameraError) announcement = `${cameraError.title}. ${cameraError.body}`;

  return (
    // Holds the stage's place in the page while a phone shows it full screen. No stacking
    // context, transform or filter here or above: they'd trap the fixed stage.
    <div className="relative w-full aspect-[9/14] sm:aspect-[4/3] lg:aspect-video min-h-[18rem] max-h-[80vh]">
      <div
        ref={stageRef}
        // z: over the site header, the cookie bar, the scanlines and any dev toolbar.
        className={`dark group isolate scroll-mt-16 overflow-hidden bg-dark text-default ${SELF_VIEW} ${immersive ? 'fixed inset-0 z-[2147483647] h-dvh select-none' : 'absolute inset-0 rounded-xl border border-gray-500/25'}`}
        style={insets(immersive)}
        // It covers the page, so screen readers should treat it as the only thing there.
        role={immersive ? 'dialog' : undefined}
        aria-modal={immersive || undefined}
        aria-label={immersive ? 'Hot Hand' : undefined}
        data-immersive={immersive || undefined}
        data-arcade-stage
        data-view={view}
        data-phase={phase}
        data-mode={mode ?? undefined}
        data-engine={engine}
        data-junior={state?.junior || undefined}
      >
        <img
          src={poster.src}
          srcSet={poster.srcSet}
          sizes="(max-width: 640px) 200vw, (max-width: 1280px) 100vw, 1232px"
          width={poster.width}
          height={poster.height}
          alt=""
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />

        <div
          ref={surfaceRef}
          role="application"
          tabIndex={-1}
          aria-label="Hot Hand. Left and right arrows aim, hold Space to charge, release to shoot."
          onKeyDown={(e) => {
            // The engine only claims these while playing. Stop them scrolling the page in the countdown too.
            if (view === 'live' && (e.key === ' ' || e.key.startsWith('Arrow'))) e.preventDefault();
          }}
          className={`absolute inset-0 ${FOCUS} focus-visible:ring-inset`}
          data-arcade-surface
        >
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="A street-basketball arcade cabinet: a hoop inside a cage, with a row of balls in the tray."
            className={`block h-full w-full transition-opacity duration-700 motion-reduce:transition-none ${engine === 'ready' ? 'opacity-100' : 'opacity-0'}`}
            style={{ touchAction: immersive || (view === 'live' && mode === 'pointer') ? 'none' : undefined }}
            data-arcade-canvas
          />
        </div>

        {state && tutorial && (
          <Coach
            copy={copy}
            oneHanded={oneHanded}
            tutorial={tutorial}
            shootingHand={shootingHand}
            outOfFrame={outOfFrame}
            charge={state.charge}
          />
        )}
        {state && view === 'live' && phase !== 'tutorial' && <Hud copy={copy} state={state} callout={callout} />}

        {busy && (
          <GameControls
            below={
              shootingHand &&
              mode === 'camera' &&
              (view === 'live' || view === 'over') && (
                <HandSwitch
                  hand={shootingHand}
                  onSwitch={(hand) => lifeRef.current?.game?.setShootingHand(hand)}
                  refocus={surfaceRef}
                />
              )
            }
          >
            {tutorial && tutorial.step !== 'done' && (
              <button
                type="button"
                aria-label="Skip the practice"
                onClick={skipTutorial}
                className={`h-10 px-3 text-xs font-bold uppercase tracking-widest transition-colors hover:text-primary ${FOCUS} ${HUD}`}
                data-arcade-control="skip"
              >
                Skip
              </button>
            )}
            {fullscreen.supported && (
              <IconButton
                label={fullscreen.on ? 'Exit fullscreen' : 'Enter fullscreen'}
                onPress={toggleFullscreen}
                refocus={surfaceRef}
                name="fullscreen"
              >
                {fullscreen.on ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
              </IconButton>
            )}
            <IconButton
              label={muted ? 'Turn sound on' : 'Mute sound'}
              onPress={toggleMuted}
              refocus={surfaceRef}
              name="mute"
            >
              {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            </IconButton>
            <IconButton label="Quit game" onPress={quit} name="quit">
              <X size={18} aria-hidden="true" />
            </IconButton>
          </GameControls>
        )}

        {/*
          Always mounted: the engine is handed this canvas before the camera is on, and gives it the
          camera's shape. On small screens the height is fixed and the width follows, so the messages
          above it know how much room to leave.
        */}
        <div
          className={`absolute bottom-[var(--hh-b)] right-[var(--hh-r)] z-10 sm:w-[var(--hh-cam-w)] group-data-[immersive]:w-auto p-1 pointer-events-none ${HUD} ${cameraOn ? '' : 'hidden'}`}
          data-arcade-preview
        >
          <div className="relative mx-auto w-fit sm:w-auto group-data-[immersive]:w-fit">
            <canvas
              ref={previewRef}
              className="block aspect-[4/3] h-[var(--hh-cam-h)] w-auto sm:h-auto sm:w-full group-data-[immersive]:h-[var(--hh-cam-h)] group-data-[immersive]:w-auto"
              aria-hidden="true"
            />
            {outOfFrame && <EdgeWarning edges={copy.warnings[outOfFrame].edges} small />}
          </div>
          <p className="flex items-center gap-1 sm:gap-1.5 whitespace-nowrap pt-1 text-[0.6rem] sm:text-[0.65rem] leading-tight">
            <span className="h-2 w-2 shrink-0 bg-destructive" aria-hidden="true" />
            Camera on
          </p>
        </div>

        {view === 'failed' && (
          <Panel label="arcade" {...FAILURES[engine === 'offline' ? 'offline' : 'unsupported']}>
            {engine === 'offline' && (
              <Actions>
                <button type="button" className="btn-primary rounded-md" onClick={() => window.location.reload()}>
                  Reload
                </button>
              </Actions>
            )}
          </Panel>
        )}

        {view === 'start' && (
          <Panel
            label={cameraError ? 'camera' : 'insert_coin'}
            title={cameraError?.title ?? (startFailed ? "The round didn't start" : undefined)}
            body={cameraError?.body ?? (startFailed ? 'Try again, or reload the page.' : undefined)}
          >
            {/* Not under an error: on a small phone it would push the last button out of view. */}
            {!cameraError && <LevelChoice junior={junior} onChoose={chooseJunior} />}
            <Actions>
              {cameraError ? (
                <>
                  <PlayButton mode="pointer" primary onPlay={play} />
                  {cameraError.retry && (
                    <PlayButton mode="camera" onPlay={play}>
                      Try_camera_again
                    </PlayButton>
                  )}
                </>
              ) : (
                <>
                  <PlayButton mode="camera" primary onPlay={play} />
                  <PlayButton mode="pointer" onPlay={play} />
                </>
              )}
            </Actions>
            {(!cameraError || cameraError.retry) && <PrivacyLine />}
          </Panel>
        )}

        {view === 'loading' && (
          <Panel label="loading" title="Setting up the court">
            <div
              role="progressbar"
              aria-label="Loading the game"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              className="mt-4 h-1.5 w-full overflow-hidden bg-gray-500/25"
            >
              <div className="h-full origin-left bg-primary" style={{ transform: `scaleX(${progress})` }} />
            </div>
            <Actions>
              <button type="button" className="btn-secondary rounded-md" onClick={quit}>
                Cancel
              </button>
            </Actions>
          </Panel>
        )}

        {view === 'preparing' && (pending ?? mode) === 'camera' && (
          <Panel label="camera" aboveSelfView={cameraOn} {...(cameraOn ? handPrompt : CAMERA_LOADING)}>
            <Actions>
              <button type="button" className="btn-secondary rounded-md" onClick={quit}>
                Cancel
              </button>
            </Actions>
            <PrivacyLine />
          </Panel>
        )}

        {view === 'over' && state && (
          <Panel label="game_over" aboveSelfView={cameraOn}>
            <p className="mt-2 text-6xl font-bold leading-none tabular-nums" data-arcade-final-score>
              {state.score}
            </p>
            <p className="mt-3 text-sm tabular-nums">
              {state.isNewBest ? (
                <strong className="text-primary">New {bestName}</strong>
              ) : (
                `${capitalise(bestName)} ${state.best}`
              )}
              {` · ${state.made} of ${plural(state.attempts, 'shot')}`}
            </p>
            <Actions>
              <PlayButton mode={mode ?? 'pointer'} primary onPlay={play}>
                Play_again
              </PlayButton>
              <PlayButton mode={mode === 'camera' ? 'pointer' : 'camera'} onPlay={play} />
              {mode === 'camera' && (
                <button
                  type="button"
                  className="mx-auto px-2 py-1 text-xs uppercase tracking-widest underline underline-offset-4 transition-colors hover:text-primary"
                  onClick={() => play('camera', { tutorial: true })}
                  data-arcade-replay
                >
                  Replay_tutorial
                </button>
              )}
            </Actions>
            {mode !== 'camera' && <PrivacyLine />}
          </Panel>
        )}

        <p className="sr-only" role="status" aria-live="polite" data-arcade-status>
          {announcement}
        </p>
        <p className="sr-only" role="status" aria-live="polite" data-arcade-warning-status>
          {warningLine}
        </p>
        <p className="sr-only" role="status" aria-live="polite" data-arcade-hand-status>
          {handLine}
        </p>
      </div>
    </div>
  );
}

function stepLine(copy: Copy, step: Step, hint: TutorialHint | null, hand: ShootingHand | null) {
  const count = step === 'done' ? '' : `Step ${copy.steps.indexOf(step) + 1} of ${copy.steps.length}. `;
  return `${hint ? `${copy.coaching[hint]}. ` : ''}${count}${instruction(copy, step, hand)}`;
}

/** The practice before the first camera round. Same spot as the frame warning, which takes over its text. */
function Coach({
  copy,
  oneHanded,
  tutorial,
  shootingHand,
  outOfFrame,
  charge,
}: {
  copy: Copy;
  oneHanded: boolean;
  tutorial: Tutorial;
  shootingHand: ShootingHand | null;
  outOfFrame: OutOfFrame | null;
  charge: number;
}) {
  const { steps } = copy;
  const { step, progress, hint } = tutorial;
  const warning = outOfFrame ? copy.warnings[outOfFrame] : null;
  const current = step === 'done' ? steps.length : steps.indexOf(step);
  const coaching = step !== 'done' && hint ? copy.coaching[hint] : '';
  const standsOut = Boolean(warning || coaching);
  const wrist = step === 'release' && (hint === 'fold' || hint === 'further' || hint === 'faster');

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true" data-arcade-coach={step}>
      {warning && <EdgeWarning edges={warning.edges} />}
      {charge > 0 && <PowerMeter charge={charge} />}
      {/* Out of the middle, where the raised ball is. On a phone: above the self-view, or beside it in landscape. */}
      <div
        className={`absolute inset-x-3 bottom-[calc(var(--hh-cam-h)+3rem)] sm:bottom-auto sm:right-auto sm:top-3 sm:w-80 xl:w-[26rem] ${LOW} group-data-[immersive]:landscape:w-80 flex items-center gap-2 p-2.5 sm:gap-2.5 xl:gap-4 xl:p-3 ${HUD} ${OVER_SIGN} ${standsOut ? '!border-primary' : ''}`}
        data-arcade-card
      >
        <StepArt step={step} oneHanded={oneHanded} wrist={wrist} mirrored={wrist && shootingHand === 'left'} />
        <div className="min-w-0 flex-1">
          <p className="text-[0.65rem] uppercase leading-tight tracking-widest">
            {step === 'done' ? 'Done' : `Step ${current + 1} of ${steps.length} · ${step}`}
          </p>
          {/* 2 lines, always: the card mustn't jump as hints come and go. */}
          <div className="mt-1 flex min-h-[2.5rem] flex-col justify-center xl:min-h-[2.75rem]">
            {warning ? (
              <div data-arcade-warning={outOfFrame}>
                <p className="font-bold leading-tight text-primary">{warning.action}</p>
                <p className="text-xs tracking-tight">{warning.reason}</p>
              </div>
            ) : (
              <p
                className={`text-balance text-sm font-bold leading-5 tracking-tight xl:text-base xl:leading-snug ${coaching ? 'text-primary' : ''}`}
                data-arcade-coach-text={coaching ? hint : step}
              >
                {coaching || instruction(copy, step, shootingHand)}
              </p>
            )}
          </div>
          <div className="mt-1.5 flex gap-1" data-arcade-coach-progress>
            {steps.map((name, i) => (
              <div key={name} className="h-1.5 flex-1 overflow-hidden bg-gray-500/40">
                <div
                  className="h-full origin-left bg-primary"
                  style={{
                    transform: `scaleX(${i === current ? Math.min(Math.max(progress, 0), 1) : Number(i < current)})`,
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Memoised: the progress next to it changes many times a second. Stills are the key pose. */
const StepArt = memo(function StepArt({
  step,
  oneHanded,
  wrist,
  mirrored,
}: {
  step: Step;
  oneHanded: boolean;
  /** Show the wrist folding, up close. */
  wrist: boolean;
  /** ...on the left hand. */
  mirrored: boolean;
}) {
  return (
    <svg
      className="w-12 shrink-0 text-primary sm:w-14 xl:w-24"
      viewBox="0 0 120 88"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <style>{ART_CSS}</style>
      {step === 'hand' && oneHanded && (
        <>
          {/* A hand in the phone's picture. Palm or back, so it could be either one. */}
          <path d="M41 3h38a7 7 0 0 1 7 7v68a7 7 0 0 1-7 7H41a7 7 0 0 1-7-7V10a7 7 0 0 1 7-7M55 11h10" />
          <g className="hh-show">
            <path d={RELEASE_ART.guide} transform="translate(30.5 16) scale(0.8)" strokeWidth="3.4" />
          </g>
        </>
      )}
      {step === 'hand' && !oneHanded && (
        <>
          {/* They take turns: either hand can be the one that stays up. The still has both up and an arrow. */}
          <g className="hh-lower-l">
            <path d={RELEASE_ART.guide} transform="translate(-4 0)" />
          </g>
          <g className="hh-lower-r">
            <path d={RELEASE_ART.guide} transform="matrix(-1 0 0 1 124 0)" />
          </g>
          <path className="hh-still" d="M60 8v24M54 14l6-6 6 6M54 26l6 6 6-6" />
        </>
      )}
      {step === 'hold' && (
        <>
          <circle cx="60" cy="38" r="20" strokeDasharray="4 6" />
          <path className="hh-squeeze-l" d={CUPPED} />
          <g className="hh-squeeze-r">
            <path d={CUPPED} transform="matrix(-1 0 0 1 120 0)" />
          </g>
        </>
      )}
      {step === 'lift' && (
        <>
          <path d={SHOT_ART.body} />
          <path className="hh-before" d={SHOT_ART.low} />
          <g className="hh-after">
            <path d={SHOT_ART.bent} />
            <path d={SHOT_ART.rightAngle} />
            <path d={SHOT_ART.up} />
          </g>
        </>
      )}
      {(step === 'release' || step === 'done') && !wrist && (
        <>
          <path d={SHOT_ART.body} />
          <path className="hh-before" d={SHOT_ART.bent} />
          <path className="hh-after" d={SHOT_ART.straight} />
        </>
      )}
      {wrist && (
        <g transform={mirrored ? 'matrix(-1 0 0 1 120 0)' : undefined}>
          {!oneHanded && <path d={RELEASE_ART.guide} transform="translate(-11 0)" />}
          {/* Hand up, then it folds: the same open hand, mirrored on to the shooting arm. Alone, it's centred. */}
          <g transform={oneHanded ? 'translate(-31 0)' : undefined}>
            <g className="hh-before">
              <path d={RELEASE_ART.guide} transform="matrix(-1 0 0 1 115 0)" />
            </g>
            <g className="hh-after">
              <path d={RELEASE_ART.folded} />
              <path d={RELEASE_ART.arrow} />
            </g>
          </g>
        </g>
      )}
    </svg>
  );
});

function Hud({ copy, state, callout }: { copy: Copy; state: GameState; callout: ShotResult | null }) {
  const { mode, phase, tip, outOfFrame, score, time, best, streak, multiplier, onFire, countdown, charge } = state;
  // One message at a time: getting back in frame, then the shot that just landed, then the tip.
  const warning = outOfFrame ? copy.warnings[outOfFrame] : null;
  // Not in the countdown: that would be the last practice shot.
  const result = warning || phase !== 'playing' ? null : callout;
  const hint = phase === 'playing' && tip && !warning && !callout ? copy.tips[tip] : '';

  return (
    <div className="pointer-events-none absolute inset-0 tabular-nums" data-arcade-hud>
      {warning && <EdgeWarning edges={warning.edges} />}

      <div className="absolute left-[var(--hh-l)] top-[var(--hh-t)] flex flex-col items-start gap-2">
        <dl className={`flex divide-x divide-gray-500/25 ${HUD}`}>
          <Stat label="Score" value={score} />
          <Stat label="Time" value={time} urgent={phase === 'playing' && time <= 10} />
          <Stat label="Best" value={best} />
        </dl>
        {streak > 0 && <Streak streak={streak} multiplier={multiplier} onFire={onFire} />}
      </div>

      {phase === 'countdown' && countdown > 0 && (
        <p
          key={countdown}
          className="absolute inset-0 flex items-center justify-center text-8xl sm:text-9xl font-bold text-primary [text-shadow:0_2px_24px_rgb(0_0_0/0.8)] animate-in fade-in zoom-in-150 duration-300 motion-reduce:animate-none"
          aria-hidden="true"
          data-arcade-countdown
        >
          {countdown}
        </p>
      )}

      {/*
        Clear of the hoop and the ball: raised hands hold it at the top, and the mouse picks it up at
        the bottom. A phone in landscape has no height to spare, so there they go to the left.
      */}
      <div
        className={`absolute inset-x-3 flex justify-center text-center group-data-[immersive]:landscape:justify-start ${mode === 'camera' ? `bottom-[calc(var(--hh-cam-h)+3rem)] sm:right-[calc(var(--hh-cam-w)+1.5rem)] sm:bottom-3 lg:left-[calc(var(--hh-cam-w)+1.5rem)] ${LOW}` : 'top-[6.25rem] md:top-3 group-data-[immersive]:left-[var(--hh-l)] group-data-[immersive]:right-[var(--hh-r)] group-data-[immersive]:top-[calc(var(--hh-t)+5.5rem)]'}`}
        aria-hidden="true"
        data-arcade-message
      >
        {warning && (
          <div className={`w-fit px-4 py-2 !border-primary ${HUD} ${OVER_SIGN}`} data-arcade-warning={outOfFrame}>
            <p className="text-lg sm:text-xl font-bold leading-tight text-primary">{warning.action}</p>
            <p className="text-xs sm:text-sm">{warning.reason}</p>
          </div>
        )}
        {result && <Callout key={result.id} copy={copy} shot={result} />}
        {hint && (
          <p
            key={hint}
            className={`h-fit px-2 sm:px-3 py-1.5 text-xs sm:text-sm animate-in fade-in fill-mode-both delay-300 motion-reduce:animate-none ${HUD} ${OVER_SIGN}`}
            data-arcade-hint
          >
            {hint}
          </p>
        )}
      </div>

      {charge > 0 && <PowerMeter charge={charge} />}
    </div>
  );
}

/**
 * How much power is loaded, from the elbows or from holding Space. It's up nearly all
 * the time a ball is held, so: off to the side, 1 colour, and it moves only with the player.
 * Full screen on a phone it fits between the score and the messages; in landscape, under the controls.
 */
function PowerMeter({ charge }: { charge: number }) {
  return (
    <div
      className={`absolute left-3 top-[38%] flex flex-col items-center gap-1.5 px-1.5 py-2 lg:left-[31%] lg:top-[34%] group-data-[immersive]:left-[var(--hh-l)] group-data-[immersive]:top-[30%] group-data-[immersive]:landscape:left-auto group-data-[immersive]:landscape:right-[var(--hh-r)] group-data-[immersive]:landscape:top-[calc(var(--hh-t)+3rem)] ${HUD}`}
      aria-hidden="true"
      data-arcade-charge
    >
      <div className="relative h-24 w-3 bg-gray-500/40 lg:h-36 group-data-[immersive]:landscape:h-16">
        <div
          className="h-full w-full origin-bottom bg-primary"
          style={{ transform: `scaleY(${Math.min(charge, 1)})` }}
          data-arcade-charge-fill
        />
        {/* Aim for this line. Dark edges keep it visible once the bar has passed it. */}
        <div
          className="absolute -inset-x-1 box-content h-1 translate-y-1/2 border-y border-black bg-white"
          style={{ bottom: `${CHARGE_SWEET * 100}%` }}
          data-arcade-charge-sweet
        />
      </div>
      <p className="text-[0.65rem] leading-none">Power</p>
    </div>
  );
}

/** 1 pip per basket until the ball catches fire, then a solid badge. The ball does the burning. */
function Streak({ streak, multiplier, onFire }: { streak: number; multiplier: number; onFire: boolean }) {
  if (onFire) {
    return (
      <p
        className="flex items-center gap-1.5 bg-primary px-2 py-1 text-xs font-bold text-black animate-in fade-in zoom-in-95 duration-300 motion-reduce:animate-none"
        data-arcade-streak={streak}
        data-arcade-fire
      >
        <Flame size={14} fill="currentColor" aria-hidden="true" />
        On fire x{multiplier}
        {/* On the narrowest phones it would run under the hand switch. */}
        <span className="font-normal max-[359px]:sr-only">· {streak} in a row</span>
      </p>
    );
  }
  return (
    <p className={`flex items-center gap-1.5 px-2 py-1.5 text-xs ${HUD}`} data-arcade-streak={streak}>
      <span className="sr-only">{streak} in a row</span>
      {Array.from({ length: FIRE_STREAK }, (_, i) => (
        <span
          key={i}
          className={`h-2.5 w-2.5 border border-primary ${i < streak ? 'bg-primary' : ''}`}
          aria-hidden="true"
        />
      ))}
      <Flame size={14} aria-hidden="true" />
    </p>
  );
}

function Callout({ copy, shot }: { copy: Copy; shot: ShotResult }) {
  const { points, bonus, form } = shot;
  const note = noteText(shot, copy);
  return (
    <div
      className={`h-fit px-3 py-1.5 animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none ${HUD} ${OVER_SIGN}`}
      data-arcade-callout={points ? 'make' : 'miss'}
    >
      <p className={points ? 'text-base sm:text-lg font-bold leading-tight text-primary' : 'text-sm leading-tight'}>
        {shotText(shot)}
      </p>
      {note && (
        <p className={`text-sm font-bold leading-tight ${bonus ? 'text-primary' : ''}`} data-arcade-form-note={bonus}>
          {note}
        </p>
      )}
      {form && (
        <ul className="mt-1 flex justify-center gap-2 text-[0.65rem] leading-none" data-arcade-form>
          {pointsOf(form).map(({ key, name }) => (
            <li key={key} className="flex items-center gap-1" data-arcade-form-point={key} data-ok={form[key]}>
              {/* Solid with a tick, or hollow with a cross: the shape says it without the colour. */}
              <span className={`border ${form[key] ? 'border-primary bg-primary text-black' : 'border-current'}`}>
                {form[key] ? <Check size={10} strokeWidth={4} /> : <X size={10} strokeWidth={3} />}
              </span>
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const EDGE_BAR: Record<Edge, { stage: string; small: string }> = {
  left: { stage: 'inset-y-0 left-0 w-2 sm:w-3', small: 'inset-y-0 left-0 w-1 sm:w-1.5' },
  right: { stage: 'inset-y-0 right-0 w-2 sm:w-3', small: 'inset-y-0 right-0 w-1 sm:w-1.5' },
  top: { stage: 'inset-x-0 top-0 h-2 sm:h-3', small: 'inset-x-0 top-0 h-1 sm:h-1.5' },
  bottom: { stage: 'inset-x-0 bottom-0 h-2 sm:h-3', small: 'inset-x-0 bottom-0 h-1 sm:h-1.5' },
};
const EDGE_GLOW: Record<Edge, string> = {
  left: 'inset-y-0 left-0 w-[12%] bg-gradient-to-r',
  right: 'inset-y-0 right-0 w-[12%] bg-gradient-to-l',
  top: 'inset-x-0 top-0 h-[8%] bg-gradient-to-b',
  bottom: 'inset-x-0 bottom-0 h-[8%] bg-gradient-to-t',
};

/**
 * Lights up the edges the hands are leaving past. Pale amber, because red vanishes
 * against the red cabinet. The bar holds steady; only the glow pulses.
 */
function EdgeWarning({ edges, small = false }: { edges: Edge[]; small?: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true" data-arcade-edges={edges.join(' ')}>
      {edges.map((edge) => (
        <div key={edge}>
          {!small && (
            <div
              className={`absolute from-primary to-transparent animate-pulse motion-reduce:animate-none ${EDGE_GLOW[edge]}`}
            />
          )}
          <div className={`absolute bg-primary ${EDGE_BAR[edge][small ? 'small' : 'stage']}`} />
        </div>
      ))}
    </div>
  );
}

function Stat({ label, value, urgent = false }: { label: string; value: number; urgent?: boolean }) {
  return (
    <div className="min-w-[3.25rem] px-2 py-1 sm:px-3">
      <dt className="text-[0.65rem] uppercase tracking-widest">{label}</dt>
      <dd
        className={`text-lg font-bold leading-tight ${urgent ? 'text-primary' : ''}`}
        data-arcade-stat={label.toLowerCase()}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Keeps Space and Enter on these buttons away from the engine's window listeners.
 * `below` gets a row of its own where the score leaves no room for it, and joins the others where there is.
 */
function GameControls({ below, children }: { below?: ReactNode; children: ReactNode }) {
  const heldRef = useRef(false);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    if (e.type === 'keydown') heldRef.current = true;
    if (heldRef.current) e.stopPropagation();
    if (e.type === 'keyup') heldRef.current = false;
  };
  return (
    <div
      className="absolute right-[var(--hh-r)] top-[var(--hh-t)] z-20 flex flex-col items-end gap-2 md:flex-row-reverse group-data-[immersive]:landscape:flex-row-reverse"
      onKeyDown={onKey}
      onKeyUp={onKey}
    >
      <div className="flex gap-2">{children}</div>
      {below}
    </div>
  );
}

interface IconButtonProps {
  label: string;
  name: string;
  onPress: () => void;
  /** Where focus goes after a mouse or touch press, so Space still shoots. Keyboard presses keep it here. */
  refocus?: RefObject<HTMLElement>;
  /** As wide as what's in it, and dark enough to read: for more than an icon. */
  wide?: boolean;
  children: ReactNode;
}

function IconButton({ label, name, onPress, refocus, wide = false, children }: IconButtonProps) {
  const onClick = (e: MouseEvent) => {
    onPress();
    if (e.detail > 0) refocus?.current?.focus({ preventScroll: true });
  };
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex h-10 ${wide ? `gap-2 px-2.5 ${OVER_SIGN}` : 'w-10'} items-center justify-center transition-colors hover:text-primary ${FOCUS} ${HUD}`}
      data-arcade-control={name}
    >
      {children}
    </button>
  );
}

/** Which hand shoots, and the way to change it. The word says it; the icon's thumb and the self-view agree. */
function HandSwitch({
  hand,
  onSwitch,
  refocus,
}: {
  hand: ShootingHand;
  onSwitch: Game['setShootingHand'];
  refocus: RefObject<HTMLElement>;
}) {
  const other = hand === 'left' ? 'right' : 'left';
  return (
    <IconButton
      label={`Shoots ${hand}. Switch to your ${other} hand`}
      onPress={() => onSwitch(other)}
      refocus={refocus}
      name="hand"
      wide
    >
      {/* Thumb on the left: a right hand, the way you see it in the self-view. */}
      <Hand size={18} className={`text-primary ${hand === 'left' ? '-scale-x-100' : ''}`} aria-hidden="true" />
      {/* As wide as "Right", so the button doesn't jump. */}
      <span className="min-w-[2.9rem] text-left leading-tight" data-arcade-shooting-hand={hand}>
        <span className="block text-[0.65rem] uppercase leading-tight tracking-widest">Shoots</span>
        <span className="block text-sm font-bold leading-tight">{capitalise(hand)}</span>
      </span>
      <ArrowLeftRight size={14} aria-hidden="true" />
    </IconButton>
  );
}

interface PanelProps {
  label: string;
  title?: string;
  body?: string;
  /** The self-view is showing: keep clear of it, above it on small screens and beside it on bigger ones. */
  aboveSelfView?: boolean;
  children?: ReactNode;
}

function Panel({ label, title, body, aboveSelfView = false, children }: PanelProps) {
  const id = useId();
  return (
    <div
      className={`absolute inset-0 z-10 flex overflow-y-auto overscroll-contain p-3 pt-16 sm:pt-3 group-data-[immersive]:pl-[var(--hh-l)] group-data-[immersive]:pr-[var(--hh-r)] group-data-[immersive]:pb-[var(--hh-b)] group-data-[immersive]:pt-[calc(var(--hh-t)+3.25rem)] group-data-[immersive]:landscape:pt-[var(--hh-t)] group-data-[immersive]:landscape:pr-[calc(var(--hh-r)+var(--hh-cam-h)*1.78+1.25rem)] ${aboveSelfView ? 'sm:pr-[calc(var(--hh-cam-w)+1.5rem)] xl:pr-3' : ''}`}
    >
      <div
        role="group"
        tabIndex={-1}
        aria-labelledby={id}
        className={`glass m-auto ${aboveSelfView ? 'mb-[calc(var(--hh-cam-h)+2.25rem)]' : 'mb-[10%]'} sm:mb-auto lg:mb-[12%] group-data-[immersive]:landscape:mb-auto group-data-[immersive]:landscape:py-3 w-full max-w-md rounded-xl px-5 py-5 text-center focus:outline-none animate-in fade-in duration-200 motion-reduce:animate-none`}
        data-arcade-panel
      >
        <div id={id}>
          <p className="terminal-label">{label}</p>
          {title && <h2 className="mt-2 text-lg font-bold tracking-tight text-heading">{title}</h2>}
        </div>
        {body && <p className="mt-2 text-sm leading-relaxed">{body}</p>}
        {children}
      </div>
    </div>
  );
}

const LEVELS = [
  { name: 'Standard', hint: 'Full size', junior: false },
  { name: 'Junior', hint: 'Easier, for kids', junior: true },
];

/** Standard or Junior. The machine behind the panel changes size as you pick. */
function LevelChoice({ junior, onChoose }: { junior: boolean; onChoose: Game['setJunior'] }) {
  const name = useId();
  const juniorRadioRef = useRef<HTMLInputElement>(null);

  // Picked before the page hydrated, or put back by the browser on reload: React didn't hear about it.
  useEffect(() => {
    if (juniorRadioRef.current?.checked && !junior) onChoose(true);
    // Only on mount: after that every change comes through `onChange`.
    // eslint-disable-next-line
  }, []);

  return (
    <fieldset className="mt-4 grid min-w-0 grid-cols-2 gap-2">
      <legend className="sr-only">Game mode</legend>
      {LEVELS.map((level) => {
        const on = level.junior === junior;
        return (
          <label key={level.name} className="relative block">
            {/* Invisible, but as big as the tile: it takes the clicks. */}
            <input
              ref={level.junior ? juniorRadioRef : undefined}
              type="radio"
              name={name}
              value={level.name.toLowerCase()}
              checked={on}
              onChange={() => onChoose(level.junior)}
              className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
              data-arcade-level={level.name.toLowerCase()}
            />
            <span
              className={`flex h-full min-h-[2.75rem] flex-col items-center justify-center rounded-md border px-1 py-1.5 transition-colors motion-reduce:transition-none peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-black ${on ? 'border-primary bg-[rgb(216_145_33/0.15)]' : 'border-slate-500 peer-hover:bg-[rgb(216_145_33/0.06)]'}`}
            >
              <span className={`flex items-center gap-1.5 text-sm font-bold leading-tight ${on ? 'text-primary' : ''}`}>
                {/* Ticked or empty: the shape says it without the colour. */}
                <span
                  className={`h-3.5 w-3.5 border ${on ? 'border-primary bg-primary text-black' : 'border-current'}`}
                  aria-hidden="true"
                >
                  {on && <Check size={12} strokeWidth={4} />}
                </span>
                {level.name}
              </span>
              <span className="text-xs leading-tight tracking-tight">{level.hint}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return (
    <div className="mt-4 flex flex-col gap-3 group-data-[immersive]:landscape:mt-3 group-data-[immersive]:landscape:flex-row group-data-[immersive]:landscape:flex-wrap group-data-[immersive]:landscape:justify-center">
      {children}
    </div>
  );
}

function PrivacyLine() {
  return <p className="mt-4 text-xs leading-relaxed group-data-[immersive]:landscape:mt-3">{PRIVACY}</p>;
}

interface PlayButtonProps {
  mode: InputMode;
  primary?: boolean;
  onPlay: Game['start'];
  children?: ReactNode;
}

function PlayButton({ mode, primary = false, onPlay, children }: PlayButtonProps) {
  return (
    <button
      type="button"
      className={`${primary ? 'btn-primary' : 'btn-secondary'} rounded-md`}
      onClick={() => onPlay(mode)}
      data-arcade-play={mode}
    >
      {children ??
        (mode === 'camera' ? (
          'Play_with_camera'
        ) : (
          <>
            <span className="[@media(pointer:coarse)]:hidden">Play_with_mouse</span>
            <span className="hidden [@media(pointer:coarse)]:inline">Play_with_touch</span>
          </>
        ))}
    </button>
  );
}
