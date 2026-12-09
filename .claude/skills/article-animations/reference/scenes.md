# Scene reference

Each figure in `article.json` has this shape:

```json
{"id": "kebab-id", "alt": "what the final frame shows", "scene": {...}, "play": 6.0, "speed": 1.25}
```

- `play` is optional. It's the seconds of motion before the hold. By default it's the scene's last beat (`lastBeat()` in `kit/src/kit/motion.ts`). Custom scenes must set it.
- `speed` is optional, and plays the whole figure faster. `1.25`–`1.35` tightened two of agent-drift's figures.

The canvas is 1920x1080, with a 96 px side margin. The heading takes the top 200 px. Times are in seconds.

## Shared fields (every kind)

| Field | |
|---|---|
| `kicker`, `title` | The heading at the top left. `title` takes inline markup. Leave the title out to drop the heading. |
| `titles` | `[[at, kicker, title], …]` swaps the heading mid-figure. |
| `notes` | `[{at, to?, text, x?=96, y?=940, w?=1300, tone?}]`: pull-quote lines with a left rule. |

Inline markup: `**strong**` `==warn==` `++ok++` `^^highlighter^^`. Tones: `ink | accent | ok | warn | ghost`.

## `diagram`

Boxes, edges and travelling packets. Nodes can change state over time.

| Field | |
|---|---|
| `nodes` | `[{id, x, y, w, h, title, sub?, icon?, at, dark?, dashed?, big?, hot?, tone?}]`. `icon` is a small mono label above the title, e.g. `"postgres"`. `dark` makes a solid ink node (the protagonist). `tone` sets the border: `ok` or `warn`. |
| `edges` | `[{a, b, at, dashed?, label?, warnAt?}]`. The line draws over 0.5 s from `a` to `b`, between the box edges that face each other. `warnAt` turns it to the warn colour. |
| `packets` | `[{a, b, s, e, label, tone?}]`. A chip travels from `a` to `b` between `s` and `e` (about 0.9 s reads well). Keep labels to 16 characters or fewer. |
| `states` | `[{node, at, title?, sub?, badge?, tone?, hot?}]`. From `at` on, overrides the node's text and border. `badge` is a chip on its top-right corner. The latest state wins. |
| `counters` | `[{x, y, label, from, to, at, dur}]`. A number box that counts up. |
| `cam` | `[[t, x, y, zoom], …]` camera keys, eased. `[t, 960, 600, 1]` is the neutral view. |

Layout that works: three nodes 360–380 wide and 130 high, at x = 150 / 780 / 1420 and y = 420. Add a second row at y = 700.

## `code`

Panes that type themselves in.

| Field | |
|---|---|
| `panes` | `[{x, y?=190, w, h?=700, at?=0, file, tag?, fontSize?=27, cps?=38, lines, hl?, outputs?}]` |
| `panes[].lines` | `[{at, text}]`. Each line types at `cps` characters per second. Syntax colouring is a light Python/JS tokenizer. |
| `panes[].hl` | `[{at, to?, from, until, tone?}]`. Highlights 0-based lines `from` through `until`, in `ok` or `warn`. |
| `panes[].outputs` | `[{at, text, tone?}]`. A run-output strip that appears at the bottom of the pane. |
| `side` | `[{at, to?, y, text, tone?}]`. Notes in the right column, starting at `sideX` (default 1300). |
| `caption` | A small mono line at the bottom. |

For two panes side by side, use `x: 96, w: 840` and `x: 984, w: 840`.

## `trace`

A span waterfall. It builds, can fail, gets grouped and locked, and can reject a tamper attempt.

| Field | |
|---|---|
| `header` | A mono line under the heading, e.g. a trace id. |
| `totalMs` | The scale of the time axis. Any unit works (agent-drift used ms, the harness sprint used days). |
| `ticks`, `tickLabels` | Optional axis ticks in `totalMs` units, with their labels. The default is quarters labelled `<n>ms`. |
| `rows` | `[{name, depth, start, dur, label, at, failAt?, failLabel?}]`. Depth 0 is the root (ink); children are green and turn rust at `failAt`. Rows are 92 px apart, so fit 6 or fewer. |
| `groupAt` | Draws a box around the rows. |
| `lockAt`, `lockLabel?` | The box turns ink and a padlock and chip appear (default chip: `write once · read many`). |
| `tamper` | `{row, at, label, rejected}`. The row shows `label` at `at`, then a warn chip `rejected` 0.9 s later. |

## `chart`

A line of points, a "normal" band and a flag marking the change.

| Field | |
|---|---|
| `xMin`, `xMax`, `yMin`, `yMax` | Data range. The plot area is x 220–1700 and y 300–860. |
| `xTicks`, `yTicks`, `xFmt?` | Tick values. `xFmt` is a template like `"wk {}"`. |
| `yLabel` | A mono label above the plot. |
| `points` | `[{x, y, at, tone?}]`. Points pop in at `at`, and the line follows them. |
| `band` | `{lo, hi, at}`. A shaded "normal range". |
| `flag` | `{x, at, text}`. A dashed warn line with a chip. |

## `custom`

`{"kind": "custom", "name": "Steps", ...anything}`. `name` is a key of `CUSTOM` in `src/custom.tsx`, and the component receives `{s, t}`. Set `play` on the figure.

## Cover

`article.json` → `cover: {kicker, title, line?, size?=170, lineTop?=620}`. It renders `cover` and `cover-dark` stills at 1600x900. Keep the title to about 2 words at 170 px. For longer titles, lower `size` and push `lineTop` down.
