#!/usr/bin/env node
// Article figure pipeline for chienda.com. See ../SKILL.md.
//
//   node .claude/skills/article-animations/scripts/anim.mjs init    <slug>
//   node .claude/skills/article-animations/scripts/anim.mjs render  <slug> [figure-id ...] [--draft] [--no-cover]
//   node .claude/skills/article-animations/scripts/anim.mjs publish <slug>
//
// init     creates the render workspace .context/anim/<slug>/ (.context/ is in .gitignore) from the kit, restoring
//          saved sources from articles/<slug>/ when they exist. Dependencies are installed once into
//          .context/anim/_deps and symlinked; set ANIM_NODE_MODULES=/path/to/node_modules to reuse an install.
// render   renders light + dark loops (1600x900, silent H.264, faststart, metadata stripped), posters,
//          the cover stills, and out/sheet.jpg (every poster, light | dark) to eyeball before publishing.
//          --draft renders at 960x540, fast and rough, for checking timing.
// publish  copies the final renders into public/videos/<slug>/ and src/assets/images/<slug>/, saves the
//          figure sources to articles/<slug>/, and prints the MDX to paste into the post.

import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], {cwd: SKILL, encoding: 'utf8'}).trim();
const KIT = path.join(SKILL, 'kit');
const ANIM = path.join(ROOT, '.context', 'anim');
const HOLD = 3.2, FADE = 0.4; // keep in sync with kit/src/kit/motion.ts
const POSTER_FROM_END = FADE + HOLD / 2;
const MAX_KB = 400;

const [cmd, slug, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--')));
const only = rest.filter((a) => !a.startsWith('--'));
const die = (msg) => {
  console.error(`anim: ${msg}`);
  process.exit(1);
};
if (!cmd || !slug) die('usage: anim.mjs <init|render|publish> <slug> [figure-id ...] [--draft] [--no-cover]');
if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) die(`slug must be kebab-case: ${slug}`);

const WS = path.join(ANIM, slug);
const OUT = path.join(WS, 'out');
const SAVED = path.join(SKILL, 'articles', slug);
const run = (bin, args, opts = {}) => {
  const r = spawnSync(bin, args, {stdio: ['ignore', 'inherit', 'inherit'], ...opts});
  if (r.status !== 0) die(`${bin} ${args.slice(0, 3).join(' ')} … failed (exit ${r.status})`);
};
// Figure ids become file names and JS import names, so: lowercase kebab-case, starting with a letter.
const article = () => {
  const a = JSON.parse(fs.readFileSync(path.join(WS, 'src', 'article.json'), 'utf8'));
  for (const f of a.figures ?? []) if (!/^[a-z][a-z0-9-]*$/.test(f.id ?? '') || f.id.endsWith('-dark')) die(`bad figure id "${f.id}": use kebab-case starting with a letter, not ending in -dark`);
  return a;
};
const duration = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], {encoding: 'utf8'}).trim());
const kb = (f) => Math.round(fs.statSync(f).size / 1024);
const camel = (id) => id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

function init() {
  fs.mkdirSync(ANIM, {recursive: true});
  if (fs.existsSync(WS)) console.log(`workspace exists, leaving sources alone: ${path.relative(ROOT, WS)}`);
  else {
    fs.cpSync(KIT, WS, {recursive: true, filter: (src) => !src.includes(`${path.sep}node_modules`)});
    if (fs.existsSync(SAVED)) {
      fs.cpSync(SAVED, path.join(WS, 'src'), {recursive: true});
      console.log(`restored saved sources from ${path.relative(ROOT, SAVED)}`);
    } else {
      const a = article();
      a.slug = slug;
      fs.writeFileSync(path.join(WS, 'src', 'article.json'), JSON.stringify(a, null, 2) + '\n');
      console.log('new workspace seeded with the example article; replace src/article.json with your figures');
    }
  }
  let nm = process.env.ANIM_NODE_MODULES;
  if (!nm) {
    const deps = path.join(ANIM, '_deps');
    nm = path.join(deps, 'node_modules');
    const want = fs.readFileSync(path.join(KIT, 'package.json'), 'utf8');
    const have = fs.existsSync(path.join(deps, 'package.json')) ? fs.readFileSync(path.join(deps, 'package.json'), 'utf8') : '';
    if (!fs.existsSync(path.join(nm, 'remotion')) || want !== have) {
      fs.mkdirSync(deps, {recursive: true});
      fs.writeFileSync(path.join(deps, 'package.json'), want);
      console.log('installing Remotion into .context/anim/_deps (one-off, ~1 GB with the headless browser)…');
      run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], {cwd: deps});
    }
  }
  if (!fs.existsSync(path.join(nm, 'remotion'))) die(`no remotion in ${nm}`);
  const link = path.join(WS, 'node_modules');
  if (fs.existsSync(link) || fs.lstatSync(link, {throwIfNoEntry: false})) fs.rmSync(link, {recursive: false, force: true});
  fs.symlinkSync(nm, link);
  console.log(`ready: ${path.relative(ROOT, WS)}\n  edit src/article.json (+ src/custom.tsx), preview with: (cd ${path.relative(ROOT, WS)} && npx remotion studio src/index.ts)`);
}

function render() {
  if (!fs.existsSync(path.join(WS, 'node_modules'))) die(`run init ${slug} first`);
  const a = article();
  const ids = only.length ? only : a.figures.map((f) => f.id);
  for (const id of ids) if (!a.figures.some((f) => f.id === id)) die(`no figure "${id}" in article.json`);
  const draft = flags.has('--draft');
  const scale = draft ? '0.5' : '0.8333333333333334';
  fs.mkdirSync(path.join(OUT, 'raw'), {recursive: true});
  const npx = (args) => run('npx', ['remotion', ...args, `--scale=${scale}`, '--log=error'], {cwd: WS});
  for (const id of ids) {
    for (const comp of [id, `${id}-dark`]) {
      const raw = path.join(OUT, 'raw', `${comp}.mp4`);
      const mp4 = path.join(OUT, `${comp}.mp4`);
      console.log(`render ${comp}${draft ? ' (draft)' : ''}`);
      npx(['render', 'src/index.ts', comp, raw, '--muted', `--crf=${draft ? 30 : 24}`, `--x264-preset=${draft ? 'veryfast' : 'slow'}`, '--concurrency=6']);
      // faststart so it starts before fully downloaded; strip metadata (public repo, deterministic bytes)
      run('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-c', 'copy', '-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact', mp4]);
      const at = Math.max(0, duration(mp4) - POSTER_FROM_END).toFixed(2);
      run('ffmpeg', ['-v', 'error', '-y', '-ss', at, '-i', mp4, '-frames:v', '1', '-q:v', '3', '-map_metadata', '-1', path.join(OUT, `${comp}.jpg`)]);
      fs.rmSync(raw);
    }
  }
  const covers = a.cover && !flags.has('--no-cover') && !only.length ? ['cover', 'cover-dark'] : [];
  for (const c of covers) {
    const png = path.join(OUT, 'raw', `${c}.png`);
    console.log(`still ${c}`);
    npx(['still', 'src/index.ts', c, png]);
    run('ffmpeg', ['-v', 'error', '-y', '-i', png, '-q:v', '3', '-map_metadata', '-1', path.join(OUT, `${c}.jpg`)]);
    fs.rmSync(png);
  }
  // Contact sheet: one row per figure, light | dark.
  const rows = [...ids, ...(covers.length ? ['cover'] : [])];
  const inputs = rows.flatMap((r) => ['-i', path.join(OUT, `${r}.jpg`), '-i', path.join(OUT, `${r}-dark.jpg`)]);
  const parts = rows.map((_, i) => `[${2 * i}]scale=800:-2[a${i}];[${2 * i + 1}]scale=800:-2[b${i}];[a${i}][b${i}]hstack[r${i}]`);
  const stack = rows.length > 1 ? `;${rows.map((_, i) => `[r${i}]`).join('')}vstack=inputs=${rows.length}[out]` : ';[r0]null[out]';
  run('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', parts.join(';') + stack, '-map', '[out]', '-q:v', '4', path.join(OUT, 'sheet.jpg')]);
  console.log('');
  for (const id of ids)
    for (const comp of [id, `${id}-dark`]) {
      const f = path.join(OUT, `${comp}.mp4`);
      const size = kb(f);
      console.log(`  ${comp.padEnd(34)} ${duration(f).toFixed(1).padStart(5)}s ${String(size).padStart(5)} KB${size > MAX_KB ? `  ⚠ over ${MAX_KB} KB: shorten the hold-free part or simplify motion` : ''}`);
    }
  console.log(`\nlook at ${path.relative(ROOT, path.join(OUT, 'sheet.jpg'))} before publishing${draft ? ' (draft: re-render without --draft for the real files)' : ''}`);
}

function publish() {
  const a = article();
  const need = a.figures.flatMap((f) => [`${f.id}.mp4`, `${f.id}-dark.mp4`, `${f.id}.jpg`, `${f.id}-dark.jpg`]);
  const missing = need.filter((f) => !fs.existsSync(path.join(OUT, f)));
  if (missing.length) die(`render first, missing: ${missing.join(', ')}`);
  for (const f of a.figures) {
    const w = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width', '-of', 'csv=p=0', path.join(OUT, `${f.id}.mp4`)], {encoding: 'utf8'}).trim();
    if (w !== '1600') die(`${f.id}.mp4 is ${w}px wide; that's a --draft render. Re-render without --draft.`);
  }
  const vids = path.join(ROOT, 'public', 'videos', slug);
  const imgs = path.join(ROOT, 'src', 'assets', 'images', slug);
  fs.mkdirSync(vids, {recursive: true});
  fs.mkdirSync(imgs, {recursive: true});
  for (const f of a.figures)
    for (const v of [f.id, `${f.id}-dark`]) {
      fs.copyFileSync(path.join(OUT, `${v}.mp4`), path.join(vids, `${v}.mp4`));
      fs.copyFileSync(path.join(OUT, `${v}.jpg`), path.join(imgs, `${v}.jpg`));
    }
  const cover = a.cover && fs.existsSync(path.join(OUT, 'cover.jpg')) && fs.existsSync(path.join(OUT, 'cover-dark.jpg'));
  if (cover) for (const c of ['cover', 'cover-dark']) fs.copyFileSync(path.join(OUT, `${c}.jpg`), path.join(imgs, `${c}.jpg`));
  fs.mkdirSync(SAVED, {recursive: true});
  for (const f of ['article.json', 'custom.tsx']) fs.copyFileSync(path.join(WS, 'src', f), path.join(SAVED, f));

  const attr = (s) => (s.includes('"') ? `{${JSON.stringify(s)}}` : `"${s}"`);
  const fm = cover ? `image: ~/assets/images/${slug}/cover.jpg\nimageDark: ~/assets/images/${slug}/cover-dark.jpg\n` : '';
  const imports = [
    "import LoopVideo from '~/components/common/LoopVideo.astro';",
    ...a.figures.flatMap((f) => [
      `import ${camel(f.id)} from '~/assets/images/${slug}/${f.id}.jpg';`,
      `import ${camel(f.id)}Dark from '~/assets/images/${slug}/${f.id}-dark.jpg';`,
    ]),
  ].join('\n');
  const tags = a.figures
    .map((f) => `<LoopVideo\n  src="/videos/${slug}/${f.id}.mp4"\n  poster={${camel(f.id)}}\n  srcDark="/videos/${slug}/${f.id}-dark.mp4"\n  posterDark={${camel(f.id)}Dark}\n  alt=${attr(f.alt)}\n/>`)
    .join('\n\n');
  console.log(`copied ${a.figures.length * 2} loops to public/videos/${slug}/, posters${cover ? ' and covers' : ''} to src/assets/images/${slug}/`);
  console.log(`saved sources to ${path.relative(ROOT, SAVED)}/ (commit them, so the figures can be re-rendered later)\n`);
  if (fm) console.log(`--- frontmatter ---\n${fm}`);
  console.log(`--- after the frontmatter ---\n${imports}\n\n--- each figure, where it belongs in the text ---\n${tags}\n`);
}

const COMMANDS = {init, render, publish};
if (!Object.hasOwn(COMMANDS, cmd)) die(`unknown command: ${cmd}`);
COMMANDS[cmd]();
