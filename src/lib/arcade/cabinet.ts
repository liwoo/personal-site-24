/**
 * The machine and the room around it. Everything is real geometry (each wire of
 * the cage included) merged into one mesh per material, so the whole cabinet is
 * a handful of draw calls and its neighbours can share the same buffers.
 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BALL_COUNT, BOARD, CAGE, FENCE, FULL_BALL, HALF_WIDTH, RAMP, RIM, TRAY } from './layout';
import * as tex from './textures';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

type Finish = 'steel' | 'wire' | 'chrome' | 'body' | 'red' | 'rubber' | 'rim' | 'button' | 'coin' | 'slot' | 'lightbar';

class Builder {
  readonly parts = new Map<Finish, THREE.BufferGeometry[]>();

  add(finish: Finish, geometry: THREE.BufferGeometry, matrix?: THREE.Matrix4) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) g.applyMatrix4(matrix);
    for (const name of Object.keys(g.attributes))
      if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!this.parts.has(finish)) this.parts.set(finish, []);
    this.parts.get(finish)!.push(g);
  }

  box(finish: Finish, size: [number, number, number], at: [number, number, number], radius = 0.004, tilt = 0) {
    const m = new THREE.Matrix4().makeRotationX(tilt).setPosition(...at);
    this.add(finish, new RoundedBoxGeometry(...size, 3, Math.min(radius, Math.min(...size) / 2.01)), m);
  }

  private along(a: THREE.Vector3, b: THREE.Vector3) {
    const dir = b.clone().sub(a);
    const length = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
    return { length, matrix: new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)) };
  }

  /** Round bar. */
  rod(finish: Finish, a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 12) {
    const { length, matrix } = this.along(a, b);
    this.add(finish, new THREE.CylinderGeometry(r, r, length, sides, 1, sides < 8), matrix);
  }

  /** Square section tube with softened edges, for the frame. */
  beam(finish: Finish, a: THREE.Vector3, b: THREE.Vector3, w = 0.032) {
    const { length, matrix } = this.along(a, b);
    this.add(finish, new RoundedBoxGeometry(w, length + w, w, 2, 0.004), matrix);
  }

  meshes(materials: Record<Finish, THREE.Material>): THREE.Mesh[] {
    return [...this.parts].map(([finish, list]) => {
      const mesh = new THREE.Mesh(mergeGeometries(list)!, materials[finish]);
      mesh.castShadow = finish !== 'lightbar';
      mesh.receiveShadow = true;
      mesh.name = finish;
      return mesh;
    });
  }
}

/** Range of `t` where a line stays inside a convex polygon, in the polygon's 2D space. */
function clip(poly: [number, number][], ox: number, oy: number, dx: number, dy: number): [number, number] | null {
  const hits: number[] = [];
  poly.forEach(([ax, ay], i) => {
    const [bx, by] = poly[(i + 1) % poly.length];
    const ex = bx - ax;
    const ey = by - ay;
    const det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-9) return;
    const t = ((ax - ox) * ey - (ay - oy) * ex) / det;
    const u = ((ax - ox) * dy - (ay - oy) * dx) / det;
    if (u >= -1e-6 && u <= 1 + 1e-6) hits.push(t);
  });
  if (hits.length < 2) return null;
  const lo = Math.min(...hits);
  const hi = Math.max(...hits);
  return hi - lo > 0.01 ? [lo, hi] : null;
}

/** Welded mesh filling a polygon; `at` maps its 2D space into the scene. */
function weld(
  b: Builder,
  poly: [number, number][],
  pitch: number,
  r: number,
  at: (u: number, v: number) => THREE.Vector3
) {
  const us = poly.map((p) => p[0]);
  const vs = poly.map((p) => p[1]);
  for (let u = Math.min(...us) + pitch / 2; u < Math.max(...us); u += pitch) {
    const s = clip(poly, u, 0, 0, 1);
    if (s) b.rod('wire', at(u, s[0]), at(u, s[1]), r, 5);
  }
  for (let v = Math.min(...vs) + pitch / 2; v < Math.max(...vs); v += pitch) {
    const s = clip(poly, 0, v, 1, 0);
    if (s) b.rod('wire', at(s[0], v), at(s[1], v), r, 5);
  }
}

function buildFrame(): Builder {
  const b = new Builder();
  const W = HALF_WIDTH + 0.022;
  const wing = 0.115;
  const X = W + wing;
  const { frontBottomZ: fz, frontTopZ: tz, backZ: bz, top } = CAGE;

  // Front cabinet: two wings, door panel, plinth.
  for (const s of [-1, 1]) {
    b.box('body', [wing, 0.76, 0.66], [s * (W + wing / 2), 0.49, -0.31], 0.022);
    b.box('red', [wing - 0.012, 0.014, 0.6], [s * (W + wing / 2), 0.876, -0.31], 0.006);
    // Dome button in a chrome bezel.
    const x = s * (W + wing / 2);
    const ring = new THREE.TorusGeometry(0.032, 0.006, 12, 40).rotateX(Math.PI / 2);
    b.add('chrome', ring, new THREE.Matrix4().setPosition(x, 0.886, -0.09));
    const dome = new THREE.SphereGeometry(0.03, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1);
    b.add('button', dome, new THREE.Matrix4().setPosition(x, 0.884, -0.09));
    for (const [dx, dz] of [
      [-0.045, 0.27],
      [0.045, 0.27],
      [-0.045, -0.27],
      [0.045, -0.27],
    ]) {
      const screw = new THREE.SphereGeometry(0.005, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      b.add('chrome', screw, new THREE.Matrix4().setPosition(x + dx, 0.883, -0.31 + dz));
    }
  }
  b.box('body', [W * 2, 0.54, 0.6], [0, 0.38, -0.32], 0.004);
  b.box('body', [0.72, 0.47, 0.012], [0, 0.37, -0.016], 0.006);
  b.box('steel', [X * 2 - 0.02, 0.05, 0.64], [0, 0.1, -0.31], 0.01);

  // Door hardware: lock, hinges, rivets and two coin mechs.
  b.rod('chrome', V(0.31, 0.3, -0.012), V(0.31, 0.3, 0.002), 0.012, 24);
  b.box('slot', [0.003, 0.012, 0.002], [0.31, 0.3, 0.0025], 0.0005);
  for (const y of [0.22, 0.53]) b.rod('steel', V(0.352, y - 0.03, -0.006), V(0.352, y + 0.03, -0.006), 0.007, 12);
  for (const x of [-0.045, 0.055]) {
    b.box('coin', [0.082, 0.148, 0.014], [x, 0.475, -0.004], 0.006);
    b.box('slot', [0.05, 0.05, 0.006], [x, 0.508, 0.002], 0.003);
    b.box('chrome', [0.034, 0.04, 0.012], [x, 0.508, 0.004], 0.005);
    b.box('slot', [0.0035, 0.028, 0.004], [x, 0.51, 0.0095], 0.0005);
    b.box('slot', [0.044, 0.034, 0.006], [x, 0.436, 0.001], 0.004);
    b.rod('chrome', V(x + 0.028, 0.475, 0), V(x + 0.028, 0.475, 0.008), 0.0045, 14);
  }

  // Chrome ball rail across the tray.
  const railZ = TRAY.front + 0.045;
  b.rod('chrome', V(-W, TRAY.railY - 0.016, railZ), V(W, TRAY.railY - 0.016, railZ), 0.0135, 28);
  for (const s of [-1, 1]) {
    b.rod(
      'chrome',
      V(s * (W - 0.004), TRAY.railY - 0.016, railZ),
      V(s * (W - 0.02), TRAY.railY - 0.016, railZ),
      0.024,
      28
    );
    b.rod('chrome', V(s * 0.36, 0.655, railZ), V(s * 0.36, TRAY.railY - 0.016, railZ), 0.007, 16);
  }
  b.box('body', [W * 2, 0.095, 0.05], [0, 0.635, -0.03], 0.008);

  // Back half: legs and lower frame.
  const deckY = (z: number) =>
    RAMP.frontY + ((RAMP.frontZ - z) / (RAMP.frontZ - RAMP.backZ)) * (RAMP.backY - RAMP.frontY);
  for (const s of [-1, 1]) {
    const x = s * W;
    b.beam('steel', V(x, 0.12, bz), V(x, top, bz));
    b.beam('steel', V(x, 0.12, -1.5), V(x, deckY(-1.5) - 0.03, -1.5));
    b.beam('steel', V(x, 0.12, -0.62), V(x, 0.12, bz));
    b.beam('steel', V(x, 0.14, -0.7), V(x, deckY(-1.45) - 0.05, -1.47), 0.024);
    b.beam('steel', V(x, deckY(fz) - 0.03, fz), V(x, deckY(bz) - 0.03, bz));
    b.beam('steel', V(x, 0.86, fz), V(x, top, tz));
    b.beam('steel', V(x, top, tz), V(x, top, bz));
    b.beam('steel', V(x, FENCE.top, FENCE.z), V(x, FENCE.top, bz), 0.022);
    // Clamp plates where the sloped post meets the wing and the fence.
    b.box('steel', [0.012, 0.1, 0.07], [x + s * 0.02, 0.92, fz - 0.01], 0.004);
    b.box('steel', [0.012, 0.07, 0.07], [x + s * 0.02, FENCE.top, FENCE.z], 0.004);
    const side: [number, number][] = [
      [fz, deckY(fz)],
      [tz, top],
      [bz, top],
      [bz, deckY(bz)],
    ];
    weld(b, side, 0.052, 0.0016, (z, y) => V(x, y, z));
    // Casters.
    for (const z of [-0.06, -0.56, bz + 0.04]) {
      b.rod('chrome', V(x * 0.97, 0.075, z), V(x * 0.97, 0.12, z), 0.009, 12);
      b.box('steel', [0.034, 0.03, 0.05], [x * 0.97, 0.066, z], 0.006);
      b.rod('rubber', V(x * 0.97 - 0.011, 0.034, z), V(x * 0.97 + 0.011, 0.034, z), 0.034, 28);
    }
  }
  b.beam('steel', V(-W, top, bz), V(W, top, bz));
  b.beam('steel', V(-W, top, tz), V(W, top, tz));
  b.beam('steel', V(-W, 0.12, bz), V(W, 0.12, bz));
  weld(
    b,
    [
      [-W, tz],
      [W, tz],
      [W, bz],
      [-W, bz],
    ],
    0.052,
    0.0016,
    (x, z) => V(x, top, z)
  );

  // Fence: square frame, close-set verticals, foam-covered top bar.
  const F = HALF_WIDTH;
  b.rod('rubber', V(-F, FENCE.top, FENCE.z), V(F, FENCE.top, FENCE.z), 0.021, 24);
  b.beam('steel', V(-F, FENCE.bottom, FENCE.z), V(F, FENCE.bottom, FENCE.z), 0.018);
  for (let x = -F + 0.05; x < F; x += 0.05)
    b.rod('wire', V(x, FENCE.bottom, FENCE.z), V(x, FENCE.top, FENCE.z), 0.0026, 8);
  for (const y of [1.185, 1.27]) b.rod('wire', V(-F, y, FENCE.z), V(F, y, FENCE.z), 0.0026, 8);

  // Backboard frame and back panel.
  b.box('body', [W * 2, top - 0.9, 0.02], [0, (top + 0.9) / 2, bz + 0.03], 0.004);
  const hw = BOARD.halfWidth + 0.012;
  for (const s of [-1, 1])
    b.beam('steel', V(s * hw, BOARD.bottom, BOARD.z - 0.018), V(s * hw, BOARD.top, BOARD.z - 0.018), 0.026);
  for (const y of [BOARD.bottom, BOARD.top])
    b.beam('steel', V(-hw, y, BOARD.z - 0.018), V(hw, y, BOARD.z - 0.018), 0.026);

  // Ring, bracket and net hooks.
  const ring = new THREE.TorusGeometry(RIM.radius, RIM.tube, 20, 96).rotateX(Math.PI / 2);
  b.add('rim', ring, new THREE.Matrix4().setPosition(RIM.x, RIM.y, RIM.z));
  const plateZ = BOARD.z + 0.004;
  b.box('rim', [0.13, 0.11, 0.008], [0, RIM.y - 0.03, plateZ], 0.004);
  const reach = RIM.z - RIM.radius - BOARD.z;
  b.box('rim', [0.1, 0.012, reach + 0.01], [0, RIM.y - 0.008, BOARD.z + reach / 2], 0.004);
  for (const s of [-1, 1]) {
    b.rod('rim', V(s * 0.045, RIM.y - 0.07, plateZ), V(s * 0.055, RIM.y - 0.006, RIM.z - RIM.radius * 0.9), 0.005, 12);
    for (const y of [0.012, -0.07])
      b.rod('chrome', V(s * 0.05, RIM.y + y, plateZ), V(s * 0.05, RIM.y + y, plateZ + 0.008), 0.0065, 6);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const hook = new THREE.TorusGeometry(0.0085, 0.0018, 6, 14).rotateY(-a);
    b.add(
      'rim',
      hook,
      new THREE.Matrix4().setPosition(RIM.x + Math.cos(a) * RIM.radius, RIM.y - 0.012, RIM.z + Math.sin(a) * RIM.radius)
    );
  }

  // Light bar on the roof.
  b.box('steel', [0.84, 0.05, 0.07], [0, top + 0.05, tz + 0.02], 0.01);
  b.box('lightbar', [0.78, 0.03, 0.012], [0, top + 0.05, tz + 0.058], 0.005);
  return b;
}

export interface Cabinet {
  group: THREE.Group;
  leds: tex.LedBoard;
  /** Colours the string of lights; `t` in seconds. */
  chase: (t: number, mode: 'idle' | 'play' | 'fire' | 'score') => void;
  /** Pulses the backlight behind the backboard, 0..1. */
  flare: (level: number) => void;
  netMaterial: THREE.Material;
  makeBall: () => THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  /** Terry cloth for the wristbands. */
  band: THREE.Material;
  /** Compression sleeve. */
  sleeve: THREE.Material;
}

export async function buildScene(
  scene: THREE.Scene,
  ballRadius: number,
  ballSize: number,
  onProgress: (v: number) => void
): Promise<Cabinet> {
  const powder = tex.powderCoat();
  powder.repeat.set(3, 3);
  const materials: Record<Finish, THREE.Material> = {
    steel: new THREE.MeshPhysicalMaterial({
      color: 0x18181b,
      roughness: 0.4,
      metalness: 0.45,
      normalMap: powder,
      normalScale: new THREE.Vector2(0.35, 0.35),
    }),
    wire: new THREE.MeshStandardMaterial({ color: 0x2c2c30, roughness: 0.34, metalness: 0.8 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.09, metalness: 1 }),
    body: new THREE.MeshPhysicalMaterial({
      color: 0x101013,
      roughness: 0.46,
      metalness: 0,
      clearcoat: 0.8,
      clearcoatRoughness: 0.22,
      normalMap: powder,
      normalScale: new THREE.Vector2(0.2, 0.2),
    }),
    red: new THREE.MeshPhysicalMaterial({ color: 0xa30f0c, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.08 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0e0e0f, roughness: 0.88 }),
    rim: new THREE.MeshPhysicalMaterial({
      color: 0xd8380a,
      roughness: 0.34,
      metalness: 0.25,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
    }),
    button: new THREE.MeshPhysicalMaterial({
      color: 0x0a3cff,
      roughness: 0.15,
      clearcoat: 1,
      emissive: 0x0a4dff,
      emissiveIntensity: 1.1,
    }),
    coin: new THREE.MeshStandardMaterial({
      color: 0xb9bcc2,
      roughness: 0.28,
      metalness: 1,
      normalMap: powder,
      normalScale: new THREE.Vector2(0.25, 0.25),
    }),
    slot: new THREE.MeshStandardMaterial({ color: 0x030303, roughness: 0.6 }),
    lightbar: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x3a9bff, emissiveIntensity: 9 }),
  };
  const group = new THREE.Group();
  const frame = buildFrame().meshes(materials);
  group.add(...frame);
  onProgress(0.25);
  await new Promise((r) => setTimeout(r));

  // Printed parts.
  const gloss = (map: THREE.Texture, extra: THREE.MeshPhysicalMaterialParameters = {}) =>
    new THREE.MeshPhysicalMaterial({ map, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.09, ...extra });
  const printed = new THREE.Group();
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(BOARD.halfWidth * 2, BOARD.top - BOARD.bottom),
    // Backlit print: a little of the artwork glows on its own.
    gloss(tex.backboardArt(), { clearcoat: 0.45, clearcoatRoughness: 0.14 })
  );
  const boardMaterial = board.material as THREE.MeshPhysicalMaterial;
  boardMaterial.emissive.set(0xffffff);
  boardMaterial.emissiveMap = boardMaterial.map;
  boardMaterial.emissiveIntensity = 0.16;
  board.position.set(0, (BOARD.top + BOARD.bottom) / 2, BOARD.z + 0.001);
  printed.add(board);
  const rampLength = Math.hypot(RAMP.backZ - RAMP.frontZ, RAMP.backY - RAMP.frontY);
  const slope = Math.atan2(RAMP.backY - RAMP.frontY, RAMP.frontZ - RAMP.backZ);
  const ramp = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF_WIDTH * 2, rampLength),
    gloss(tex.rampArt(), { color: 0xd8d8d8, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3 })
  );
  ramp.position.set(0, (RAMP.frontY + RAMP.backY) / 2, (RAMP.frontZ + RAMP.backZ) / 2);
  ramp.rotation.x = -Math.PI / 2 + slope;
  printed.add(ramp);
  const trayLength = Math.hypot(TRAY.front - TRAY.back, TRAY.floorBack - TRAY.floorFront);
  const tray = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF_WIDTH * 2, trayLength),
    new THREE.MeshPhysicalMaterial({ color: 0x7e0b09, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.15 })
  );
  tray.position.set(0, (TRAY.floorFront + TRAY.floorBack) / 2, (TRAY.front + TRAY.back) / 2);
  tray.rotation.x = -Math.PI / 2 + Math.atan2(TRAY.floorBack - TRAY.floorFront, TRAY.front - TRAY.back);
  printed.add(tray);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.075), gloss(tex.apronArt()));
  apron.position.set(0, 0.635, -0.0045);
  printed.add(apron);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.18), gloss(tex.doorArt()));
  door.position.set(-0.02, 0.27, -0.0095);
  printed.add(door);
  for (const mesh of printed.children) mesh.receiveShadow = true;
  group.add(printed);
  onProgress(0.45);
  await new Promise((r) => setTimeout(r));

  // LED module, sitting proud of the board behind tinted acrylic.
  const leds = new tex.LedBoard();
  const ledMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x020202,
    roughness: 0.16,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    emissive: 0xffffff,
    emissiveMap: leds.texture,
    emissiveIntensity: 5,
  });
  const ledPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.772, 0.2412), ledMaterial);
  const boardHeight = BOARD.top - BOARD.bottom;
  ledPanel.position.set(0, BOARD.top - boardHeight * (0.172 + 0.1075), BOARD.z + 0.004);
  group.add(ledPanel);

  // String lights round the board.
  const spots: THREE.Vector3[] = [];
  const bx = BOARD.halfWidth + 0.034;
  const [y0, y1] = [BOARD.bottom - 0.02, BOARD.top + 0.034];
  const gap = 0.036;
  for (let y = y0; y < y1; y += gap) spots.push(V(-bx, y, BOARD.z + 0.012));
  for (let x = -bx; x < bx; x += gap) spots.push(V(x, y1, BOARD.z + 0.012));
  for (let y = y1; y > y0; y -= gap) spots.push(V(bx, y, BOARD.z + 0.012));
  const bulbs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.0062, 8, 5),
    new THREE.MeshBasicMaterial(),
    spots.length
  );
  const m = new THREE.Matrix4();
  const hues = [0xff1a10, 0x18ff50, 0x2050ff, 0xffa010].map((c) => new THREE.Color(c));
  const dim = new THREE.Color();
  spots.forEach((p, i) => {
    bulbs.setMatrixAt(i, m.setPosition(p));
    bulbs.setColorAt(i, hues[i % 4]);
  });
  group.add(bulbs);
  const chase: Cabinet['chase'] = (t, mode) => {
    for (let i = 0; i < spots.length; i++) {
      let level: number;
      if (mode === 'score') level = (i + Math.floor(t * 16)) % 2 ? 9 : 1;
      else if (mode === 'fire') level = 1.6 + 11 * Math.max(0, Math.cos((i / 8 - t * 2.6) * Math.PI * 2)) ** 2;
      else if (mode === 'play') level = 1.3 + 7 * Math.max(0, Math.cos((i / 12 - t * 1.6) * Math.PI * 2)) ** 3;
      else level = 2.2 + 3.2 * Math.max(0, Math.sin(i * 0.9 + t * 1.8));
      bulbs.setColorAt(i, dim.copy(hues[i % 4]).multiplyScalar(level));
    }
    bulbs.instanceColor!.needsUpdate = true;
  };
  scene.add(group);

  // Balls.
  const maps = await tex.ballMaps(ballSize);
  onProgress(0.8);
  const ballGeometry = new THREE.SphereGeometry(ballRadius, 64, 40);
  const makeBall = () => {
    const mesh = new THREE.Mesh(
      ballGeometry,
      new THREE.MeshPhysicalMaterial({
        map: maps.color,
        normalMap: maps.normal,
        roughnessMap: maps.rough,
        roughness: 1,
        metalness: 0,
        normalScale: new THREE.Vector2(0.9, 0.9),
        sheen: 0.12,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color(0x8a8f99),
        // Only the pale seams and lettering light up when it's on fire.
        emissive: 0xff5a14,
        emissiveMap: maps.color,
        emissiveIntensity: 0,
      })
    );
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };

  buildRoom(scene, frame, printed, ledPanel, bulbs, makeBall, ballRadius);
  onProgress(0.9);

  const cloth = tex.knit();
  cloth.repeat.set(5, 2);
  const ribs = tex.knit();
  ribs.repeat.set(10, 22);
  return {
    group,
    leds,
    chase,
    flare: (level) => {
      boardMaterial.emissiveIntensity = 0.16 + level * 0.5;
    },
    makeBall,
    netMaterial: new THREE.MeshPhysicalMaterial({
      color: 0xf1efe9,
      roughness: 0.75,
      sheen: 0.5,
      sheenColor: new THREE.Color(0xffffff),
    }),
    band: new THREE.MeshPhysicalMaterial({
      color: 0x9a5206,
      roughness: 0.95,
      normalMap: cloth,
      normalScale: new THREE.Vector2(1.2, 1.2),
      sheen: 0.4,
      sheenColor: new THREE.Color(0xd89121),
    }),
    sleeve: new THREE.MeshPhysicalMaterial({
      map: tex.sleeveArt(),
      roughness: 0.62,
      normalMap: ribs,
      normalScale: new THREE.Vector2(0.22, 0.22),
      sheen: 0.45,
      sheenRoughness: 0.4,
      sheenColor: new THREE.Color(0x3a3f4a),
    }),
  };
}

/** A dark arcade: polished floor, a row of sister machines, neon and a far wall. */
function buildRoom(
  scene: THREE.Scene,
  frame: THREE.Mesh[],
  printed: THREE.Group,
  leds: THREE.Mesh,
  bulbs: THREE.InstancedMesh,
  makeBall: () => THREE.Mesh,
  ballRadius: number
) {
  const slab = tex.concrete();
  for (const map of Object.values(slab)) map.repeat.set(7, 7);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshPhysicalMaterial({
      map: slab.color,
      roughnessMap: slab.rough,
      roughness: 1,
      normalMap: slab.normal,
      normalScale: new THREE.Vector2(0.12, 0.12),
      clearcoat: 0.5,
      clearcoatRoughness: 0.12,
    })
  );
  floor.name = 'floor';
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const wallMaterial = new THREE.MeshStandardMaterial({
    color: 0x17151c,
    roughness: 0.85,
    normalMap: slab.normal,
    normalScale: new THREE.Vector2(0.4, 0.4),
  });
  const wall = (w: number, h: number, at: [number, number, number], turn = 0) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMaterial);
    mesh.position.set(...at);
    mesh.rotation.y = turn;
    mesh.receiveShadow = true;
    scene.add(mesh);
  };
  wall(18, 4.4, [0, 2.2, -3.4]);
  wall(18, 4.4, [-8, 2.2, 3], Math.PI / 2);
  wall(18, 4.4, [8, 2.2, 3], -Math.PI / 2);
  wall(18, 4.4, [0, 2.2, 8], Math.PI);
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshStandardMaterial({ color: 0x0a0a0d, roughness: 0.95 })
  );
  ceiling.position.set(0, 4.2, 2);
  ceiling.rotation.x = Math.PI / 2;
  scene.add(ceiling);

  // Neon tubes: they light the scene through the environment map.
  const neon = (color: number, power: number, a: THREE.Vector3, b: THREE.Vector3, r = 0.014) => {
    const tube = new THREE.Mesh(
      new THREE.CapsuleGeometry(r, a.distanceTo(b), 6, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) })
    );
    tube.position.copy(a).add(b).multiplyScalar(0.5);
    tube.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
    scene.add(tube);
  };
  for (const [y, c, p] of [
    [3.05, 0xff2a6a, 7],
    [3.17, 0xff7a1a, 7],
    [3.29, 0x2a7bff, 9],
  ] as const) {
    neon(c, p, V(-6.5, y, -3.34), V(6.5, y, -3.34));
  }
  for (const x of [-4.4, -1.5, 1.5, 4.4]) neon(0xffe3c0, 11, V(x, 4.12, -0.5), V(x, 4.12, 4.5), 0.03);
  neon(0x24d6ff, 8, V(-7.9, 0.15, -3), V(-7.9, 0.15, 6));
  neon(0xff3aa0, 8, V(7.9, 0.15, -3), V(7.9, 0.15, 6));

  // Sister machines either side, sharing geometry with the hero.
  const places = [-2.95, -1.475, 1.475, 2.95];
  // Their balls never move, so they're one draw call with far fewer triangles.
  const spare = makeBall().material as THREE.Material;
  const balls = new THREE.InstancedMesh(
    new THREE.SphereGeometry(ballRadius, 32, 20),
    spare,
    places.length * BALL_COUNT
  );
  balls.receiveShadow = true;
  balls.frustumCulled = false;
  const put = new THREE.Object3D();
  scene.add(balls);
  for (const [n, x] of places.entries()) {
    const copy = new THREE.Group();
    for (const mesh of [...frame, ...printed.children, leds] as THREE.Mesh[]) {
      const twin = new THREE.Mesh(mesh.geometry, mesh.material);
      twin.position.copy(mesh.position);
      twin.quaternion.copy(mesh.quaternion);
      twin.receiveShadow = true;
      copy.add(twin);
    }
    for (let i = 0; i < BALL_COUNT; i++) {
      const back = i > 2;
      put.position.set(
        x + ((i % 3) - 1) * 0.26 + (back ? 0.13 : 0),
        (back ? 0.812 : 0.788) - (FULL_BALL.radius - ballRadius),
        back ? -0.47 : -0.225
      );
      put.rotation.set(i * 1.7, i * 2.3 + x, i);
      put.updateMatrix();
      balls.setMatrixAt(n * BALL_COUNT + i, put.matrix);
    }
    const string = new THREE.InstancedMesh(bulbs.geometry, bulbs.material, bulbs.count);
    string.instanceMatrix = bulbs.instanceMatrix;
    string.instanceColor = bulbs.instanceColor;
    copy.add(string);
    copy.name = 'sister';
    copy.position.x = x;
    scene.add(copy);
    // Nothing on them moves either.
    copy.updateMatrixWorld(true);
    copy.traverse((o) => (o.matrixAutoUpdate = false));
  }
}
