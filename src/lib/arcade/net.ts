/** Verlet net: white cord links that bulge and snap as a ball drops through. */
import * as THREE from 'three/webgpu';
import { RIM } from './layout';
import type { Ball } from './physics';

const COLS = 12;
const ROWS = 7;
const DROP = 0.3;
const STEP = 1 / 120;
const CORD = 0.0021;

export class Net {
  readonly mesh: THREE.InstancedMesh;
  private readonly p: Float32Array;
  private readonly prev: Float32Array;
  private readonly links: { a: number; b: number; rest: number }[] = [];
  private carry = 0;

  constructor(
    material: THREE.Material,
    /** Of the balls that fall through it. */
    public ballRadius: number
  ) {
    this.p = new Float32Array(COLS * ROWS * 3);
    for (let r = 0; r < ROWS; r++) {
      const t = r / (ROWS - 1);
      // Real nets pinch in quickly, then hang almost straight.
      const radius = RIM.radius * (1 - 0.48 * Math.pow(t, 0.7));
      for (let c = 0; c < COLS; c++) {
        const a = ((c + (r % 2) * 0.5) / COLS) * Math.PI * 2;
        this.p.set(
          [RIM.x + Math.cos(a) * radius, RIM.y - 0.012 - t * DROP, RIM.z + Math.sin(a) * radius],
          (r * COLS + c) * 3
        );
      }
    }
    this.prev = this.p.slice();
    for (let r = 0; r < ROWS - 1; r++) {
      for (let c = 0; c < COLS; c++) {
        const a = r * COLS + c;
        const next = r % 2 ? (c + 1) % COLS : (c + COLS - 1) % COLS;
        for (const b of [(r + 1) * COLS + c, (r + 1) * COLS + next])
          this.links.push({ a, b, rest: this.gap(a, b) * 1.02 });
      }
    }
    const cord = new THREE.CylinderGeometry(CORD, CORD, 1, 6, 1, true);
    this.mesh = new THREE.InstancedMesh(cord, material, this.links.length);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.write();
  }

  private gap(a: number, b: number) {
    const { p } = this;
    return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  }

  update(dt: number, balls: Ball[]) {
    this.carry = Math.min(this.carry + dt, 0.06);
    const near = balls.filter(
      (b) =>
        !b.held && Math.abs(b.p.y - (RIM.y - 0.15)) < 0.5 && Math.hypot(b.p.x - RIM.x, b.p.z - RIM.z) < RIM.radius + 0.2
    );
    while (this.carry >= STEP) {
      this.carry -= STEP;
      this.step(near);
    }
    this.write();
  }

  private step(near: Ball[]) {
    const { p, prev } = this;
    for (let i = COLS; i < COLS * ROWS; i++) {
      for (let k = 0; k < 3; k++) {
        const n = i * 3 + k;
        const velocity = (p[n] - prev[n]) * 0.965;
        prev[n] = p[n];
        p[n] += velocity - (k === 1 ? 9.81 * STEP * STEP : 0);
      }
    }
    for (let pass = 0; pass < 6; pass++) {
      for (const { a, b, rest } of this.links) {
        const d = this.gap(a, b) || 1e-6;
        const pinned = a < COLS;
        const k = ((d - rest) / d) * (pinned ? 1 : 0.5);
        for (let i = 0; i < 3; i++) {
          const delta = (p[b * 3 + i] - p[a * 3 + i]) * k;
          if (!pinned) p[a * 3 + i] += delta;
          p[b * 3 + i] -= delta;
        }
      }
      for (const ball of near) {
        for (let i = COLS; i < COLS * ROWS; i++) {
          const dx = p[i * 3] - ball.p.x;
          const dy = p[i * 3 + 1] - ball.p.y;
          const dz = p[i * 3 + 2] - ball.p.z;
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const reach = this.ballRadius + CORD;
          if (d >= reach) continue;
          // Push outwards, never straight down: cords slide round the ball.
          const flat = Math.hypot(dx, dz) || 1e-6;
          const want = Math.sqrt(Math.max(0, reach * reach - dy * dy));
          p[i * 3] = ball.p.x + (dx / flat) * want;
          p[i * 3 + 2] = ball.p.z + (dz / flat) * want;
          p[i * 3 + 1] += ball.v.y * STEP * 0.12;
        }
      }
    }
  }

  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  private write() {
    const { p } = this;
    this.links.forEach(({ a, b }, i) => {
      this.dir.set(p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]);
      const length = this.dir.length() || 1e-6;
      this.mid.set((p[a * 3] + p[b * 3]) / 2, (p[a * 3 + 1] + p[b * 3 + 1]) / 2, (p[a * 3 + 2] + p[b * 3 + 2]) / 2);
      this.q.setFromUnitVectors(this.up, this.dir.divideScalar(length));
      this.mesh.setMatrixAt(i, this.m.compose(this.mid, this.q, this.size.set(1, length, 1)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
