/**
 * An arm with a real elbow. The mesh is rebuilt round the bones every frame, so
 * the elbow points, the biceps bunches and the forearm turns as the joint bends.
 */
import * as THREE from 'three/webgpu';
import { bell, blend, clamp01, mapsFrom, ramp, slopes, TONE, type SkinMaps } from './skin';
import { noise3 } from './textures';

/** Metres. Long levers, like most people who are good at this. */
export const FOREARM = 0.275;
export const UPPER = 0.31;
/** How far each side of the elbow the bend is spread. */
const SPREAD = 0.075;
/** The mesh starts here, under the wristband. */
const START = 0.1;
const RINGS = 76;
const ROUND = 44;

/** Along the arm: 0 wrist, 1 elbow, 2 shoulder. Half-widths in metres, side to side then back to front. */
const PROFILE: [number, number, number][] = [
  [0, 0.0315, 0.0235],
  [0.14, 0.0325, 0.0255],
  [0.4, 0.0385, 0.0345],
  [0.65, 0.0455, 0.041],
  [0.85, 0.0475, 0.0425],
  [1, 0.0445, 0.0405],
  [1.18, 0.0425, 0.043],
  [1.45, 0.046, 0.0515],
  [1.7, 0.0495, 0.0555],
  [2, 0.052, 0.058],
];
const DEG = Math.PI / 180;
/** Muscle and bone: where along, where round (0 the point of the elbow, 90 the thumb side), how proud, how wide. */
const FORMS: [number, number, number, number, number][] = [
  [0.82, 108, 0.0065, 0.17, 34],
  [0.7, 32, 0.0045, 0.18, 24],
  [0.66, -105, 0.0055, 0.2, 38],
  [0.5, 4, -0.0018, 0.3, 9],
  [1.02, -88, 0.0045, 0.05, 20],
  [1.02, 86, 0.0025, 0.05, 20],
  [1.58, -36, 0.0105, 0.19, 24],
  [1.52, 44, 0.0095, 0.17, 22],
  [1.42, 4, -0.003, 0.14, 10],
  [1.2, 2, -0.0035, 0.1, 22],
  [1.95, 95, 0.013, 0.17, 55],
];

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

function along(t: number): [number, number] {
  const i = Math.max(
    1,
    PROFILE.findIndex(([at]) => at >= t)
  );
  const [a, b] = [PROFILE[i - 1], PROFILE[i]];
  const k = ramp(0, 1, (t - a[0]) / (b[0] - a[0])) * 0.5 + clamp01((t - a[0]) / (b[0] - a[0])) * 0.5;
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export interface ArmPose {
  /** The wrist joint. */
  wrist: THREE.Vector3;
  /** Unit vector from the wrist to the elbow. */
  down: THREE.Vector3;
  /** Unit vector square to `down`, towards the inside of the elbow. */
  inner: THREE.Vector3;
  /** Degrees the elbow is bent: 0 straight. */
  bend: number;
  /** Out of the back of the hand. */
  back: THREE.Vector3;
  /** Towards the thumb. */
  thumb: THREE.Vector3;
  /** Which way is away from the body, along x. */
  out: number;
  sight: Sight;
}

/** The bottom edge of the picture: at depth z it's `eye.y - (eye.z - z) * slope`. */
export interface Sight {
  eye: { y: number; z: number };
  slope: number;
  /** How far the player has moved to one side. */
  lean: number;
}

/** Shoulder to wrist, for an elbow bent this many degrees. */
export const span = (bend: number) => Math.sqrt(FOREARM ** 2 + UPPER ** 2 + 2 * FOREARM * UPPER * Math.cos(bend * DEG));
/** And back: how bent the elbow is when they're this far apart. */
export const bendFor = (length: number) => {
  const cos = (length * length - FOREARM ** 2 - UPPER ** 2) / (2 * FOREARM * UPPER);
  return Math.acos(Math.max(-1, Math.min(1, cos))) / DEG;
};

export class ArmMesh {
  readonly mesh: THREE.Mesh;
  readonly elbow = new THREE.Vector3();
  /** Per vertex: resting radius, then how much a full bend adds. */
  private readonly rest = new Float32Array((RINGS + 1) * (ROUND + 1));
  private readonly flex = new Float32Array((RINGS + 1) * (ROUND + 1));
  private readonly faces: THREE.BufferAttribute[];
  private twist: number | null = null;

  constructor(material: THREE.Material, thicker = 0) {
    const g = new THREE.BufferGeometry();
    const count = (RINGS + 1) * (ROUND + 1);
    const uv = new Float32Array(count * 2);
    const faces: number[] = [];
    for (let i = 0; i <= RINGS; i++) {
      const t = START + (i / RINGS) * (2 - START);
      const [wide, deep] = along(t);
      for (let j = 0; j <= ROUND; j++) {
        const v = i * (ROUND + 1) + j;
        const angle = (j / ROUND) * Math.PI * 2;
        let r = 1 / Math.hypot(Math.sin(angle) / wide, Math.cos(angle) / deep);
        for (const [at, round, high, long, width] of FORMS) {
          r += high * bell(t - at, long) * bell(wrap(angle - round * DEG), width * DEG);
        }
        this.rest[v] = r + thicker;
        const behind = bell(wrap(angle), 0.42);
        const front = bell(wrap(angle - Math.PI), 0.62);
        this.flex[v] =
          behind * bell(t - 1, 0.075) * 0.032 +
          front * bell(t - 1.5, 0.16) * 0.013 +
          front * bell(t - 0.72, 0.13) * 0.004;
        uv.set([j / ROUND, t / 2], v * 2);
        if (i < RINGS && j < ROUND) faces.push(v, v + ROUND + 1, v + 1, v + 1, v + ROUND + 1, v + ROUND + 2);
      }
    }
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage)
    );
    g.setAttribute(
      'normal',
      new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage)
    );
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // One arm is the other's mirror image, so its faces wind the other way.
    this.faces = [
      new THREE.BufferAttribute(new Uint16Array(faces), 1),
      new THREE.BufferAttribute(new Uint16Array(faces.slice().reverse()), 1),
    ];
    g.setIndex(this.faces[0]);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  forget() {
    this.twist = null;
  }

  update({ wrist, down, inner, bend, back, thumb, out, sight }: ArmPose, ease: number) {
    const turn = bend * DEG;
    const elbow = this.elbow.copy(wrist).addScaledVector(down, FOREARM);
    const up = new THREE.Vector3().copy(down).multiplyScalar(Math.cos(turn)).addScaledVector(inner, Math.sin(turn));
    // There is no body to join on to, so the arm carries on until it's out of the picture.
    const below = sight.eye.y - (sight.eye.z - elbow.z) * sight.slope - elbow.y - 0.09;
    const drop = up.z * sight.slope - up.y;
    // If it never drops below the edge, it carries on back past the eye instead.
    const past = up.z > 0.2 ? (sight.eye.z - elbow.z) / up.z : 0;
    const extra = Math.min(0.7, Math.max(0, (drop > 0.05 ? Math.min(-below / drop, past || Infinity) : past) - UPPER));
    // Past the shoulder it heads for its own side, so the two never cross.
    const beyond = up.clone();
    beyond.x = out * Math.max(0.1, up.x * out);
    // Which way round is which: thumbs are on opposite sides of the two hands.
    const hinge = new THREE.Vector3().crossVectors(down, inner);
    const side = Math.sign(new THREE.Vector3().crossVectors(down, thumb).dot(back)) || 1;

    this.mesh.geometry.setIndex(this.faces[side > 0 ? 0 : 1]);

    // The hand turns on the forearm by up to half a turn. Halfway is a handshake.
    const round = Math.atan2(back.dot(hinge) * side, -back.dot(inner));
    const target = Math.PI / 2 + wrap(round - Math.PI / 2);
    if (this.twist === null || Math.abs(this.twist - target) > 4) this.twist = target;
    this.twist += (target - this.twist) * ease;

    const position = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const normal = this.mesh.geometry.attributes.normal as THREE.BufferAttribute;
    const p = position.array as Float32Array;
    const n = normal.array as Float32Array;
    const bent = Math.min(1.25, bend / 100);
    const c = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const behind = new THREE.Vector3();
    for (let i = 0; i <= RINGS; i++) {
      const t = START + (i / RINGS) * (2 - START);
      const s = t < 1 ? (t - 1) * FOREARM : (t - 1) * UPPER;
      const more = extra * ramp(1.4, 2.3, t) * 1.25;
      if (s <= -SPREAD) {
        c.copy(elbow).addScaledVector(down, s);
        tangent.copy(down);
      } else if (s >= SPREAD) {
        c.copy(elbow).addScaledVector(up, s).addScaledVector(beyond, more);
        tangent.copy(up);
      } else {
        const k = (s + SPREAD) / (2 * SPREAD);
        c.copy(elbow)
          .addScaledVector(down, -SPREAD * (1 - k) * (1 - k))
          .addScaledVector(up, SPREAD * k * k);
        tangent
          .copy(down)
          .multiplyScalar(1 - k)
          .addScaledVector(up, k)
          .normalize();
      }
      behind.crossVectors(tangent, hinge).normalize();
      const turned = this.twist * (1 - ramp(0.02, 0.9, t));
      for (let j = 0; j <= ROUND; j++) {
        const v = i * (ROUND + 1) + j;
        const angle = (j / ROUND) * Math.PI * 2 + turned;
        const r = this.rest[v] + this.flex[v] * bent;
        const a = Math.cos(angle) * r;
        const b = Math.sin(angle) * r * side;
        p[v * 3] = c.x + behind.x * a + hinge.x * b;
        p[v * 3 + 1] = c.y + behind.y * a + hinge.y * b;
        p[v * 3 + 2] = c.z + behind.z * a + hinge.z * b;
      }
    }
    // Normals straight off the grid: no seam, and cheaper than going by face.
    for (let i = 0; i <= RINGS; i++) {
      const lo = Math.max(0, i - 1) * (ROUND + 1);
      const hi = Math.min(RINGS, i + 1) * (ROUND + 1);
      for (let j = 0; j <= ROUND; j++) {
        const v = (i * (ROUND + 1) + j) * 3;
        const before = (i * (ROUND + 1) + ((j + ROUND - 1) % ROUND)) * 3;
        const after = (i * (ROUND + 1) + ((j + 1) % ROUND)) * 3;
        const [ax, ay, az] = [p[after] - p[before], p[after + 1] - p[before + 1], p[after + 2] - p[before + 2]];
        const [u, w] = [(lo + j) * 3, (hi + j) * 3];
        const [bx, by, bz] = [p[w] - p[u], p[w + 1] - p[u + 1], p[w + 2] - p[u + 2]];
        const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        const l = -side / (Math.hypot(x, y, z) || 1);
        n[v] = x * l;
        n[v + 1] = y * l;
        n[v + 2] = z * l;
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
}

/** Skin for the arm, continuing the hand's: u goes round it, v up it. */
export function armSkin(size: number): SkinMaps {
  const height = new Float32Array(size * size);
  const color = new Uint8ClampedArray(size * size * 4);
  const rough = new Uint8ClampedArray(size * size * 4);
  /** Veins as winding lines: u and v at a few points. */
  const veins: [number, number][][] = [
    [
      [0.2, 0.02],
      [0.27, 0.14],
      [0.31, 0.28],
      [0.37, 0.42],
      [0.4, 0.56],
      [0.38, 0.75],
      [0.33, 1],
    ],
    [
      [0.62, 0.04],
      [0.66, 0.18],
      [0.62, 0.32],
      [0.55, 0.45],
      [0.52, 0.52],
    ],
    [
      [0.31, 0.28],
      [0.22, 0.36],
      [0.15, 0.42],
    ],
    [
      [0.1, 0.02],
      [0.13, 0.13],
      [0.2, 0.2],
      [0.29, 0.25],
    ],
  ];
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const i = y * size + x;
      // Noise on a cylinder, so there is no seam.
      const [cx, cz, cy] = [Math.cos(u * Math.PI * 2) * 0.04, Math.sin(u * Math.PI * 2) * 0.04, v * 0.58];
      const at = (f: number, o = 0) => noise3(cx * f + o, cy * f, cz * f) - 0.5;
      const drift = at(38);
      const cells = at(620, 7);
      const grain = at(1300);
      const back = Math.cos(u * Math.PI * 2);
      let vein = 0;
      const [vu, vv] = [u + at(30, 3) * 0.05, v + at(30, 9) * 0.03];
      for (const line of veins) {
        for (let k = 1; k < line.length; k++) {
          const [a, b] = [line[k - 1], line[k]];
          const [dx, dy] = [(b[0] - a[0]) * 0.25, (b[1] - a[1]) * 0.58];
          const [px, py] = [(vu - a[0]) * 0.25, (vv - a[1]) * 0.58];
          const t = clamp01((px * dx + py * dy) / (dx * dx + dy * dy));
          vein = Math.max(vein, bell(Math.hypot(px - dx * t, py - dy * t), 0.0017));
        }
      }
      // Loose, darker skin over the point of the elbow.
      const point = bell(v - 0.5, 0.03) * ramp(0.35, 1, back);
      const fold = Math.pow(0.5 + 0.5 * Math.cos((v * 0.58 + at(90) * 0.006) * 1500), 2);
      height[i] = vein * 0.0006 + (cells * 0.00012 + grain * 0.00006) - fold * point * 0.0004;
      const pale = ramp(-0.55, -1.1, back + drift * 0.5) * 0.45;
      const tone = blend(
        blend(TONE.back, TONE.palm, pale),
        TONE.dark,
        clamp01(point * (0.5 + fold * 0.25) + vein * 0.1)
      );
      // Nearer the lamp, so a touch deeper to match the hand.
      const shade = (1 + drift * 0.18 + cells * 0.1) * (1 - 0.24 * ramp(0.42, 0.75, v));
      color.set([tone[0] * shade, tone[1] * shade, tone[2] * shade, 255], i * 4);
      rough.set([255, (0.55 + grain * 0.12 + point * 0.1) * 255, 0, 255], i * 4);
    }
  }
  // The shader wants one scale for both axes, and it's the finer one: round the arm.
  const maps = mapsFrom(
    size,
    color,
    slopes(height, () => size / 0.27, size),
    rough
  );
  for (const map of Object.values(maps)) map.wrapS = THREE.RepeatWrapping;
  return maps;
}
