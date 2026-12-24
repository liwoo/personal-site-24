/** Every surface is generated at load: no texture downloads, no font downloads. */
import * as THREE from 'three/webgpu';

type Ctx = CanvasRenderingContext2D;

export function canvasOf(width: number, height: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d', { willReadFrequently: false })!];
}

function toTexture(canvas: HTMLCanvasElement, srgb: boolean, repeat = false): THREE.CanvasTexture {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.anisotropy = 8;
  if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

/** Deterministic hash, so the cabinet looks the same on every visit. */
function hash(x: number, y: number, z = 0): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function random(seed: number) {
  let n = 0;
  return () => hash(seed, n++, 17);
}

/** Smooth value noise in space, 0..1. */
export function noise3(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  const row = (b: number, c: number) => {
    const from = hash(i, b, c);
    return from + (hash(i + 1, b, c) - from) * u;
  };
  const face = (c: number) => {
    const from = row(j, c);
    return from + (row(j + 1, c) - from) * v;
  };
  const from = face(k);
  return from + (face(k + 1) - from) * w;
}

/* ── Block lettering ─────────────────────────────────────────────────────── */

/** Letters as strokes on a 4 x 6 grid, so the signage needs no font. */
const GLYPHS: Record<string, number[][]> = {
  A: [
    [0, 6, 0, 1, 1, 0, 3, 0, 4, 1, 4, 6],
    [0, 3.6, 4, 3.6],
  ],
  C: [[4, 1, 3, 0, 1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5]],
  D: [[0, 0, 2.8, 0, 4, 1.2, 4, 4.8, 2.8, 6, 0, 6, 0, 0]],
  E: [
    [4, 0, 0, 0, 0, 6, 4, 6],
    [0, 3, 3, 3],
  ],
  H: [
    [0, 0, 0, 6],
    [4, 0, 4, 6],
    [0, 3, 4, 3],
  ],
  I: [[2, 0, 2, 6]],
  L: [[0, 0, 0, 6, 4, 6]],
  M: [[0, 6, 0, 0, 2, 2.6, 4, 0, 4, 6]],
  N: [[0, 6, 0, 0, 4, 6, 4, 0]],
  O: [[1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0]],
  R: [
    [0, 6, 0, 0, 3, 0, 4, 1, 4, 2.4, 3, 3.3, 0, 3.3],
    [2.2, 3.3, 4, 6],
  ],
  S: [[4, 1, 3, 0, 1, 0, 0, 1, 0, 2, 1, 3, 3, 3, 4, 4, 4, 5, 3, 6, 1, 6, 0, 5]],
  T: [
    [0, 0, 4, 0],
    [2, 0, 2, 6],
  ],
  U: [[0, 0, 0, 5, 1, 6, 3, 6, 4, 5, 4, 0]],
  W: [[0, 0, 1.3, 6, 3, 1, 4.7, 6, 6, 0]],
};

/** Pen advance in grid units. */
const advance = (c: string) => ({ ' ': 3, I: 3.2, W: 7.9 })[c] ?? 5.9;

export function letteringWidth(text: string, size: number): number {
  return [...text].reduce((w, c) => w + advance(c), -1.9) * (size / 6);
}

function strokeText(ctx: Ctx, text: string, x: number, y: number, size: number) {
  const u = size / 6;
  let cx = x;
  for (const char of text) {
    const shift = char === 'I' ? -1.35 : 0;
    for (const path of GLYPHS[char] ?? []) {
      ctx.beginPath();
      for (let i = 0; i < path.length; i += 2) {
        const px = cx + (path[i] + shift) * u;
        const py = y + path[i + 1] * u;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      if (path.length > 6 && path[0] === path[path.length - 2] && path[1] === path[path.length - 1]) ctx.closePath();
      ctx.stroke();
    }
    cx += advance(char) * u;
  }
}

/** Chrome-to-fire arcade lettering with a dark outline and drop shadow. */
export function lettering(ctx: Ctx, text: string, cx: number, y: number, size: number, skew = -0.14) {
  const width = letteringWidth(text, size);
  ctx.save();
  ctx.translate(cx, y);
  ctx.transform(1, 0, skew, 1, -skew * size * 0.5, 0);
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 3;
  ctx.lineCap = 'butt';
  const layers: [string | CanvasGradient, number, number][] = [];
  const fire = ctx.createLinearGradient(0, -size * 0.1, 0, size * 1.1);
  fire.addColorStop(0, '#fffbe2');
  fire.addColorStop(0.3, '#ffd75a');
  fire.addColorStop(0.5, '#ff8a14');
  fire.addColorStop(0.53, '#7c1204');
  fire.addColorStop(0.62, '#e2330b');
  fire.addColorStop(1, '#ffc04a');
  layers.push(
    ['rgba(0,0,0,0.75)', 0.46, 0.09],
    ['#0a0504', 0.42, 0],
    ['#f5ead2', 0.31, 0],
    ['#160705', 0.25, 0],
    [fire, 0.19, 0]
  );
  for (const [style, weight, drop] of layers) {
    ctx.strokeStyle = style;
    ctx.lineWidth = size * weight;
    strokeText(ctx, text, -width / 2 + drop * size, drop * size, size);
  }
  ctx.restore();
}

/* ── Basketball ──────────────────────────────────────────────────────────── */

/** Signed-ish distance to the nearest seam on the unit sphere. */
function seam(x: number, y: number): number {
  const oval = Math.abs(Math.abs(x) - (0.56 + 0.2 * y * y));
  return Math.min(Math.abs(x), Math.abs(y), oval * 1.05);
}

/** Distance to the closest pebble centre, in cells. */
function pebble(x: number, y: number, z: number, scale: number): number {
  const px = x * scale;
  const py = y * scale;
  const pz = z * scale;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const iz = Math.floor(pz);
  let best = 9;
  for (let a = -1; a <= 1; a++) {
    for (let b = -1; b <= 1; b++) {
      for (let c = -1; c <= 1; c++) {
        const cx = ix + a;
        const cy = iy + b;
        const cz = iz + c;
        const dx = cx + 0.2 + hash(cx, cy, cz) * 0.6 - px;
        const dy = cy + 0.2 + hash(cy, cz, cx) * 0.6 - py;
        const dz = cz + 0.2 + hash(cz, cx, cy) * 0.6 - pz;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
    }
  }
  return Math.sqrt(best);
}

export interface BallMaps {
  color: THREE.Texture;
  normal: THREE.Texture;
  rough: THREE.Texture;
}

/** Black rubber ball with pebbling, recessed silver seams and an amber wordmark. */
export async function ballMaps(size: number): Promise<BallMaps> {
  const w = size;
  const h = size / 2;
  const [colorCanvas, cc] = canvasOf(w, h);
  cc.fillStyle = '#0e0e10';
  cc.fillRect(0, 0, w, h);
  const mark = (u: number) => {
    cc.save();
    cc.translate(w * u, h * 0.4);
    cc.lineJoin = 'round';
    cc.strokeStyle = '#e8a126';
    cc.lineWidth = h * 0.02;
    const s = h * 0.085;
    strokeText(cc, 'LIWU', -letteringWidth('LIWU', s) / 2, -s / 2, s);
    cc.restore();
  };
  // SphereGeometry puts +x at u = 0.5 and +z at 0.25.
  for (const u of [0.32, 0.82]) mark(u);

  const color = cc.getImageData(0, 0, w, h);
  const height = new Float32Array(w * h);
  const rough = new ImageData(w, h);
  for (let j = 0; j < h; j++) {
    // Give the page a breath every few rows; this is the slowest part of the build.
    if (j % 64 === 63) await new Promise((r) => setTimeout(r));
    const theta = ((j + 0.5) / h) * Math.PI;
    const sy = Math.sin(theta);
    const y = Math.cos(theta);
    for (let i = 0; i < w; i++) {
      const phi = ((i + 0.5) / w) * Math.PI * 2;
      const x = -Math.cos(phi) * sy;
      const z = Math.sin(phi) * sy;
      const s = seam(x, y);
      const groove = 1 - Math.min(1, Math.max(0, (s - 0.014) / 0.016));
      const bump = Math.max(0, 1 - pebble(x, y, z, 34) * 1.7);
      const k = j * w + i;
      height[k] = bump * (1 - groove) * 0.55 - groove * groove * (3 - 2 * groove) * 1.5;
      const inked = color.data[k * 4] > 60 ? 1 : 0;
      const p = k * 4;
      if (groove > 0.35) {
        const m = Math.min(1, (groove - 0.35) / 0.3);
        color.data[p] += (176 - color.data[p]) * m;
        color.data[p + 1] += (178 - color.data[p + 1]) * m;
        color.data[p + 2] += (182 - color.data[p + 2]) * m;
      } else {
        // Scuffed tops, dusty valleys.
        const wear = 1 + bump * 0.35 + (hash(i >> 3, j >> 3, 5) - 0.5) * 0.12;
        for (let c = 0; c < 3; c++) color.data[p + c] = Math.min(255, color.data[p + c] * wear);
      }
      const r = groove > 0.35 ? 0.42 : inked ? 0.5 : 0.66 - bump * 0.2;
      rough.data[p] = 255;
      rough.data[p + 1] = r * 255;
      rough.data[p + 2] = 0;
      rough.data[p + 3] = 255;
    }
  }
  cc.putImageData(color, 0, 0);

  const normal = new ImageData(w, h);
  for (let j = 0; j < h; j++) {
    // Columns bunch up towards the poles, so the same step covers less ground.
    const stretch = 1 / Math.max(0.12, Math.sin(((j + 0.5) / h) * Math.PI));
    const up = Math.max(0, j - 1) * w;
    const down = Math.min(h - 1, j + 1) * w;
    for (let i = 0; i < w; i++) {
      const dx = (height[j * w + ((i + 1) % w)] - height[j * w + ((i + w - 1) % w)]) * stretch;
      const dy = height[up + i] - height[down + i];
      const n = 1 / Math.hypot(dx * 1.4, dy * 1.4, 1);
      const p = (j * w + i) * 4;
      normal.data[p] = (-dx * 1.4 * n * 0.5 + 0.5) * 255;
      normal.data[p + 1] = (-dy * 1.4 * n * 0.5 + 0.5) * 255;
      normal.data[p + 2] = (n * 0.5 + 0.5) * 255;
      normal.data[p + 3] = 255;
    }
  }
  const [normalCanvas, nc] = canvasOf(w, h);
  nc.putImageData(normal, 0, 0);
  const [roughCanvas, rc] = canvasOf(w, h);
  rc.putImageData(rough, 0, 0);
  const maps = {
    color: toTexture(colorCanvas, true),
    normal: toTexture(normalCanvas, false),
    rough: toTexture(roughCanvas, false),
  };
  for (const map of Object.values(maps)) map.wrapS = THREE.RepeatWrapping;
  return maps;
}

/* ── Tiling surfaces ─────────────────────────────────────────────────────── */

/** Tileable value noise, `octaves` deep, 0..1. */
function tileNoise(size: number, cells: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    for (let j = 0; j < size; j++) {
      const v = (j / size) * n;
      const j0 = Math.floor(v);
      const fy = v - j0;
      const sy = fy * fy * (3 - 2 * fy);
      for (let i = 0; i < size; i++) {
        const u = (i / size) * n;
        const i0 = Math.floor(u);
        const fx = u - i0;
        const sx = fx * fx * (3 - 2 * fx);
        const a = hash(i0 % n, j0 % n, seed + o);
        const b = hash((i0 + 1) % n, j0 % n, seed + o);
        const c = hash(i0 % n, (j0 + 1) % n, seed + o);
        const d = hash((i0 + 1) % n, (j0 + 1) % n, seed + o);
        out[j * size + i] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amp;
    amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function normalFrom(height: Float32Array, size: number, strength: number): THREE.Texture {
  const [canvas, ctx] = canvasOf(size, size);
  const image = ctx.createImageData(size, size);
  const at = (i: number, j: number) => height[((j + size) % size) * size + ((i + size) % size)];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const dx = (at(i + 1, j) - at(i - 1, j)) * strength;
      const dy = (at(i, j - 1) - at(i, j + 1)) * strength;
      const n = 1 / Math.hypot(dx, dy, 1);
      const p = (j * size + i) * 4;
      image.data[p] = (-dx * n * 0.5 + 0.5) * 255;
      image.data[p + 1] = (-dy * n * 0.5 + 0.5) * 255;
      image.data[p + 2] = (n * 0.5 + 0.5) * 255;
      image.data[p + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return toTexture(canvas, false, true);
}

/** Orange-peel texture of powder-coated steel. */
export function powderCoat(): THREE.Texture {
  return normalFrom(tileNoise(256, 48, 2, 3), 256, 1.6);
}

/** Polished concrete: roughness blotches in green, tint in the colour map. */
export function concrete(): { color: THREE.Texture; rough: THREE.Texture; normal: THREE.Texture } {
  const size = 512;
  const broad = tileNoise(size, 4, 6, 11);
  const fine = tileNoise(size, 64, 2, 23);
  const [colorCanvas, cc] = canvasOf(size, size);
  const [roughCanvas, rc] = canvasOf(size, size);
  const color = cc.createImageData(size, size);
  const rough = rc.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 34 + broad[i] * 44 + (fine[i] - 0.5) * 16;
    const p = i * 4;
    color.data.set([v * 0.98, v * 0.96, v, 255], p);
    const r = 0.12 + broad[i] * 0.42 + (fine[i] - 0.5) * 0.12;
    rough.data.set([255, Math.min(255, r * 255), 0, 255], p);
  }
  cc.putImageData(color, 0, 0);
  rc.putImageData(rough, 0, 0);
  return {
    color: toTexture(colorCanvas, true, true),
    rough: toTexture(roughCanvas, false, true),
    normal: normalFrom(fine, size, 0.5),
  };
}

/** Knitted fabric for the wristbands. */
export function knit(): THREE.Texture {
  const size = 128;
  const height = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i / size) * 16;
      const v = (j / size) * 16 + Math.abs((u % 1) - 0.5) * 0.9;
      height[j * size + i] = Math.abs(Math.sin(u * Math.PI)) * 0.6 + Math.abs(Math.sin(v * Math.PI)) * 0.6;
    }
  }
  return normalFrom(height, size, 1.8);
}

/** The shooting sleeve, unrolled: black with a seam and a pair of amber lines down the outside. */
export function sleeveArt(): THREE.Texture {
  const [canvas, ctx] = canvasOf(256, 64);
  ctx.fillStyle = '#101114';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#d98a1a';
  ctx.fillRect(58, 0, 7, 64);
  ctx.fillRect(69, 0, 3, 64);
  ctx.fillStyle = '#08090a';
  ctx.fillRect(190, 0, 2, 64);
  return toTexture(canvas, true, true);
}

/* ── Printed artwork ─────────────────────────────────────────────────────── */

/** One licking tongue of flame: wide base, S-curved body, tip that curls over. */
function tongue(ctx: Ctx, x: number, base: number, w: number, tall: number, lean: number) {
  const tx = x + lean * w;
  const ty = base - tall;
  ctx.beginPath();
  ctx.moveTo(x - w, base + tall * 0.2);
  ctx.bezierCurveTo(x - w * 1.05, base - tall * 0.3, x - w * 0.1 - lean * w * 0.5, base - tall * 0.5, tx, ty);
  ctx.bezierCurveTo(
    tx + w * 0.12,
    ty + tall * 0.3,
    x + w * 0.35 + lean * w * 0.2,
    base - tall * 0.45,
    x + w * 0.5,
    base - tall * 0.24
  );
  ctx.bezierCurveTo(x + w * 0.62, base - tall * 0.14, x + w, base - tall * 0.05, x + w, base + tall * 0.2);
  ctx.fill();
}

/** Airbrushed fire: layers of tongues from deep red to a pale core. */
function flames(ctx: Ctx, w: number, base: number, tall: number, seed: number) {
  const r = random(seed);
  const layers: [string, string, number, number][] = [
    ['rgba(96,4,2,0)', 'rgba(150,14,4,0.95)', 1, 0.16],
    ['rgba(214,40,6,0)', 'rgba(236,66,8,0.95)', 0.8, 0.13],
    ['rgba(255,120,12,0)', 'rgba(255,150,24,0.95)', 0.56, 0.1],
    ['rgba(255,214,90,0)', 'rgba(255,226,120,0.9)', 0.32, 0.075],
  ];
  for (const [tip, body, height, width] of layers) {
    const fill = ctx.createLinearGradient(0, base - tall * height, 0, base);
    fill.addColorStop(0, tip);
    fill.addColorStop(0.3, body);
    fill.addColorStop(1, body);
    ctx.fillStyle = fill;
    const count = Math.round(1.5 / width);
    for (let i = 0; i <= count; i++) {
      const x = ((i + (r() - 0.5) * 0.8) / count) * w;
      tongue(ctx, x, base, w * width * (0.55 + r() * 0.5), tall * height * (0.5 + r() * 0.5), (r() - 0.35) * 1.5);
    }
  }
}

function burst(ctx: Ctx, w: number, h: number, cx: number, cy: number, rays: number, style: string) {
  ctx.fillStyle = style;
  const reach = Math.hypot(w, h);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const b = a + (Math.PI / rays) * 0.9;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
    ctx.lineTo(cx + Math.cos(b) * reach, cy + Math.sin(b) * reach);
    ctx.fill();
  }
}

function halftone(
  ctx: Ctx,
  w: number,
  h: number,
  step: number,
  style: string,
  density: (x: number, y: number) => number
) {
  ctx.fillStyle = style;
  for (let j = 0; j * step < h + step; j++) {
    for (let i = 0; i * step < w + step; i++) {
      const x = (i + (j % 2) * 0.5) * step;
      const y = j * step;
      const r = Math.min(1, Math.max(0, density(x / w, y / h))) * step * 0.62;
      if (r < 0.4) continue;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function printedBall(ctx: Ctx, x: number, y: number, r: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.35);
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#ffb24d');
  g.addColorStop(0.55, '#e8640f');
  g.addColorStop(1, '#6d1c03');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = r * 0.055;
  ctx.strokeStyle = '#1b0703';
  ctx.stroke();
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(-r, 0);
  ctx.quadraticCurveTo(0, r * 0.22, r, 0);
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 0.18, 0, 0, r);
  ctx.moveTo(-r * 0.72, -r);
  ctx.quadraticCurveTo(-r * 0.12, 0, -r * 0.72, r);
  ctx.moveTo(r * 0.72, -r);
  ctx.quadraticCurveTo(r * 0.3, 0, r * 0.72, r);
  ctx.stroke();
  ctx.restore();
}

/** Backboard print. Aspect 0.88 : 1.14, y = 0 at the top edge. */
export function backboardArt(): THREE.Texture {
  const w = 1024;
  const h = 1326;
  const [canvas, ctx] = canvasOf(w, h);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#3d0406');
  bg.addColorStop(0.35, '#a80d10');
  bg.addColorStop(0.7, '#d81f12');
  bg.addColorStop(1, '#5a0505');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  burst(ctx, w, h, w / 2, h * 0.66, 22, 'rgba(255,120,30,0.16)');
  halftone(ctx, w, h, 15, 'rgba(30,0,0,0.4)', (x, y) => Math.hypot((x - 0.5) * 1.1, y - 0.66) * 1.25 - 0.38);
  flames(ctx, w, h, h * 0.42, 5);
  printedBall(ctx, w * 0.5, h * 0.84, 150);
  // The shooter's square around the ring.
  ctx.strokeStyle = '#fff3df';
  ctx.lineWidth = 13;
  ctx.strokeRect(w * 0.5 - 150, h * 0.4, 300, 215);
  // Recess for the LED module.
  ctx.fillStyle = '#080303';
  ctx.fillRect(w * 0.055, h * 0.172, w * 0.89, h * 0.215);
  ctx.strokeStyle = '#e8b23c';
  ctx.lineWidth = 6;
  ctx.strokeRect(w * 0.055, h * 0.172, w * 0.89, h * 0.215);
  lettering(ctx, 'HOT HAND', w / 2, h * 0.04, h * 0.088);
  return toTexture(canvas, true);
}

/** Ramp print: red gloss with black target rings, v running from the tray up. */
export function rampArt(): THREE.Texture {
  const w = 1024;
  const h = 1792;
  const [canvas, ctx] = canvasOf(w, h);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#7c0607');
  bg.addColorStop(1, '#c9150f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  burst(ctx, w, h, w / 2, h * 1.05, 40, 'rgba(255,90,30,0.12)');
  halftone(ctx, w, h, 20, 'rgba(40,0,0,0.35)', (x, y) => Math.abs(x - 0.5) * 1.7 - 0.35 - y * 0.15);
  const rings: [number, number, number][] = [
    [0.24, 0.3, 120],
    [0.76, 0.3, 120],
    [0.5, 0.5, 140],
    [0.22, 0.7, 130],
    [0.78, 0.7, 130],
    [0.5, 0.88, 120],
  ];
  for (const [x, y, r] of rings) {
    ctx.beginPath();
    ctx.arc(x * w, y * h, r, 0, Math.PI * 2);
    const hole = ctx.createRadialGradient(x * w, y * h + r * 0.25, r * 0.2, x * w, y * h, r);
    hole.addColorStop(0, '#020202');
    hole.addColorStop(0.8, '#0b0505');
    hole.addColorStop(1, '#1d0a08');
    ctx.fillStyle = hole;
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#ffb03a';
    ctx.stroke();
  }
  return toTexture(canvas, true);
}

/** Front door sticker, 16 : 10. */
export function doorArt(): THREE.Texture {
  const w = 768;
  const h = 480;
  const [canvas, ctx] = canvasOf(w, h);
  ctx.fillStyle = '#e9e4d8';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#141014';
  ctx.fillRect(14, 14, w - 28, h - 28);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#2b0507');
  bg.addColorStop(1, '#9c0f0d');
  ctx.fillStyle = bg;
  ctx.fillRect(26, 26, w - 52, h - 52);
  ctx.save();
  ctx.beginPath();
  ctx.rect(26, 26, w - 52, h - 52);
  ctx.clip();
  flames(ctx, w, h, h * 0.7, 31);
  ctx.restore();
  lettering(ctx, 'HOT', w * 0.5, h * 0.12, h * 0.29);
  lettering(ctx, 'HAND', w * 0.5, h * 0.52, h * 0.29);
  return toTexture(canvas, true);
}

/** Printed strip under the balls. */
export function apronArt(): THREE.Texture {
  const w = 1024;
  const h = 160;
  const [canvas, ctx] = canvasOf(w, h);
  const bg = ctx.createLinearGradient(0, 0, w, 0);
  bg.addColorStop(0, '#7c0606');
  bg.addColorStop(0.5, '#e0300f');
  bg.addColorStop(1, '#7c0606');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate((i * w) / 3, 0);
    flames(ctx, w / 3, h, h * 0.95, 41 + i);
    ctx.restore();
  }
  lettering(ctx, 'LIWU CODES', w / 2, h * 0.24, h * 0.5);
  return toTexture(canvas, true);
}

/* ── LED module ──────────────────────────────────────────────────────────── */

const SEGMENTS = [
  0b1110111, 0b0100100, 0b1011101, 0b1101101, 0b0101110, 0b1101011, 0b1111011, 0b0100101, 0b1111111, 0b1101111,
];

function digit(ctx: Ctx, value: number | null, x: number, y: number, w: number, h: number, lit: string) {
  const t = w * 0.17;
  const g = t * 0.16;
  const bar = (px: number, py: number, length: number, vertical: boolean) => {
    ctx.beginPath();
    const pts = [
      [g, 0],
      [g + t / 2, -t / 2],
      [length - g - t / 2, -t / 2],
      [length - g, 0],
      [length - g - t / 2, t / 2],
      [g + t / 2, t / 2],
    ];
    pts.forEach(([a, b], i) => {
      const X = px + (vertical ? b : a);
      const Y = py + (vertical ? a : b);
      if (i) ctx.lineTo(X, Y);
      else ctx.moveTo(X, Y);
    });
    ctx.fill();
  };
  const x0 = x + t / 2;
  const x1 = x + w - t / 2;
  const y0 = y + t / 2;
  const ym = y + h / 2;
  const y1 = y + h - t / 2;
  const mask = value === null ? 0 : SEGMENTS[value];
  const place: [number, number, number, boolean][] = [
    [x0, y0, x1 - x0, false],
    [x0, y0, ym - y0, true],
    [x1, y0, ym - y0, true],
    [x0, ym, x1 - x0, false],
    [x0, ym, y1 - ym, true],
    [x1, ym, y1 - ym, true],
    [x0, y1, x1 - x0, false],
  ];
  place.forEach((seg, i) => {
    ctx.fillStyle = mask & (1 << i) ? lit : 'rgba(255,40,20,0.045)';
    bar(...seg);
  });
}

/** 5 x 7 dot font, one byte per column, low bit at the top. */
const DOT_FONT: Record<string, string> = {
  A: '7e1111117e',
  B: '7f49494936',
  C: '3e41414122',
  D: '7f4141221c',
  E: '7f49494941',
  F: '7f09090901',
  G: '3e4149497a',
  H: '7f0808087f',
  I: '00417f4100',
  J: '2040413f01',
  K: '7f08142241',
  L: '7f40404040',
  M: '7f020c027f',
  N: '7f0408107f',
  O: '3e4141413e',
  P: '7f09090906',
  Q: '3e4151215e',
  R: '7f09192946',
  S: '4649494931',
  T: '01017f0101',
  U: '3f4040403f',
  V: '1f2040201f',
  W: '3f4038403f',
  X: '6314081463',
  Y: '0708700807',
  Z: '6151494543',
  0: '3e5149453e',
  1: '00427f4000',
  2: '4261514946',
  3: '2141454b31',
  4: '1814127f10',
  5: '2745454539',
  6: '3c4a494930',
  7: '0171090503',
  8: '3649494936',
  9: '064949291e',
  '!': '00005f0000',
  '?': '0201510906',
  '/': '2010080402',
  '*': '082a1c2a08',
};

export interface BoardReading {
  best: number;
  score: number;
  time: number;
  message: string;
}

/** The three seven-segment readouts plus a scrolling dot-matrix line. */
export class LedBoard {
  readonly texture: THREE.CanvasTexture;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: Ctx;
  private drawn = '';
  static readonly COLS = 96;
  static readonly ROWS = 7;

  constructor() {
    [this.canvas, this.ctx] = canvasOf(1024, 320);
    this.texture = toTexture(this.canvas, true);
    this.texture.generateMipmaps = true;
  }

  draw({ best, score, time, message }: BoardReading, scroll: number) {
    const key = `${best}|${score}|${time}|${message}|${Math.round(scroll)}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const { ctx } = this;
    ctx.fillStyle = '#050203';
    ctx.fillRect(0, 0, 1024, 320);

    const number = (value: number, count: number, x: number, y: number, w: number, h: number, pad: boolean) => {
      const text = String(Math.max(0, Math.min(10 ** count - 1, value))).padStart(count, pad ? '0' : ' ');
      [...text].forEach((c, i) => digit(ctx, c === ' ' ? null : Number(c), x + i * w * 1.28, y, w, h, '#ff2a12'));
    };
    ctx.font = 'bold 38px "Space Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8a7355';
    ctx.fillText('RECORD', 150, 138);
    ctx.fillText('SCORE', 512, 138);
    ctx.fillText('TIME', 874, 138);
    number(best, 3, 66, 164, 48, 110, false);
    number(score, 3, 372, 156, 80, 140, true);
    number(time, 2, 810, 164, 56, 110, true);

    const { COLS, ROWS } = LedBoard;
    const width = message.length * 6 - 1;
    const x = Math.round(width <= COLS ? (COLS - width) / 2 : COLS - (scroll % (width + COLS)));
    const pitch = 10.4;
    const left = (1024 - COLS * pitch) / 2;
    for (let i = 0; i < COLS; i++) {
      const at = i - x;
      const cell = Math.floor(at / 6);
      const glyph = at % 6 < 5 && at >= 0 ? DOT_FONT[message[cell]] : undefined;
      const column = glyph ? parseInt(glyph.slice((at % 6) * 2, (at % 6) * 2 + 2), 16) : 0;
      for (let j = 0; j < ROWS; j++) {
        ctx.fillStyle = column & (1 << j) ? '#ffb020' : 'rgba(255,150,30,0.05)';
        ctx.beginPath();
        ctx.arc(left + (i + 0.5) * pitch, 14 + (j + 0.5) * pitch, pitch * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.texture.needsUpdate = true;
  }
}
