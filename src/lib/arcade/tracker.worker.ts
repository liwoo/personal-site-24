/**
 * Hand and arm tracking off the main thread, so a slow detection never drops a
 * rendered frame. Camera frames come in as ImageBitmaps; 21 landmarks per hand go
 * out, plus shoulders, elbows and wrists. The rest of the pose model's points, the
 * face included, never leave this file. The bitmap is closed straight away, and
 * nothing here stores or sends an image.
 *
 * MediaPipe is pinned to 0.10.35 on purpose: 1.x posts usage metrics to Google
 * with no opt-out, which would break what the page tells visitors.
 */
import { HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import loaderUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import wasmUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import type { ArmFrame, ArmPair } from './arms';
import type { HandFrame } from './gesture';

export type ToWorker =
  /** `count`: how many hands to look for. Looking for a second one that isn't there is the slowest thing it does. */
  { type: 'load'; hands: string; pose: string; count: 1 | 2 } | { type: 'frame'; bitmap: ImageBitmap; t: number };
export type FromWorker =
  | { type: 'ready' }
  | { type: 'error'; message: string }
  | { type: 'result'; t: number; hands: HandFrame[]; ms: number }
  /** Follows its `result`, but not for every frame. Null when there's nobody in view. */
  | { type: 'arms'; t: number; arms: ArmPair | null };

const post = (message: FromWorker) => self.postMessage(message);
type Delegate = 'GPU' | 'CPU';
let landmarker: HandLandmarker | null = null;
let delegate: Delegate = 'GPU';
let modelUrl = '';
let count = 2;
let pose: PoseLandmarker | null = null;
let posedAt = -Infinity;
/** Typical time one pose takes, ms. */
let poseMs = 0;
/** Frames that wait for the pose. The first one with a person in it compiles shaders, better before the round than in it. */
let warmups = 4;
/** Slower than this, ms, and a flick slips between two looks. */
const TOO_SLOW = 80;
/** The latest detection times: slow ones in a row on the GPU, then all of them on the CPU. */
let times: number[] = [];
/** The GPU's landmarker and typical time, kept while the CPU has its try-out. */
let gpu: { landmarker: HandLandmarker; ms: number } | null = null;
let settled = false;

/**
 * MediaPipe throws its wasm factory away after every use, and importing the
 * loader again is a no-op, so a second landmarker needs it put back.
 */
async function runtime() {
  const wasmLoaderPath = new URL(loaderUrl, self.location.href).href;
  const loader = await import(/* @vite-ignore */ wasmLoaderPath);
  Object.assign(self, { ModuleFactory: loader.default });
  return { wasmLoaderPath, wasmBinaryPath: new URL(wasmUrl, self.location.href).href };
}

async function create(on: Delegate) {
  return HandLandmarker.createFromOptions(await runtime(), {
    baseOptions: { modelAssetPath: modelUrl, delegate: on },
    runningMode: 'VIDEO',
    numHands: count,
    // Loose tracking: a flick smears the hand, and a guess beats a dropout.
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.35,
    minTrackingConfidence: 0.35,
  });
}

async function loadPose(modelAssetPath: string) {
  pose = await PoseLandmarker.createFromOptions(await runtime(), {
    baseOptions: { modelAssetPath, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
  });
}

/** Elbows move slower than fingers, so they get every other look, and never over a fifth of the time. */
function findArms(bitmap: ImageBitmap, t: number) {
  if (!pose || t - posedAt < Math.max(60, poseMs * 5)) return;
  const began = performance.now();
  const { landmarks, worldLandmarks } = pose.detectForVideo(bitmap, t);
  const took = performance.now() - began;
  if (!warmups) poseMs += (took - poseMs) * 0.2;
  posedAt = t;
  if (warmups) warmups = landmarks.length ? 0 : warmups - 1;
  const [image] = landmarks;
  const [world] = worldLandmarks;
  const face = Math.max(...[0, 2, 5].map((i) => image?.[i].visibility ?? 0));
  const arm = (...at: [number, number, number]): ArmFrame => {
    const pick = (from: typeof image) => at.map((i) => ({ x: from[i].x, y: from[i].y, z: from[i].z }));
    const [shoulder, elbow, wrist] = at.map((i) => image[i].visibility ?? 0);
    return {
      image: pick(image) as ArmFrame['image'],
      world: pick(world) as ArmFrame['world'],
      // Shown nothing but hands, the model imagines the rest. Real elbows come with a face.
      sure: Math.min(shoulder, elbow, face),
      wrist,
    };
  };
  post({ type: 'arms', t, arms: image && world ? [arm(11, 13, 15), arm(12, 14, 16)] : null });
}

const typical = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1];

/**
 * On a weak GPU the renderer starves the tracker, and the CPU may have room to spare.
 * On a hot or busy computer it hasn't, and is slower still. So the CPU gets one try-out,
 * and the faster of the two stays.
 */
async function reconsider(ms: number) {
  if (settled || !landmarker) return;
  times.push(ms);
  if (!gpu) {
    if (ms <= TOO_SLOW) times = [];
    if (times.length < 12) return;
    gpu = { landmarker, ms: typical(times) };
    times = [];
    try {
      landmarker = await create('CPU');
    } catch {
      settled = true;
    }
    return;
  }
  if (times.length < 10) return;
  settled = true;
  // The first looks are warm-up. A near tie goes to the GPU, which runs cooler.
  const keepCpu = typical(times.slice(2)) < gpu.ms * 0.8;
  (keepCpu ? gpu.landmarker : landmarker).close();
  if (!keepCpu) landmarker = gpu.landmarker;
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'load') {
    modelUrl = data.hands;
    count = data.count;
    try {
      landmarker = await create('GPU').catch(() => {
        delegate = 'CPU';
        settled = true;
        return create('CPU');
      });
      // Without it the wrist alone shoots, so it's no reason to stop.
      await loadPose(data.pose).catch(() => undefined);
      post({ type: 'ready' });
    } catch (error) {
      post({ type: 'error', message: String(error) });
    }
    return;
  }
  let hands: HandFrame[] = [];
  const began = performance.now();
  try {
    const result = landmarker?.detectForVideo(data.bitmap, data.t);
    hands = (result?.landmarks ?? []).map((image, i) => ({
      t: data.t,
      image: image.map(({ x, y, z }) => ({ x, y, z })),
      world: result!.worldLandmarks[i].map(({ x, y, z }) => ({ x, y, z })),
      // Our frames aren't mirrored, so the label is the player's real hand. Checked
      // against photos: swapping it, as older docs suggest, turns the hand inside out.
      side: result!.handedness[i][0].categoryName === 'Left' ? 'left' : 'right',
    }));
  } catch (error) {
    post({ type: 'error', message: String(error) });
  }
  const ms = performance.now() - began;
  const answer = () => post({ type: 'result', t: data.t, hands, ms });
  // Hands first: the arms can catch up while the game is already using these.
  const early = !warmups || !pose;
  if (early) answer();
  try {
    findArms(data.bitmap, data.t);
  } catch {
    pose = null;
  } finally {
    data.bitmap.close();
    if (!early) answer();
  }
  await reconsider(ms);
};
