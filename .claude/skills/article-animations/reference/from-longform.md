# Cutting loops from an existing long-form video

agent-drift's figures weren't authored from scratch. They were cut from the scenes of a long-form YouTube edit, a Remotion project built with the `talk-video-pipeline` / `evidence-explainer` skills, whose scenes are data with absolute `at` times, like this kit's. Use this approach when a post accompanies a video that already has the right diagrams.

## The problem

The long-form scenes are paced for a voiceover. A 27-second diagram might have 6 s of motion and 21 s of the camera waiting on narration. Exporting a stretch of the video as a GIF also picks up the progress bar, act labels, captions and audio.

## The technique: time remap

Render the scene component on its own, without the long-form chrome, and drive it with a remapped clock:

1. **Collect the motion windows** from the scene data. Every `at` / `groupAt` / `lockAt` / `failAt` gets `[v, v + 0.6]`. Packets get `[s, e + 0.2]`, counters `[at, at + dur]`, and typed lines `[at, at + len / 38]`. Merge the windows where they overlap.
2. **Play the windows at 1x, and squeeze each idle gap** between them to at most `MAX_IDLE = 0.6 s`.
3. **Cut at `holdAt`.** The default is the scene's end; set it earlier when the tail is narration-only. Optionally apply `speed`.
4. **Add the same tail as this kit:** `LEAD 0.25` + `HOLD 3.2` (poster at its midpoint) + `FADE 0.4` to paper.

```ts
// loop time (tau) → scene time (t): a piecewise-linear map built from the merged windows
let tau = 0, cur = s.from;
for (const [a, b] of merged) {
  if (a >= end) break;
  if (a > cur) { const len = Math.min(a - cur, MAX_IDLE); segs.push({tau0: tau, t0: cur, t1: a, rate: (a - cur) / len}); tau += len; cur = a; }
  const bb = Math.min(b, end);
  if (bb > cur) { segs.push({tau0: tau, t0: cur, t1: bb, rate: 1}); tau += bb - cur; cur = bb; }
}
const map = (y: number) => { const x = y * speed; if (x >= tau) return holdAt;
  const g = [...segs].reverse().find((g) => x >= g.tau0) ?? segs[0]; return Math.min(g.t1, g.t0 + (x - g.tau0) * g.rate); };
```

## Per-loop overrides that agent-drift needed

- **`kicker`:** the long-form act label ("Act 2") makes no sense in a post, so replace it with "Lock the trail".
- **`notes`:** replace voiceover-timed notes with one closing line, timed to land before the hold.
- **`moments: false`:** drop the long-form pop-up toasts when they collide with the scene (one covered the chart's flag).
- **`holdAt`:** end on the most telling state, not the scene's last frame.

## Theming the source

The long-form component had colours inlined, so before it could render dark:

- Every colour moved into a `LIGHT` palette.
- The same palette object was mutated by `setTheme()`. That's the pattern `kit/src/kit/theme.ts` uses.
- The `TONE` / `COL` constants became functions, so they read the palette at render time instead of at import time.

If you port another long-form project, do the same, then reuse the `DARK` values from the kit.

The working files for agent-drift weren't committed: they live in a `.context/` workspace and depend on the long-form project's `longform.json`. The rendered outputs are in `public/videos/agent-drift/` and `src/assets/images/agent-drift/`.
