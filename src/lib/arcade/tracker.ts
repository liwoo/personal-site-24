/** Owns the webcam and the tracking worker, and draws the mirrored self-view. */
import type { ArmPair } from './arms';
import type { HandFrame } from './gesture';
import type { FromWorker, ToWorker } from './tracker.worker';
import type { CameraError } from './types';

const HAND_MODEL = '/arcade/hand_landmarker.task';
const POSE_MODEL = '/arcade/pose_landmarker_lite.task';

const BONES = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [0, 17],
];

/** ms without an answer from the tracker: in the middle of a round, and for its very first frame. */
const STALLED = 2000;
const STALLED_FIRST = 12_000;

/** ms between looks: while hands move, and while they hold still or nobody's there. */
const LOOK = 24;
const LOOK_CALM = 56;
/** Hands moving slower than this, in frame widths a second, for this many ms are holding still. */
const STILL = 0.35;
const CALM_AFTER = 350;

export class CameraFailure extends Error {
  constructor(readonly reason: CameraError) {
    super(reason);
  }
}

export class HandTracker {
  private stream: MediaStream | null = null;
  private lock: WakeLockSentinel | null = null;
  private worker: Worker | null = null;
  private readonly video = document.createElement('video');
  private frame = 0;
  private busy = false;
  /** When the frame being looked at was sent, and whether this worker has found hands and arms yet. */
  private sentAt = 0;
  private detected = false;
  private posed = false;
  private reviving = false;
  private revived = 0;
  private stopped = false;
  private paused = false;
  /** When a hand last moved. */
  private stirred = 0;
  private lastTime = -1;
  private shown = -1;
  private hands: HandFrame[] = [];
  private arms: ArmPair | null = null;

  /** The hand that shoots, one of those last passed to `onHands`. It stands out in the self-view. */
  shooter: HandFrame | null = null;

  /** How long the last detection took, ms. */
  latency = 0;
  /** Width / height of the camera image. */
  aspect = 4 / 3;

  constructor(
    private readonly preview: HTMLCanvasElement,
    private readonly onHands: (hands: HandFrame[], t: number) => void,
    private readonly onArms: (arms: ArmPair | null, t: number) => void,
    private readonly onLost: () => void,
    private readonly count: 1 | 2 = 2
  ) {}

  /** Asks for the camera and loads the model side by side. Throws CameraFailure. */
  async start() {
    try {
      await Promise.all([this.openCamera(), this.loadWorker()]);
    } catch (error) {
      this.stop();
      throw error instanceof CameraFailure ? error : new CameraFailure('failed');
    }
    if (this.stopped) return;
    this.loop();
  }

  private async openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraFailure('unsupported');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });
    } catch (error) {
      const name = (error as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraFailure('denied');
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraFailure('missing');
      throw new CameraFailure('failed');
    }
    // The visitor may have quit while the permission prompt was up.
    if (this.stopped) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = stream;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => !this.stopped && this.onLost());
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = stream;
    await this.video.play();
    void this.stayAwake();
  }

  /** Nobody touches the screen while they shoot, and it would dim and lock halfway through. */
  private async stayAwake() {
    try {
      const lock = await navigator.wakeLock?.request('screen');
      if (this.stopped) void lock?.release();
      else this.lock = lock ?? null;
    } catch {
      // Low battery, or not allowed. The game still works.
    }
  }

  /**
   * A detection that never comes back would freeze the hands for good. It happens
   * when the GPU is overloaded or reset, so start again with a fresh worker.
   */
  private revive(now: number) {
    // The first detection compiles shaders, which can honestly take a while.
    if (this.reviving || now - this.sentAt < (this.detected && this.posed ? STALLED : STALLED_FIRST)) return;
    this.worker?.terminate();
    if (this.revived++ >= 3) return this.onLost();
    this.reviving = true;
    this.detected = this.posed = false;
    this.loadWorker().then(
      () => (this.reviving = this.busy = false),
      () => !this.stopped && this.onLost()
    );
  }

  private loadWorker() {
    return new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' });
      this.worker = worker;
      const fail = () => reject(new CameraFailure('failed'));
      const timeout = setTimeout(fail, 60_000);
      worker.onerror = fail;
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'ready') {
          clearTimeout(timeout);
          resolve();
        } else if (data.type === 'error') {
          clearTimeout(timeout);
          fail();
        } else if (data.type === 'arms') {
          if (this.stopped) return;
          if (this.paused) return;
          this.arms = data.arms;
          this.posed ||= !!data.arms;
          this.onArms(data.arms, data.t);
        } else {
          this.busy = false;
          this.detected = true;
          this.latency = data.ms;
          if (this.stopped || this.paused) return;
          this.notice(data.hands, data.t);
          this.hands = data.hands;
          this.onHands(data.hands, data.t);
        }
      };
      const full = (path: string) => new URL(path, location.href).href;
      const message: ToWorker = { type: 'load', hands: full(HAND_MODEL), pose: full(POSE_MODEL), count: this.count };
      worker.postMessage(message);
    });
  }

  /** Remembers when a hand last moved, or came or went. */
  private notice(hands: HandFrame[], t: number) {
    const was = this.hands;
    const moved =
      hands.length !== was.length ||
      hands.some(({ image }, i) => {
        const seconds = Math.max(0.01, (t - was[i].t) / 1000);
        // Wrist, index knuckle and middle fingertip: a carry, a turn or a fold shows in one of them.
        return [0, 5, 12].some(
          (k) => Math.hypot(image[k].x - was[i].image[k].x, image[k].y - was[i].image[k].y) / seconds > STILL
        );
      });
    if (moved) this.stirred = t;
  }

  /** Keeps the camera and the self-view, but stops looking for anyone. */
  pause(on: boolean) {
    this.paused = on;
    if (on) {
      this.hands = [];
      this.arms = null;
    }
  }

  private loop = () => {
    if (this.stopped) return;
    this.frame = requestAnimationFrame(this.loop);
    const { video } = this;
    if (this.busy) this.revive(performance.now());
    if (video.readyState < 2) return;
    // Drawn for every camera frame, not per detection: the first ones can take
    // seconds, and that's exactly when people are checking whether they're in shot.
    if (video.currentTime !== this.shown) {
      this.shown = video.currentTime;
      this.draw();
    }
    // Looking is the hottest thing the game does, so it's only done as often as it helps.
    if (this.paused || this.busy || this.reviving || this.shown === this.lastTime) return;
    const now = performance.now();
    if (now - this.sentAt < (now - this.stirred > CALM_AFTER ? LOOK_CALM : LOOK)) return;
    this.lastTime = this.shown;
    this.busy = true;
    const t = (this.sentAt = performance.now());
    createImageBitmap(video).then(
      (bitmap) => {
        if (this.stopped || !this.worker) return bitmap.close();
        const message: ToWorker = { type: 'frame', bitmap, t };
        this.worker.postMessage(message, [bitmap]);
      },
      () => (this.busy = false)
    );
  };

  private draw() {
    const { preview, video } = this;
    const ctx = preview.getContext('2d');
    if (!ctx || !video.videoWidth) return;
    // Turning a phone turns its picture too.
    const aspect = video.videoWidth / video.videoHeight;
    if (aspect !== this.aspect || !preview.style.aspectRatio) {
      this.aspect = aspect;
      preview.style.aspectRatio = String(aspect);
    }
    const dpr = Math.min(2, devicePixelRatio || 1);
    const width = Math.round((preview.clientWidth || 160) * dpr);
    const height = Math.round((preview.clientHeight || 120) * dpr);
    if (preview.width !== width || preview.height !== height) {
      preview.width = width;
      preview.height = height;
    }
    // Cover the box, mirrored.
    const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
    const w = video.videoWidth * scale;
    const h = video.videoHeight * scale;
    ctx.setTransform(-1, 0, 0, 1, width, 0);
    ctx.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
    for (const arm of this.arms ?? []) this.drawArm(ctx, arm, { width, height, w, h, dpr });
    for (const hand of this.hands) this.drawBones(ctx, hand, { width, height, w, h, dpr });
  }

  /** Shows the player whether their elbows are in the picture. */
  private drawArm(
    ctx: CanvasRenderingContext2D,
    { image, sure }: ArmPair[number],
    { width, height, w, h, dpr }: Record<'width' | 'height' | 'w' | 'h' | 'dpr', number>
  ) {
    if (sure < 0.5) return;
    ctx.lineWidth = 3 * dpr;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgb(216 145 33 / 0.75)';
    ctx.beginPath();
    for (const { x, y } of image) ctx.lineTo((width - w) / 2 + x * w, (height - h) / 2 + y * h);
    ctx.stroke();
  }

  private drawBones(
    ctx: CanvasRenderingContext2D,
    hand: HandFrame,
    { width, height, w, h, dpr }: Record<'width' | 'height' | 'w' | 'h' | 'dpr', number>
  ) {
    const px = (i: number) => (width - w) / 2 + hand.image[i].x * w;
    const py = (i: number) => (height - h) / 2 + hand.image[i].y * h;
    const shoots = hand === this.shooter;
    const bones = () => {
      ctx.beginPath();
      for (const chain of BONES) chain.forEach((i, n) => (n ? ctx.lineTo(px(i), py(i)) : ctx.moveTo(px(i), py(i))));
      ctx.stroke();
    };
    ctx.lineJoin = ctx.lineCap = 'round';
    if (shoots) {
      ctx.lineWidth = 6 * dpr;
      ctx.strokeStyle = 'rgb(216 145 33)';
      bones();
    }
    ctx.lineWidth = 1.6 * dpr;
    ctx.strokeStyle = shoots ? 'rgb(0 0 0 / 0.85)' : 'rgb(255 219 163 / 0.9)';
    bones();
    if (shoots) return;
    ctx.fillStyle = 'rgb(216 145 33)';
    for (let i = 0; i < 21; i++) {
      ctx.beginPath();
      ctx.arc(px(i), py(i), 2.2 * dpr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.frame);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    void this.lock?.release();
    this.lock = null;
    this.video.pause();
    this.video.srcObject = null;
    this.worker?.terminate();
    this.worker = null;
    this.preview.getContext('2d')?.clearRect(0, 0, this.preview.width, this.preview.height);
  }
}
