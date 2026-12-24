/**
 * Turns the plain rigged hand into an athlete's: a finer mesh with knuckles and
 * joints sculpted in, and skin painted from the anatomy (nails, creases, tendons,
 * veins, paler palms). All made at load from the rig's own bones, so there is
 * nothing to download and no likeness of anyone.
 */
import * as THREE from 'three/webgpu';
import { canvasOf, noise3 } from './textures';

type V3 = readonly [number, number, number];
type Rgb = readonly [number, number, number];

/** sRGB, 0..255. Shared by the hands and the arms so they meet without a seam. */
export const TONE = {
  back: [98, 58, 40],
  dark: [58, 33, 24],
  palm: [172, 116, 90],
  nail: [158, 104, 86],
  edge: [192, 158, 138],
} satisfies Record<string, Rgb>;

export const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
export const ramp = (a: number, b: number, n: number) => {
  const t = clamp01((n - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const bell = (n: number, width: number) => Math.exp((-n * n) / (2 * width * width));
export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Joint frame: `side` across the finger, `back` out of the back of the hand, `out` towards the tip. */
interface Frame {
  at: V3;
  side: V3;
  back: V3;
  out: V3;
}

interface Finger {
  /** Knuckle, the joint or two after it, in order. */
  joints: Frame[];
  /** Relative thickness. */
  size: number;
}

export interface Anatomy {
  wrist: Frame;
  fingers: Finger[];
  /** Which finger each bone moves: 0 thumb to 4 little, or -1 for the palm. */
  owner: number[];
}

const NAMES = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
const SIZES = [1.22, 1, 1.04, 0.98, 0.84];

export function anatomyOf(skeleton: THREE.Skeleton): Anatomy {
  const frame = (name: string): Frame => {
    const i = skeleton.bones.findIndex((b) => b.name === name);
    const bind = skeleton.boneInverses[i].clone().invert();
    const axis = (n: number, sign = 1) =>
      new THREE.Vector3().setFromMatrixColumn(bind, n).normalize().multiplyScalar(sign).toArray() as V3;
    return {
      at: new THREE.Vector3().setFromMatrixPosition(bind).toArray() as V3,
      side: axis(0),
      back: axis(1),
      out: axis(2, -1),
    };
  };
  return {
    wrist: frame('wrist'),
    fingers: NAMES.map((name, i) => ({
      size: SIZES[i],
      joints: (i ? ['proximal', 'intermediate', 'distal'] : ['proximal', 'distal']).map((j) =>
        frame(`${name}-phalanx-${j}`)
      ),
    })),
    owner: skeleton.bones.map((b) =>
      b.name.endsWith('finger-metacarpal') ? -1 : NAMES.findIndex((name) => b.name.startsWith(name))
    ),
  };
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const from = (p: V3, f: Frame): V3 => {
  const d: V3 = [p[0] - f.at[0], p[1] - f.at[1], p[2] - f.at[2]];
  return [dot(d, f.side), dot(d, f.back), dot(d, f.out)];
};

/** Distance from `p` to the line a-b in the plane of the back of the hand, and how far along it. */
function track(p: V3, a: V3, b: V3): [number, number] {
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const t = clamp01(((p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / (dy * dy + dz * dz));
  return [Math.hypot(p[1] - a[1] - dy * t, p[2] - a[2] - dz * t), t];
}
const mid = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Metres to push the surface out at `p`: the forms big enough to change the outline. */
function sculpt(hand: Anatomy, p: V3, n: V3, fingers: number[]): number {
  let push = 0;
  hand.fingers.forEach(({ joints, size }, f) => {
    joints.forEach((joint, j) => {
      const [x, , a] = from(p, joint);
      const back = dot(n, joint.back);
      if (!j) {
        // Knuckles stand proud of the back of the hand, with a dip between them.
        const near = bell(a, 0.0075) * bell(x, 0.0062 * size);
        push += near * ramp(0.2, 0.9, back) * (f ? 0.0024 : 0.0012);
        return;
      }
      const w = fingers[f];
      const last = j === joints.length - 1;
      // Bony joints, slimmer in between, and a full pad under the tip.
      push += w * bell(a, 0.0052) * (last ? 0.0003 : 0.0008) * size;
      push -= w * bell(a - 0.0125, 0.006) * (last ? 0 : 0.0005) * size;
      if (last) push += w * bell(a - 0.013, 0.0055) * ramp(0, 0.9, -back) * 0.0011 * size;
    });
  });
  for (let f = 1; f < 4; f++) {
    const dip = mid(hand.fingers[f].joints[0].at, hand.fingers[f + 1].joints[0].at, 0.5);
    const [d] = track(p, dip, mid(dip, hand.wrist.at, 0.16));
    push -= bell(d, 0.0038) * ramp(0.3, 0.9, dot(n, hand.wrist.back)) * 0.0012;
  }
  return push;
}

interface Paint {
  /** Metres, for the normal map. */
  height: number;
  color: Rgb;
  rough: number;
}

/** Everything too fine for the mesh. */
function paint(hand: Anatomy, p: V3, n: V3, fingers: number[]): Paint {
  const { wrist } = hand;
  let back = dot(n, wrist.back) * (1 - fingers.reduce((a, b) => a + b, 0));
  let height = 0;
  let dark = 0;
  let nail = 0;
  let tip = 0;
  let moon = 0;

  hand.fingers.forEach(({ joints, size }, f) => {
    const w = fingers[f];
    if (w > 0.01) {
      const local = joints.map((joint) => from(p, joint));
      // Whichever segment it's on says which way is up.
      const on = local.reduce((best, [, , a], j) => (a > 0 ? j : best), 0);
      const up = dot(n, joints[on].back);
      back += up * w;
      local.forEach(([x, , a], j) => {
        if (!j) return;
        const last = j === joints.length - 1;
        // Loose skin over the joint gathers in arcs, tightest in the middle.
        const top = ramp(0.25, 0.85, up) * w;
        const bow = a - (x * x) / 0.022 + (noise3(p[0] * 420, p[1] * 420, p[2] * 420) - 0.5) * 0.0013;
        const reach = bell(a, last ? 0.0026 : 0.0042) * top;
        const fold = Math.pow(0.5 + 0.5 * Math.cos((bow / (last ? 0.0015 : 0.0019)) * Math.PI * 2), 3);
        height -=
          fold * reach * (last ? 0.00011 : 0.00026) * (0.55 + 0.9 * noise3(p[0] * 260, p[1] * 260 + 4, p[2] * 260));
        dark += reach * (0.38 + fold * 0.3) * (last ? 0.6 : 1);
        // One or two clean creases across the inside.
        const under = ramp(0.1, 0.7, -up) * w;
        const crease = bell(a - 0.0008, 0.0005) + (last ? 0 : 0.7 * bell(a + 0.0021, 0.00045));
        height -= crease * under * 0.0004;
        dark += crease * under * 0.4;
      });
      const [x, , a] = local[joints.length - 1];
      if (a > 0.002) {
        const half = 0.0049 * size;
        const long = 0.0066 * size;
        const y = (a - (0.0152 + (size - 1) * 0.01)) / long;
        const shape = Math.pow(Math.abs(x) / half, 2.6) + Math.pow(Math.abs(y), y < 0 ? 2.2 : 3);
        const inside = ramp(1.12, 0.9, shape) * ramp(0.15, 0.4, up) * w;
        // The plate sits in a groove with a soft fold of skin round it.
        const rim = bell(shape - 1.22, 0.16) * ramp(0.05, 0.4, up) * w;
        height += inside * 0.00022 - rim * 0.0003 + bell(shape - 1.9, 0.35) * ramp(0.2, 0.5, up) * w * 0.00016;
        nail = Math.max(nail, inside);
        dark += rim * 0.3;
        tip = Math.max(tip, inside * ramp(0.7, 0.84, y));
        moon = Math.max(moon, inside * ramp(-0.42, -0.62, y + ((x * x) / (half * half)) * 0.3));
      }
    }
    const [x, , a] = from(p, joints[0]);
    if (f) {
      // Knuckles: darker, faintly wrinkled.
      const over = bell(a, 0.0068) * bell(x, 0.0064) * ramp(0.2, 0.8, dot(n, joints[0].back));
      dark += over * 0.34;
      height -= over * 0.00012 * (0.5 + 0.5 * Math.cos((a - (x * x) / 0.03) * 2600));
      const palmar = ramp(0.2, 0.8, -dot(n, wrist.back));
      const base = bell(a - 0.017, 0.0006) * palmar * w;
      height -= base * 0.0004;
      dark += base * 0.4;
      // Tendons fan out from the wrist to each knuckle.
      const start = mid(wrist.at, mid(wrist.at, joints[0].at, 0.2), 1);
      const [d, t] = track(p, start, joints[0].at);
      const flat = ramp(0.35, 0.85, dot(n, wrist.back));
      height += bell(d, 0.0019) * ramp(0, 0.35, t) * (1 - 0.5 * ramp(0.8, 1, t)) * flat * 0.0011;
    }
  });

  const flat = ramp(0.35, 0.9, dot(n, wrist.back));
  if (flat > 0) {
    // Veins rise between the knuckles, meet in an arch and run down to the wrist.
    const wob = (s: number) => (noise3(p[0] * 60 + s, p[1] * 60, p[2] * 60) - 0.5) * 0.009;
    const q: V3 = [p[0], p[1] + wob(3), p[2] + wob(9)];
    const gap = (f: number) => mid(hand.fingers[f].joints[0].at, hand.fingers[f + 1].joints[0].at, 0.5);
    const arch = [1, 2, 3].map((f) => mid(gap(f), wrist.at, 0.42 + 0.06 * f));
    const ends: [V3, V3][] = [
      ...[1, 2, 3].map((f): [V3, V3] => [mid(gap(f), wrist.at, 0.08), arch[f - 1]]),
      [arch[0], arch[1]],
      [arch[1], arch[2]],
      [arch[0], mid(arch[0], wrist.at, 1.1)],
      [arch[2], mid(arch[2], wrist.at, 1.25)],
    ];
    let vein = 0;
    for (const [a, b] of ends) vein = Math.max(vein, bell(track(q, a, b)[0], 0.0015));
    height += vein * flat * 0.00065;
    dark += vein * flat * 0.1;
  }
  const palmar = ramp(0.35, 0.85, -dot(n, wrist.back)) * (1 - ramp(0.2, 0.8, Math.max(...fingers.slice(1))));
  if (palmar > 0) {
    // The three big lines of the palm.
    const [i, , , l] = [1, 2, 3, 4].map((f) => hand.fingers[f].joints[0].at);
    const at = (across: number, down: number) => mid(mid(i, l, across), wrist.at, down);
    const waver = (s: number) => (noise3(p[0] * 45 + s, p[1] * 45, p[2] * 45) - 0.5) * 0.008;
    const q: V3 = [p[0], p[1] + waver(1), p[2] + waver(5)];
    const lines: V3[][] = [
      [at(1.12, 0.2), at(0.86, 0.2), at(0.58, 0.15), at(0.36, 0.08), at(0.22, -0.02)],
      [at(-0.14, 0.24), at(0.14, 0.27), at(0.42, 0.34), at(0.72, 0.45), at(1.0, 0.6)],
      [at(-0.14, 0.26), at(0.12, 0.34), at(0.28, 0.48), at(0.36, 0.68), at(0.38, 0.92)],
    ];
    for (const line of lines) {
      let d = 1;
      let along = 0;
      for (let k = 1; k < line.length; k++) {
        const [near, t] = track(q, line[k - 1], line[k]);
        if (near < d) [d, along] = [near, (k - 1 + t) / (line.length - 1)];
      }
      const ink = palmar * ramp(0, 0.2, along) * ramp(1, 0.7, along);
      height -= bell(d, 0.0008) * ink * 0.0004;
      dark += bell(d, 0.0009) * ink * 0.3;
    }
  }

  // Fine grain, and slow drifts of colour under the skin.
  const grain = noise3(p[0] * 1500, p[1] * 1500, p[2] * 1500) - 0.5;
  const cells = noise3(p[0] * 700 + 7, p[1] * 700, p[2] * 700) - 0.5;
  const drift = noise3(p[0] * 70, p[1] * 70, p[2] * 70 + 5) - 0.5;
  height += (grain * 0.00007 + cells * 0.0001) * (1 - nail);
  const pale = ramp(0.12, -0.42, back + drift * 0.25);
  let color = blend(TONE.back, TONE.palm, pale);
  color = blend(color, pale > 0.5 ? [132, 80, 60] : TONE.dark, clamp01(dark * (1 - nail)));
  const shade = 1 + drift * 0.16 + cells * 0.1;
  color = [color[0] * shade, color[1] * shade * (1 - drift * 0.05), color[2] * shade * (1 - drift * 0.08)];
  let plate: Rgb = blend(TONE.nail, [176, 128, 109], moon * 0.6);
  plate = blend(plate, TONE.edge, tip);
  color = blend(color, plate, nail);
  const rough = 0.56 + grain * 0.12 + pale * 0.06 - ramp(0.2, 0.6, dark) * 0.04;
  return { height, color, rough: rough + (0.26 - rough) * nail };
}

export interface SkinMaps {
  color: THREE.Texture;
  normal: THREE.Texture;
  rough: THREE.Texture;
}

/** `flip` false: glTF keeps v pointing down. */
export function mapsFrom(
  size: number,
  color: Uint8ClampedArray,
  normal: Uint8ClampedArray,
  rough: Uint8ClampedArray
): SkinMaps {
  const make = (data: Uint8ClampedArray, srgb: boolean) => {
    const [canvas, ctx] = canvasOf(size, size);
    const image = ctx.createImageData(size, size);
    image.data.set(data);
    ctx.putImageData(image, 0, 0);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.flipY = false;
    map.anisotropy = 8;
    return map;
  };
  return { color: make(color, true), normal: make(normal, false), rough: make(rough, false) };
}

type Attr = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
const read = (a: Attr, i: number): V3 => [a.getX(i), a.getY(i), a.getZ(i)];

/** How much of each vertex every finger owns. */
function ownership(geometry: THREE.BufferGeometry, hand: Anatomy): Float32Array {
  const { skinIndex, skinWeight, position } = geometry.attributes;
  const out = new Float32Array(position.count * 5);
  for (let i = 0; i < position.count; i++) {
    for (let k = 0; k < 4; k++) {
      const f = hand.owner[skinIndex.getComponent(i, k)];
      if (f !== undefined && f >= 0) out[i * 5 + f] += skinWeight.getComponent(i, k);
    }
  }
  return out;
}

/** Paints the skin into the mesh's own UVs. */
export async function bakeSkin(geometry: THREE.BufferGeometry, hand: Anatomy, size: number): Promise<SkinMaps> {
  const { position, normal, uv } = geometry.attributes;
  const owns = ownership(geometry, hand);
  const index = geometry.index!;
  const height = new Float32Array(size * size);
  /** Texels per metre, 0 where nothing is painted. */
  const metric = new Float32Array(size * size);
  const color = new Uint8ClampedArray(size * size * 4);
  const rough = new Uint8ClampedArray(size * size * 4);
  const fingers = [0, 0, 0, 0, 0];
  for (let t = 0; t < index.count; t += 3) {
    if (t % 600 === 0) await new Promise((r) => setTimeout(r));
    const v = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    const [a, b, c] = v.map((i) => [uv.getX(i) * size, uv.getY(i) * size]);
    const [pa, pb, pc] = v.map((i) => read(position, i));
    const [na, nb, nc] = v.map((i) => read(normal, i));
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (!area) continue;
    const e1 = new THREE.Vector3(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
    const e2 = new THREE.Vector3(pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]);
    const scale = Math.sqrt(Math.abs(area) / Math.max(1e-12, e1.cross(e2).length()));
    const xs = [a[0], b[0], c[0]];
    const ys = [a[1], b[1], c[1]];
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(size, Math.max(...ys) + 1); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(size, Math.max(...xs) + 1); x++) {
        const px = x + 0.5 - a[0];
        const py = y + 0.5 - a[1];
        const wb = (px * (c[1] - a[1]) - py * (c[0] - a[0])) / area;
        const wc = ((b[0] - a[0]) * py - (b[1] - a[1]) * px) / area;
        const wa = 1 - wb - wc;
        if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue;
        const mix3 = (p: V3, q: V3, r: V3): V3 => [
          p[0] * wa + q[0] * wb + r[0] * wc,
          p[1] * wa + q[1] * wb + r[1] * wc,
          p[2] * wa + q[2] * wb + r[2] * wc,
        ];
        const n = mix3(na, nb, nc);
        const l = Math.hypot(...n) || 1;
        for (let f = 0; f < 5; f++)
          fingers[f] = owns[v[0] * 5 + f] * wa + owns[v[1] * 5 + f] * wb + owns[v[2] * 5 + f] * wc;
        const skin = paint(hand, mix3(pa, pb, pc), [n[0] / l, n[1] / l, n[2] / l], fingers);
        const i = y * size + x;
        height[i] = skin.height;
        metric[i] = scale;
        color.set([...skin.color, 255], i * 4);
        rough.set([255, skin.rough * 255, 0, 255], i * 4);
      }
    }
  }
  // Bleed past the seams, or mipmaps pull the background in.
  for (let pass = 0; pass < 8; pass++) {
    const was = metric.slice();
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x;
        if (was[i]) continue;
        const j = [i - 1, i + 1, i - size, i + size].find((k) => was[k]);
        if (j === undefined) continue;
        height[i] = height[j];
        metric[i] = metric[j];
        color.copyWithin(i * 4, j * 4, j * 4 + 4);
        rough.copyWithin(i * 4, j * 4, j * 4 + 4);
      }
    }
  }
  return mapsFrom(
    size,
    color,
    slopes(height, (i) => metric[i], size),
    rough
  );
}

/** Tangent-space normals from a height field in metres. `scale`: texels per metre. */
export function slopes(height: Float32Array, scale: (i: number) => number, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = ((height[y * size + ((x + 1) % size)] - height[y * size + ((x + size - 1) % size)]) / 2) * scale(i);
      const dy = ((height[((y + 1) % size) * size + x] - height[((y + size - 1) % size) * size + x]) / 2) * scale(i);
      const l = 127.5 / Math.hypot(dx, dy, 1);
      out.set([127.5 - dx * l, 127.5 - dy * l, 127.5 + l, 255], i * 4);
    }
  }
  return out;
}

/** Splits every triangle in four, rounding the outline out to where the normals say it curves. */
function subdivide(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const { position, normal, uv, skinIndex, skinWeight } = source.attributes;
  const index = source.index!;
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const bones: number[] = [];
  const weights: number[] = [];
  for (let i = 0; i < position.count; i++) {
    pos.push(...read(position, i));
    nor.push(...read(normal, i));
    uvs.push(uv.getX(i), uv.getY(i));
    for (let k = 0; k < 4; k++) {
      bones.push(skinIndex.getComponent(i, k));
      weights.push(skinWeight.getComponent(i, k));
    }
  }
  const made = new Map<number, number>();
  const half = (a: number, b: number): number => {
    const key = Math.min(a, b) * position.count + Math.max(a, b);
    const known = made.get(key);
    if (known !== undefined) return known;
    const at = (list: number[], i: number): V3 => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]];
    const [pa, pb, na, nb] = [at(pos, a), at(pos, b), at(nor, a), at(nor, b)];
    const m = mid(pa, pb, 0.5);
    const da = dot([m[0] - pa[0], m[1] - pa[1], m[2] - pa[2]], na);
    const db = dot([m[0] - pb[0], m[1] - pb[1], m[2] - pb[2]], nb);
    const id = pos.length / 3;
    for (let k = 0; k < 3; k++) pos.push(m[k] - (da * na[k] + db * nb[k]) * 0.375);
    const n = [na[0] + nb[0], na[1] + nb[1], na[2] + nb[2]];
    const l = Math.hypot(...n) || 1;
    nor.push(n[0] / l, n[1] / l, n[2] / l);
    uvs.push((uvs[a * 2] + uvs[b * 2]) / 2, (uvs[a * 2 + 1] + uvs[b * 2 + 1]) / 2);
    const sum = new Map<number, number>();
    for (const v of [a, b]) {
      for (let k = 0; k < 4; k++) {
        const w = weights[v * 4 + k] / 2;
        if (w) sum.set(bones[v * 4 + k], (sum.get(bones[v * 4 + k]) ?? 0) + w);
      }
    }
    const top = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const total = top.reduce((s, [, w]) => s + w, 0) || 1;
    for (let k = 0; k < 4; k++) {
      bones.push(top[k]?.[0] ?? 0);
      weights.push((top[k]?.[1] ?? 0) / total);
    }
    made.set(key, id);
    return id;
  };
  const faces: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    const [ab, bc, ca] = [half(a, b), half(b, c), half(c, a)];
    faces.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  out.setIndex(faces);
  return out;
}

/** Normals that ignore UV seams, where the same point appears twice. */
function smoothNormals(geometry: THREE.BufferGeometry) {
  geometry.computeVertexNormals();
  const { position, normal } = geometry.attributes;
  const sums = new Map<string, [number, number, number]>();
  const keys = Array.from({ length: position.count }, (_, i) =>
    read(position, i)
      .map((n) => Math.round(n * 2e5))
      .join()
  );
  keys.forEach((key, i) => {
    const s = sums.get(key) ?? [0, 0, 0];
    read(normal, i).forEach((n, k) => (s[k] += n));
    sums.set(key, s);
  });
  keys.forEach((key, i) => {
    const s = sums.get(key)!;
    const l = Math.hypot(...s) || 1;
    normal.setXYZ(i, s[0] / l, s[1] / l, s[2] / l);
  });
}

/**
 * The athlete's hand. The last bone in the skeleton, `forearm`, is added here: the
 * cuff of the mesh follows it, so the wrist bends like a wrist.
 */
export function refine(
  source: THREE.BufferGeometry,
  hand: Anatomy,
  forearm: number,
  passes: number
): THREE.BufferGeometry {
  let geometry = source;
  for (let i = 0; i < passes; i++) geometry = subdivide(geometry);
  const { position, normal, skinIndex, skinWeight } = geometry.attributes;
  const owns = ownership(geometry, hand);
  for (let i = 0; i < position.count; i++) {
    const p = read(position, i);
    const n = read(normal, i);
    const push = sculpt(hand, p, n, Array.from(owns.subarray(i * 5, i * 5 + 5)));
    position.setXYZ(i, p[0] + n[0] * push, p[1] + n[1] * push, p[2] + n[2] * push);
    const cuff = ramp(0.014, -0.012, from(p, hand.wrist)[2]);
    if (!cuff) continue;
    // This far down there is only the wrist bone and perhaps one other.
    let least = 0;
    for (let k = 0; k < 4; k++) {
      if (skinWeight.getComponent(i, k) < skinWeight.getComponent(i, least)) least = k;
      skinWeight.setComponent(i, k, skinWeight.getComponent(i, k) * (1 - cuff));
    }
    skinIndex.setComponent(i, least, forearm);
    skinWeight.setComponent(i, least, cuff);
  }
  smoothNormals(geometry);
  return geometry;
}
