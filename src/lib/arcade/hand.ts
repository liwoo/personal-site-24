/**
 * Drives a rigged hand (the MIT-licensed WebXR generic hand, refined in skin.ts)
 * and the arm behind it from MediaPipe landmarks. Only directions and angles are
 * taken from the tracker; lengths come from the rig, so noisy depth can bend a
 * finger but never stretch it.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { ArmMesh, armSkin, bendFor, FOREARM, span, UPPER, type Sight } from './arm';
import type { Limb } from './arms';
import type { Point } from './gesture';
import { BODY, FULL_BALL } from './layout';
import { anatomyOf, bakeSkin, refine, type SkinMaps } from './skin';

type Side = 'left' | 'right';

/** Rig joints per finger from the knuckle out, with their MediaPipe indices. */
const CHAINS: [string, number][][] = [
  [
    ['thumb-metacarpal', 1],
    ['thumb-phalanx-proximal', 2],
    ['thumb-phalanx-distal', 3],
    ['thumb-tip', 4],
  ],
  ...(['index', 'middle', 'ring', 'pinky'] as const).map((finger, f): [string, number][] => {
    const base = 5 + f * 4;
    return [
      [`${finger}-finger-phalanx-proximal`, base],
      [`${finger}-finger-phalanx-intermediate`, base + 1],
      [`${finger}-finger-phalanx-distal`, base + 2],
      [`${finger}-finger-tip`, base + 3],
    ];
  }),
];
const PALM = [
  'wrist',
  'index-finger-metacarpal',
  'middle-finger-metacarpal',
  'ring-finger-metacarpal',
  'pinky-finger-metacarpal',
];
const SCALE = 1.2;
const DEG = Math.PI / 180;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const IDENTITY = new THREE.Quaternion();
const FORWARD = new THREE.Vector3(0, 0, 1);
/** Degrees a hand on the ball leans with the player's. */
const MOST_TURN = 30;

function basis(
  wrist: THREE.Vector3,
  index: THREE.Vector3,
  middle: THREE.Vector3,
  pinky: THREE.Vector3
): THREE.Quaternion {
  const up = middle.clone().sub(wrist).normalize();
  const normal = index.clone().sub(pinky).cross(up).normalize();
  const across = up.clone().cross(normal);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, normal));
}

interface Joint {
  bone: THREE.Object3D;
  /** Bind pose relative to the palm centre, in the palm's own frame. */
  p: THREE.Vector3;
  q: THREE.Quaternion;
}

class Rig {
  readonly joints = new Map<string, Joint>();
  readonly forearm: THREE.Object3D;
  constructor(readonly root: THREE.Object3D) {
    this.forearm = root.getObjectByName('forearm')!;
    const at = (name: string) => root.getObjectByName(name)!;
    const pos = (name: string) => at(name).position.clone();
    const inverse = basis(
      pos('wrist'),
      pos('index-finger-phalanx-proximal'),
      pos('middle-finger-phalanx-proximal'),
      pos('pinky-finger-phalanx-proximal')
    ).invert();
    const centre = pos('wrist').lerp(pos('middle-finger-phalanx-proximal'), 0.62);
    for (const name of [...PALM, ...CHAINS.flat().map(([n]) => n)]) {
      const bone = at(name);
      this.joints.set(name, {
        bone,
        p: bone.position.clone().sub(centre).applyQuaternion(inverse).multiplyScalar(SCALE),
        q: inverse.clone().multiply(bone.quaternion),
      });
    }
  }
}

/** Everything both hands share. Made once, at load. */
export interface HandKit {
  scenes: Record<Side, THREE.Object3D>;
  skin: THREE.Material;
  arm: THREE.Material;
  /** Worn on the shooting arm: see `HandModel.shoots`. */
  sleeve: THREE.Material;
  band: THREE.Material;
  /** Of the ball these hands hold. */
  ballRadius: number;
  /** One hand holds it by itself. */
  alone: boolean;
}

const skinMaterial = (maps: SkinMaps) =>
  new THREE.MeshPhysicalMaterial({
    map: maps.color,
    normalMap: maps.normal,
    roughnessMap: maps.rough,
    roughness: 1,
    // Skin is a little less shiny head-on than plastic, and glows softly at the edges.
    specularIntensity: 0.75,
    sheen: 0.35,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(0x6b3520),
  });

export async function loadHands(
  { band, sleeve }: Pick<HandKit, 'band' | 'sleeve'>,
  ballRadius: number,
  alone: boolean,
  fine: boolean
): Promise<HandKit> {
  const loader = new GLTFLoader();
  const [left, right] = await Promise.all(
    (['left', 'right'] as const).map(async (side) => (await loader.loadAsync(`/arcade/hand-${side}.glb`)).scene)
  );
  let maps: SkinMaps | null = null;
  for (const scene of [right, left]) {
    const found: THREE.SkinnedMesh[] = [];
    scene.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) found.push(o);
    });
    const [mesh] = found;
    const { bones, boneInverses } = mesh.skeleton;
    const anatomy = anatomyOf(mesh.skeleton);
    const wrist = bones.findIndex((b) => b.name === 'wrist');
    const forearm = new THREE.Bone();
    forearm.name = 'forearm';
    bones[wrist].parent!.add(forearm);
    const once = refine(mesh.geometry, anatomy, bones.length, 1);
    // Both hands are unwrapped the same way, so they share one skin.
    maps ??= await bakeSkin(once, anatomy, fine ? 1024 : 512);
    mesh.geometry = fine ? refine(mesh.geometry, anatomy, bones.length, 2) : once;
    mesh.bind(new THREE.Skeleton([...bones, forearm], [...boneInverses, boneInverses[wrist].clone()]), mesh.bindMatrix);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  }
  const arm = skinMaterial(armSkin(fine ? 1024 : 512));
  return { scenes: { left, right }, skin: skinMaterial(maps!), arm, sleeve, band, ballRadius, alone };
}

/** How far each finger fans out on the ball, thumb to little, towards the thumb. */
const FAN = [0, 0.24, 0.06, -0.13, -0.34];

export class HandModel {
  readonly group = new THREE.Group();
  /** The wrist joint. Everything else hangs off it. */
  readonly wrist = new THREE.Vector3(0, 1.1, 0);
  private readonly position = new THREE.Vector3();
  /** Unit vector out of the palm. */
  readonly palmNormal = new THREE.Vector3(0, 0, -1);
  /** Degrees the elbow is bent right now. */
  bend = 60;
  /** Whether this is the arm that shoots. */
  shoots = false;
  private readonly rigs = new Map<Side, Rig>();
  private readonly arm: ArmMesh;
  private readonly band: THREE.Mesh;
  private side: Side = 'right';
  private target: THREE.Quaternion | null = null;
  private readonly palm = new THREE.Quaternion();
  private readonly bones: THREE.Vector3[][] = CHAINS.map((c) => c.slice(1).map(() => new THREE.Vector3(0, 1, 0)));
  private readonly aims: THREE.Vector3[][] = CHAINS.map((c) => c.slice(1).map(() => new THREE.Vector3(0, 1, 0)));
  /** Unit vectors from the wrist to the elbow, and square to it towards the inside of the elbow. */
  private readonly down = new THREE.Vector3();
  private readonly inner = new THREE.Vector3();
  /** Degrees the player's elbow is bent, or null when it can't be seen. */
  private read: number | null = null;
  /** How far in front of `BODY` the player is standing, metres. */
  closer = 0;
  /** How far the elbow points out to the side: 0 straight down, 1 straight out. */
  private flare = 0.25;
  private flared: number | null = null;

  constructor(private readonly kit: HandKit) {
    this.band = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.056, 48, 10, true), kit.band);
    const p = this.band.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // Barrel the sweatband so it reads as padded cloth, and tuck its edges in.
      const y = p.getY(i) / 0.028;
      const puff = 1 + 0.1 * Math.sqrt(Math.max(0, 1 - y * y));
      p.setXYZ(i, p.getX(i) * puff * 0.0345, p.getY(i), p.getZ(i) * puff * 0.0272);
    }
    this.band.geometry.computeVertexNormals();
    this.band.castShadow = this.band.receiveShadow = true;
    this.arm = new ArmMesh(kit.arm);
    this.group.add(this.band, this.arm.mesh);
    this.group.visible = false;
    for (const side of ['left', 'right'] as const) {
      const scene = clone(kit.scenes[side]);
      scene.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh) o.material = kit.skin;
      });
      scene.visible = false;
      this.rigs.set(side, new Rig(scene));
      this.group.add(scene);
    }
  }

  /** The player's own arm, or null when their elbow can't be seen. */
  setArm(limb: Limb | null) {
    this.read = limb?.bend ?? null;
    this.flared = null;
    if (!limb) return;
    // Which way the elbow points, seen along the line from shoulder to wrist.
    const down = new THREE.Vector3().copy(limb.down);
    const elbow = down.clone().multiplyScalar(FOREARM);
    const shoulder = elbow
      .clone()
      .addScaledVector(down, UPPER * Math.cos(limb.bend * DEG))
      .addScaledVector(limb.inner as THREE.Vector3, UPPER * Math.sin(limb.bend * DEG))
      .normalize();
    elbow.addScaledVector(shoulder, -elbow.dot(shoulder));
    // A straight arm has no elbow to speak of.
    if (elbow.length() > 0.05) this.flared = elbow.x / elbow.length();
  }

  /**
   * Puts the hand on the ball and keeps it there. The tracked pose can't be used for
   * this: hands gripping thin air never quite match the ball, and the hand has to sag
   * and lag with its weight. `shooting` goes under and behind it, wrist laid back and
   * fingers fanned; the other hand just steadies the side. `turn`: degrees the
   * player's hand leans to the right.
   */
  hold(ball: THREE.Vector3, side: Side, shooting: boolean, turn = 0) {
    this.side = side;
    const s = side === 'right' ? 1 : -1;
    // A ball that fits one hand sits on it. A full-size one needs pushing from behind.
    const { alone } = this.kit;
    const palm = alone
      ? new THREE.Vector3(-0.32 * s, 0.8, -0.5)
      : shooting
        ? new THREE.Vector3(-0.2 * s, 0.5, -0.84)
        : new THREE.Vector3(-0.93 * s, 0.1, -0.3);
    const up = shooting ? new THREE.Vector3(0.05 * s, 0.86, 0.5) : new THREE.Vector3(-0.1 * s, 0.84, -0.5);
    if (alone) up.set(-0.25 * s, 0.5, 0.8);
    const round = -clamp(turn, -MOST_TURN, MOST_TURN) * DEG;
    palm.normalize().applyAxisAngle(FORWARD, round);
    up.applyAxisAngle(FORWARD, round);
    up.addScaledVector(palm, -up.dot(palm)).normalize();
    const normal = palm.clone().multiplyScalar(s);
    const across = up.clone().cross(normal);
    const pose = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, normal));
    if (!this.target) this.palm.copy(pose);
    this.target = pose;
    const wrist = this.rigs.get(side)!.joints.get('wrist')!.p;
    this.grip
      .copy(wrist)
      .applyQuaternion(pose)
      .add(ball)
      .addScaledVector(palm, -(this.kit.ballRadius + 0.02));
    this.holding = shooting ? 'under' : 'beside';
  }
  /** Where the wrist belongs while the hand is on the ball. */
  readonly grip = new THREE.Vector3();
  private holding: 'under' | 'beside' | null = null;

  /** Feed one tracker result. The webcam faces the player, so x flips and z carries over. */
  setPose(world: Point[], side: Side) {
    const v = (i: number) => new THREE.Vector3(-world[i].x, -world[i].y, world[i].z);
    this.side = side;
    this.holding = null;
    const fresh = !this.target;
    this.target = basis(v(0), v(5), v(9), v(17));
    CHAINS.forEach((chain, f) => {
      for (let i = 1; i < chain.length; i++) {
        this.aims[f][i - 1]
          .copy(v(chain[i][1]))
          .sub(v(chain[i - 1][1]))
          .normalize();
      }
    });
    if (fresh) {
      this.palm.copy(this.target);
      this.aims.forEach((row, f) => row.forEach((d, i) => this.bones[f][i].copy(d)));
    }
  }

  hide() {
    this.group.visible = false;
    this.arm.forget();
    this.target = null;
    this.holding = null;
  }

  update(dt: number, sight: Sight) {
    const rig = this.rigs.get(this.side);
    if (!rig || !this.target) return;
    const fresh = !this.group.visible;
    this.group.visible = true;
    for (const [side, r] of this.rigs) r.root.visible = side === this.side;
    const ease = 1 - Math.exp(-dt * 26);
    this.palm.slerp(this.target, ease);
    this.palmNormal.set(0, 0, this.side === 'right' ? 1 : -1).applyQuaternion(this.palm);

    const root = rig.joints.get('wrist')!.p;
    this.position.copy(root).applyQuaternion(this.palm).negate().add(this.wrist);

    const place = (name: string) => {
      const j = rig.joints.get(name)!;
      j.bone.position.copy(j.p).applyQuaternion(this.palm).add(this.position);
      j.bone.quaternion.copy(this.palm).multiply(j.q);
      j.bone.scale.setScalar(SCALE);
      return j;
    };
    PALM.forEach(place);
    const bind = new THREE.Vector3();
    const curl = new THREE.Quaternion();
    const rise = new THREE.Vector3(0, 1, 0).applyQuaternion(this.palm);
    const thumbwards = new THREE.Vector3(1, 0, 0).applyQuaternion(this.palm);
    const turn = new THREE.Quaternion();
    // The smaller the ball, the further the fingers close round it.
    const tight = FULL_BALL.radius / this.kit.ballRadius;
    CHAINS.forEach((chain, f) => {
      let from = place(chain[0][0]);
      const cursor = from.bone.position.clone();
      for (let i = 1; i < chain.length; i++) {
        const to = rig.joints.get(chain[i][0])!;
        bind.copy(to.p).sub(from.p);
        const length = bind.length();
        bind.normalize().applyQuaternion(this.palm);
        const aim = this.aims[f][i - 1];
        if (this.holding) {
          // Bend each segment a little further towards the ball than the last.
          if (f) {
            curl.setFromUnitVectors(bind, this.palmNormal);
            aim
              .copy(bind)
              .applyQuaternion(IDENTITY.clone().slerp(curl, (0.12 + i * 0.13) * tight))
              .addScaledVector(thumbwards, FAN[f] * (this.holding === 'under' ? 1 : 0.35))
              .normalize();
          } else {
            // Thumbs lie up the back of the ball, following its curve.
            aim
              .copy(bind)
              .addScaledVector(this.palmNormal, i * 0.22 - 0.75)
              .addScaledVector(rise, 0.55)
              .addScaledVector(thumbwards, this.holding === 'under' ? 0.35 : 0)
              .normalize();
          }
        }
        const dir = this.bones[f][i - 1].lerp(aim, ease).normalize();
        turn.setFromUnitVectors(bind, dir);
        // The joint at the base of the segment carries its rotation.
        from.bone.quaternion.copy(turn).multiply(this.palm).multiply(from.q);
        cursor.addScaledVector(dir, length);
        to.bone.position.copy(cursor);
        to.bone.quaternion.copy(turn).multiply(this.palm).multiply(to.q);
        to.bone.scale.setScalar(SCALE);
        from = to;
      }
    });

    this.reach(rig, dt, fresh, sight);
  }

  /**
   * The arm, from the wrist back to a shoulder just under the picture. The elbow is
   * bent exactly as far as the player's, and points out as far as theirs does.
   */
  private reach(rig: Rig, dt: number, fresh: boolean, sight: Sight) {
    const joint = rig.joints.get('wrist')!;
    const wrist = joint.bone.position;
    const s = this.side === 'right' ? 1 : -1;
    this.arm.mesh.material = this.shoots ? this.kit.sleeve : this.kit.arm;
    const reach = new THREE.Vector3(BODY.x * s + sight.lean, BODY.y, BODY.z - this.closer).sub(wrist);
    const bend = this.read ?? clamp(bendFor(reach.length()), 8, 120);
    const usual = this.holding === 'beside' ? 0.45 : 0.18;
    const flare = this.flared === null ? usual : clamp(this.flared * s, 0, 0.9) * 0.6 + usual * 0.4;
    // Elbows are read less often than the screen is drawn.
    const ease = fresh ? 1 : 1 - Math.exp(-dt * 22);
    this.bend += (bend - this.bend) * ease;
    this.flare += (flare - this.flare) * ease;

    const line = reach.normalize();
    const length = span(this.bend);
    const open = Math.acos(clamp((FOREARM ** 2 + length ** 2 - UPPER ** 2) / (2 * FOREARM * length), -1, 1));
    const out = new THREE.Vector3(this.flare * s, -Math.sqrt(1 - this.flare ** 2), 0);
    out.addScaledVector(line, -out.dot(line)).normalize();
    this.down.copy(line).multiplyScalar(Math.cos(open)).addScaledVector(out, Math.sin(open));
    this.inner.copy(line).addScaledVector(this.down, -line.dot(this.down)).normalize();

    // The cuff of the hand follows the forearm, so the skin bends at the wrist.
    const hang = new THREE.Vector3(0, -1, 0).applyQuaternion(this.palm);
    const swing = new THREE.Quaternion().setFromUnitVectors(hang, this.down);
    const cuff = rig.forearm;
    cuff.position.copy(wrist);
    cuff.quaternion.copy(swing).multiply(joint.bone.quaternion);
    cuff.scale.setScalar(SCALE);

    const back = new THREE.Vector3(0, 0, -s).applyQuaternion(this.palm).applyQuaternion(swing);
    const thumb = new THREE.Vector3(1, 0, 0).applyQuaternion(this.palm).applyQuaternion(swing);
    this.arm.update({ wrist, down: this.down, inner: this.inner, bend: this.bend, back, thumb, out: s, sight }, ease);
    this.band.position.copy(wrist).addScaledVector(this.down, 0.034);
    this.band.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3().crossVectors(this.down, back),
        this.down.clone().negate(),
        back.clone().negate()
      )
    );
  }
}
