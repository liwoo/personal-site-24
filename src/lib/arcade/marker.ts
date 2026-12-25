/**
 * Shows where the ball will go: a target at the height of the ring, and the last part of the
 * flight as a dotted line. On the hoop its brackets close round a dot. Off it they open, and an
 * arrow points back, so it reads without the colour too.
 */
import * as THREE from 'three/webgpu';
import { ARC_LIFT, RIM } from './layout';

const DOTS = 11;
const GRAVITY = 9.81;
/** Seconds it stays after the shot, to compare with where the ball lands. */
const LINGER = 1.4;

type Spot = { x: number; y: number; z: number };

export class Marker {
  readonly group = new THREE.Group();
  private readonly light = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  private readonly dark = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  /** Behind the ball and the hands, unlike the target: over them it would only be in the way. */
  private readonly trail = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  private readonly target = new THREE.Group();
  private readonly brackets = new THREE.Group();
  private readonly dot = new THREE.Group();
  private readonly arrow = new THREE.Group();
  private readonly dots: THREE.InstancedMesh;
  private opacity = 0;
  private left = 0;
  private closed = 1;
  private x = 0;
  private readonly matrix = new THREE.Matrix4();

  /** `onTarget`: metres off centre that still go in. */
  constructor(
    size: number,
    private readonly onTarget: number
  ) {
    /** Light on a slightly bigger dark copy, to stand out on the lit sign. */
    const add = (to: THREE.Group, shape: THREE.BufferGeometry, edge: THREE.BufferGeometry) => {
      const [back, front] = [new THREE.Mesh(edge, this.dark), new THREE.Mesh(shape, this.light)];
      back.renderOrder = 20;
      front.renderOrder = 21;
      to.add(back, front);
    };
    const wide = Math.PI / 3.2;
    for (let i = 0; i < 4; i++) {
      const from = (i * Math.PI) / 2 + Math.PI / 4 - wide / 2;
      add(
        this.brackets,
        new THREE.RingGeometry(0.122, 0.15, 16, 1, from, wide),
        new THREE.RingGeometry(0.11, 0.162, 16, 1, from - 0.08, wide + 0.16)
      );
    }
    add(this.dot, new THREE.CircleGeometry(0.034, 24), new THREE.CircleGeometry(0.048, 24));
    const chevron = (grow: number) => {
      const [w, h, t] = [0.045, 0.07, 0.034 + grow];
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2 - grow, h + grow);
      shape.lineTo(-w / 2 + t, h + grow);
      shape.lineTo(w / 2 + t, 0);
      shape.lineTo(-w / 2 + t, -h - grow);
      shape.lineTo(-w / 2 - grow, -h - grow);
      shape.lineTo(w / 2 - grow, 0);
      return new THREE.ShapeGeometry(shape);
    };
    add(this.arrow, chevron(0), chevron(0.012));
    this.target.add(this.brackets, this.dot, this.arrow);
    this.target.scale.setScalar(size);
    this.dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.013 * size, 12), this.trail, DOTS);
    this.dots.renderOrder = 21;
    this.dots.frustumCulled = false;
    this.group.add(this.target, this.dots);
    this.group.visible = false;
  }

  /** The ball is at `from` and would come down `x` to the right of the ring's middle. */
  aim(from: Spot, x: number) {
    this.x = x;
    this.left = LINGER;
    const apex = Math.max(RIM.y, from.y) + ARC_LIFT;
    const up = Math.sqrt(2 * GRAVITY * (apex - from.y));
    const total = up / GRAVITY + Math.sqrt((2 * (apex - RIM.y)) / GRAVITY);
    for (let i = 0; i < DOTS; i++) {
      // Not the start, which is in the player's hands, nor the end, which is the target.
      const k = 0.3 + (0.62 * i) / (DOTS - 1);
      const t = total * k;
      const y = from.y + up * t - (GRAVITY * t * t) / 2;
      const scale = 0.6 + 0.6 * k;
      this.matrix
        .makeScale(scale, scale, 1)
        .setPosition(from.x + (RIM.x + x - from.x) * k, y, from.z + (RIM.z - from.z) * k);
      this.dots.setMatrixAt(i, this.matrix);
    }
    this.dots.instanceMatrix.needsUpdate = true;
  }

  /** The ball has gone, and the follow-through sends it here after all. */
  move(x: number) {
    this.x = x;
  }

  clear() {
    this.left = 0;
  }

  /** `aiming`: a ball is in the hands. */
  update(dt: number, aiming: boolean) {
    if (!aiming) this.left -= dt;
    const shown = this.left > 0 ? 1 : 0;
    this.opacity += (shown - this.opacity) * (1 - Math.exp(-dt * 10));
    this.group.visible = this.opacity > 0.02;
    if (!this.group.visible) return;
    const on = Math.abs(this.x) <= this.onTarget;
    this.closed += ((on ? 1 : 0) - this.closed) * (1 - Math.exp(-dt * 16));
    this.light.opacity = this.trail.opacity = this.opacity;
    this.dark.opacity = this.opacity * 0.8;
    this.light.color.setRGB(1, 1 - 0.14 * this.closed, 1 - 0.6 * this.closed, THREE.SRGBColorSpace);
    this.trail.color.copy(this.light.color);
    this.target.position.set(RIM.x + this.x, RIM.y, RIM.z);
    this.brackets.scale.setScalar(1.2 - 0.3 * this.closed);
    this.dot.scale.setScalar(Math.max(0.01, this.closed));
    const side = this.x > 0 ? -1 : 1;
    this.arrow.position.x = side * 0.25;
    this.arrow.scale.set(side * Math.max(0.01, 1 - this.closed), Math.max(0.01, 1 - this.closed), 1);
    this.arrow.visible = !on;
    this.dots.visible = aiming;
  }
}
