---
name: article-animations
description: Make the silent looping figures (and dark/light cover image) for a chienda.com blog post, the way /agent-drift was done. Diagrams that draw themselves, code that types in, traces that build and lock, charts that plot, rendered with Remotion in light and dark, wired in with LoopVideo. Use when a post needs animated figures, GIF-like diagrams, "Shopify engineering blog" style visuals, a generated cover, or when re-rendering or restyling existing post figures.
---

# Article animations

Silent figures that play when they scroll into view, loop, and hold on a finished frame. That frame is also the poster, so readers with reduced motion or no JS still see the whole figure. Every figure ships in a light and a dark version. The reference is `/agent-drift` (`src/content/post/agent-drift.mdx`).

What's here:

| Path | What |
|---|---|
| `kit/` | Remotion project template: theme (light + dark palettes), scenes, loop timing, an example article |
| `kit/src/article.json` | The figures, as data. The example covers every scene kind |
| `kit/src/custom.tsx` | Bespoke scenes for one article (example: `Steps`) |
| `scripts/anim.mjs` | `init` / `render` / `publish` |
| `reference/scenes.md` | Every field of every scene kind |
| `reference/from-longform.md` | Cutting loops out of an existing long-form Remotion video (how agent-drift's were made) |
| `articles/<slug>/` | Saved figure sources per post, so they can be re-rendered later |

## Plan the figures first

A figure earns a loop when the *change* is the point: a request travelling, a value drifting, a trace locking. If the idea is a static comparison, a plain image is better.

- **One idea per figure, 3–8 s of motion.** The hold and fade are added for you (3.2 s hold, 0.4 s fade). A figure that needs 20 s is two figures.
- **The final frame must stand on its own.** It's the poster, the reduced-motion view and what `alt` describes. Anything that only happens mid-loop (a packet in flight) needs a lasting trace too: a state change, a badge, a note.
- **Write for a 680 px column.** The 1920x1080 canvas shows at about a third of its size on desktop, and a fifth or less on a phone. Anything the reader must read is 28 px or more on the canvas (titles are 56). Smaller labels (20 px minimum) are texture: ticks, file names, sub-lines. Keep it to about 12 words besides the title; the prose and `alt` carry the detail.
- **Packet labels: 16 characters or fewer.** A chip wider than the gap between two nodes covers the node it's heading to.
- Put the figure right after the paragraph that makes its point, and say in the text what the reader should notice.

## Workflow

Run from the repo root. Workspaces live in `.context/anim/<slug>/` (`.context/` is in `.gitignore`). The slug is the post's URL slug.

1. **Init:** `node .claude/skills/article-animations/scripts/anim.mjs init <slug>`
   - Copies the kit and seeds it with the example article, or restores `articles/<slug>/` if this post has saved figures.
   - Installs Remotion once into `.context/anim/_deps`, about 1 GB with its headless browser. Check `df -h` first; this Mac runs tight. To reuse an existing install of the same versions, set `ANIM_NODE_MODULES=/path/to/node_modules`.
2. **Write the figures** in `.context/anim/<slug>/src/article.json`. Use the four data scenes (`diagram`, `code`, `trace`, `chart`; see `reference/scenes.md`) or `{"kind": "custom", "name": "…"}` with an explicit `"play"`. The `alt` text goes in the same JSON.
3. **Preview:** `(cd .context/anim/<slug> && npx remotion studio src/index.ts)` to scrub interactively. For a single frame without the studio: `npx remotion still src/index.ts <id>-dark out/check.png --frame=60 --scale=0.5`.
4. **Draft:** `anim.mjs render <slug> --draft` renders at 960x540, fast. Open `.context/anim/<slug>/out/sheet.jpg` (every poster, light | dark) and look at it. Pass figure ids to re-render just those.
5. **Final:** `anim.mjs render <slug>` renders at 1600x900, CRF 24, with `+faststart` and stripped metadata, plus posters and the covers. Aim for under 400 KB per loop; the script warns above that. agent-drift's are 130–300 KB.
6. **Publish:** `anim.mjs publish <slug>`
   - Copies the files to `public/videos/<slug>/<id>[-dark].mp4` and `src/assets/images/<slug>/<id>[-dark].jpg` (plus `cover.jpg` / `cover-dark.jpg`).
   - Saves the sources to `articles/<slug>/`.
   - Prints the MDX: frontmatter `image` / `imageDark`, the imports, and one `<LoopVideo>` per figure.
7. **Wire it in:** paste the MDX. Keep the generated `srcDark` / `posterDark` pairs together. `LoopVideo` rules are in the `site-ui` skill: never add `autoplay`, keep the Pause button.
8. **Verify:**
   - Run `pnpm build`.
   - Open the post with `pnpm dev`. Check each figure in light and dark, toggle the theme while one plays, and turn on reduced motion (it should show the poster).
   - Run `git checkout -- .astro/` afterwards.
9. **Commit:** follow the protocol in `CLAUDE.md`. Stage the mp4s, jpgs, MDX and `.claude/skills/article-animations/articles/<slug>/` by name, then get both reviewers.

## Writing scenes

- Everything is a pure function of `t`, the seconds since the figure started. Use `k01(t, at, dur)` for "fades and slides in at `at`". Never use state or `Math.random()`.
- **Colours only from `P`** (`kit/src/kit/theme.ts`). Each composition calls `setTheme()` before rendering, so one tree serves both themes. A hardcoded hex will look wrong in one of them.
- **Inline markup in any text:** `**strong**`, `==warn==`, `++ok++`, `^^highlighter^^`. Tones for chips, states, notes and outputs are `ink | accent | ok | warn | ghost`.
- **Figures start on bare paper and end on bare paper.** The heading fades in at t=0 and the loop fades out at the end, which hides the seam. Don't put anything visible at t=0.
- **Custom scenes** go in `src/custom.tsx`. Build them from the kit parts (`Heading`, `Notes`, `Chip`, `Rich`) and give the figure `"play"`.
- **A new palette token** goes in both `LIGHT` and `DARK`. In the kit's own `theme.ts` it applies to every future article.

## Dark versions: what we learned on agent-drift

- **Dark has its own palette:** a warm near-black paper (`#1B1D1B`), cards a step lighter, and ink and text in pale greens. The accent lime stays the same.
- **Warn needs a lighter coral in dark mode** (`#E08A6E`), because the light theme's rust disappears on black.
- **The highlighter changes shape.** In light it's a low marker stroke (`markStop 55%`). In dark it becomes a full lime block with dark text (`markText`); the half-stroke looked muddy.
- **Translucent fills drop by roughly half.** The chart band is 0.35 in light and 0.16 in dark, and code highlights drop the same way. Otherwise they glare.
- **Always check `sheet.jpg` before publishing.** One of these problems is obvious once you see it, and invisible in the JSON.

## Gotchas

- **Scale must give whole pixels.** Use `0.8333333333333334` for 1920 → 1600; `0.8333` gives 899.99 px and Remotion refuses it.
- **Never ship audio.** The script passes `--muted`, and `LoopVideo` expects a silent file.
- **The brew `ffmpeg` has no `drawtext`**, so put text in the scene, not in ffmpeg.
- **Strip metadata** (`-map_metadata -1 -fflags +bitexact`). The repo is public, and stripping also keeps re-renders byte-stable.
- **Both covers ship in the post hero** (`dark:hidden` / `hidden dark:block`), but OG and social images use `image` (light) only.
- **Keep `HOLD` and `FADE` in sync.** `scripts/anim.mjs` takes its poster offset from them, so if you change them in `kit/src/kit/motion.ts`, change them there too.
- **Don't commit the workspace.** `.context/` is ignored, so it never gets committed; the sources in `articles/<slug>/` are what make figures reproducible.
