/**
 * The fireball: flames and embers as camera-facing sprites that live in the
 * world, so a burning ball drags its own tail through the air. Colours go well
 * past white and the bloom pass does the rest.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, mix, mx_fractal_noise_float, smoothstep, uv, vec3 } from 'three/tsl';
import type { Vec3 } from './physics';

interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  spin: number;
  /** 0 for a flame. Embers fall instead of rising, and barely shrink. */
  ember: number;
}

/** Ball radii from its centre that flames start at: just proud, so the ball doesn't cut them in half. */
const WRAP = 1.06;

const spread = (n: number) => (Math.random() - 0.5) * 2 * n;

export class Fire {
  readonly group = new THREE.Group();
  /** Stays in the scene at zero, because adding a light recompiles every material. */
  readonly light = new THREE.PointLight(0xff7a26, 0, 3.2, 1.7);
  private readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly sparks: Spark[];
  private next = 0;
  private owed = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly roll = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  constructor(count: number) {
    this.sparks = Array.from({ length: count }, () => ({
      ...{ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
      ...{ age: 1, life: 1, size: 0, spin: 0, ember: 0 },
    }));
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.look.setUsage(THREE.DynamicDrawUsage);
    this.sparks.forEach((_, i) => this.look.setXYZ(i, 1, Math.random(), 0));
    geometry.setAttribute('spark', this.look);

    const spark = attribute<'vec3'>('spark', 'vec3');
    const [age, seed, ember] = [spark.x, spark.y, spark.z];
    const from = uv().sub(0.5).mul(2);
    // Noise eats into the sprite from its edge as it ages, which breaks it into tongues.
    const churn = mx_fractal_noise_float(vec3(from.mul(1.3).add(seed.mul(43)), age.mul(1.6).add(seed.mul(7))), 2);
    const edge = from
      .length()
      .add(churn.mul(mix(float(0.75), float(0.1), ember)))
      .add(age.mul(0.45));
    const body = smoothstep(1, 0.15, edge);
    const heat = body.mul(age.oneMinus()).clamp(0, 1);
    const color = mix(vec3(0.75, 0.07, 0.01), vec3(2.6, 0.72, 0.09), smoothstep(0.05, 0.5, heat));
    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    material.colorNode = mix(color, vec3(4.2, 2.6, 1.1), smoothstep(0.55, 0.95, heat));
    material.opacityNode = body.mul(age.oneMinus().pow(1.4)).mul(mix(float(0.42), float(1), ember));

    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh, this.light);
  }

  /** For compiling the shader before it's needed, so ignition doesn't drop a frame. */
  show(on: boolean) {
    this.mesh.visible = on;
  }

  private spawn(spark: Omit<Spark, 'age'>) {
    Object.assign(this.sparks[this.next], spark, { age: 0 });
    this.look.setY(this.next, Math.random());
    this.next = (this.next + 1) % this.sparks.length;
  }

  /** Keeps a ball alight for one frame. `from` is where it was on the last one, `level` 0..1. */
  feed(dt: number, from: THREE.Vector3, to: Vec3, v: Vec3, radius: number, level: number) {
    this.owed += dt * 330 * level;
    for (; this.owed >= 1; this.owed--) {
      const k = Math.random();
      const a = Math.random() * Math.PI * 2;
      // More from the top half: flames wrap a ball from below and leave it above.
      const up = Math.random() * 1.5 - 0.5;
      const ring = Math.sqrt(Math.max(0, 1 - up * up));
      const ember = Math.random() < 0.09 ? 1 : 0;
      const [nx, nz] = [Math.cos(a) * ring, Math.sin(a) * ring];
      this.spawn({
        x: from.x + (to.x - from.x) * k + nx * radius * WRAP,
        y: from.y + (to.y - from.y) * k + up * radius * WRAP,
        z: from.z + (to.z - from.z) * k + nz * radius * WRAP,
        vx: v.x * 0.22 + nx * 0.12 + spread(ember ? 0.5 : 0.05),
        vy: v.y * 0.22 + 0.35 + Math.random() * 0.4 + (ember ? 0.5 : 0),
        vz: v.z * 0.22 + nz * 0.12 + spread(ember ? 0.5 : 0.05),
        life: ember ? 0.5 + Math.random() * 0.5 : 0.2 + Math.random() * 0.32,
        size: ember ? 0.012 + Math.random() * 0.012 : radius * (0.7 + Math.random() * 0.75) * (0.55 + level * 0.45),
        spin: Math.random() * 6.3,
        ember,
      });
    }
  }

  /** Through the net while alight. */
  burst({ x, y, z }: Vec3) {
    for (let i = 0; i < 90; i++) {
      const ember = i % 3 ? 1 : 0;
      const a = Math.random() * Math.PI * 2;
      const out = ember ? 0.6 + Math.random() * 1.6 : 0.3 + Math.random() * 0.6;
      this.spawn({
        x: x + Math.cos(a) * 0.17,
        y: y + spread(0.05),
        z: z + Math.sin(a) * 0.17,
        vx: Math.cos(a) * out,
        vy: ember ? 0.6 + Math.random() * 1.9 : 0.4 + Math.random() * 0.8,
        vz: Math.sin(a) * out,
        life: ember ? 0.7 + Math.random() * 0.7 : 0.3 + Math.random() * 0.35,
        size: ember ? 0.012 + Math.random() * 0.016 : 0.14 + Math.random() * 0.14,
        spin: Math.random() * 6.3,
        ember,
      });
    }
  }

  update(dt: number, camera: THREE.Camera) {
    const { m, q, roll, at, scale, look, mesh } = this;
    let alive = false;
    this.sparks.forEach((s, i) => {
      if (s.age < 1) {
        s.age = Math.min(1, s.age + dt / s.life);
        const drag = Math.exp(-dt * (s.ember ? 1.2 : 3));
        s.vx *= drag;
        s.vz *= drag;
        s.vy = s.vy * drag + (s.ember ? -2.2 : 2.6) * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        alive = true;
      }
      const size = s.age >= 1 ? 0 : s.size * (s.ember ? 1 : 1 + s.age * 0.35);
      roll.setFromAxisAngle(FORWARD, s.spin);
      q.copy(camera.quaternion).multiply(roll);
      mesh.setMatrixAt(i, m.compose(at.set(s.x, s.y, s.z), q, scale.setScalar(size)));
      look.setX(i, s.age);
      look.setZ(i, s.ember);
    });
    mesh.visible = alive;
    if (!alive) return;
    mesh.instanceMatrix.needsUpdate = true;
    look.needsUpdate = true;
  }
}

const FORWARD = new THREE.Vector3(0, 0, 1);
