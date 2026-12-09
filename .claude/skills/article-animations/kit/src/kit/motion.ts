// Timing helpers. Every scene is a pure function of t (seconds since the figure started).
export const FPS = 30;
export const LEAD = 0.25; // settle after the last beat
export const HOLD = 3.2; // final state on screen; its midpoint is the poster frame
export const FADE = 0.4; // fade to paper, so the loop seam is invisible (every figure starts on bare paper)

export const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const c01 = (k: number) => Math.min(Math.max(k, 0), 1);
export const easeOut = (k: number) => 1 - Math.pow(1 - c01(k), 3);
export const easeInOut = (k: number) => {
  k = c01(k);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
};
/** 0→1 eased over `d` seconds starting at `a`. The workhorse for "appears at". */
export const k01 = (t: number, a: number, d = 0.33) => easeOut((t - a) / d);

/** Camera keyframes [t, x, y, zoom]; eased between keys. */
export const camAt = (cam: number[][], t: number) => {
  if (t <= cam[0][0]) return cam[0];
  for (let i = 0; i < cam.length - 1; i++) {
    const a = cam[i], b = cam[i + 1];
    if (t < b[0]) {
      const k = easeInOut((t - a[0]) / (b[0] - a[0]));
      return [t, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    }
  }
  return cam[cam.length - 1];
};

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** When the last thing in a data-driven scene finishes moving. Custom figures set `play` instead. */
export const lastBeat = (s: Any): number => {
  let end = 0.5;
  const bump = (v: number) => (end = Math.max(end, v));
  const walk = (o: Any, parent = '') => {
    if (Array.isArray(o)) return o.forEach((x) => walk(x, parent));
    if (!o || typeof o !== 'object') return;
    if (parent === 'counters') return bump(o.at + o.dur);
    if (parent === 'packets') return bump(o.e + 0.2);
    if (parent === 'lines' && typeof o.at === 'number') return bump(o.at + (o.text?.length ?? 0) / (s.cps ?? 38) + 0.1);
    if (parent === 'cam') return bump(o[0]);
    for (const [k, v] of Object.entries(o)) {
      if (['at', 'groupAt', 'lockAt', 'failAt', 'warnAt'].includes(k) && typeof v === 'number') bump(v + 0.6);
      else if (typeof v === 'object') walk(v, k);
    }
  };
  walk(s);
  for (const x of s.titles ?? []) bump(x[0] + 0.6);
  return end;
};

/** Loop layout for a figure: play, settle, hold (poster), fade. */
export const loopTiming = (play: number, speed = 1) => {
  const playEnd = play / speed + LEAD;
  return {playEnd, posterAt: playEnd + HOLD / 2, fadeAt: playEnd + HOLD, total: playEnd + HOLD + FADE};
};
