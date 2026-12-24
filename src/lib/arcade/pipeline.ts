/**
 * Renderer and post-processing. WebGPU where the browser has it, WebGL 2
 * otherwise: same scene, same shaders. Pre-pass (normals, depth, motion) feeds
 * ground-truth ambient occlusion and temporal anti-aliasing; bloom picks up
 * anything brighter than white; then tone mapping and a light camera grade.
 */
import * as THREE from 'three/webgpu';
import {
  builtinAOContext,
  float,
  mix,
  mrt,
  normalView,
  packNormalToRGB,
  pass,
  renderOutput,
  sample,
  screenUV,
  smoothstep,
  uniform,
  unpackRGBToNormal,
  vec3,
  vec4,
  velocity,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { film } from 'three/addons/tsl/display/FilmNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { isPhone } from './device';

/** From best to cheapest. The game steps down if frames run long. */
interface Tier {
  pixels: number;
  occlusion: boolean;
}
const TIERS: Tier[] = [
  { pixels: 1.9e6, occlusion: true },
  { pixels: 1.3e6, occlusion: true },
  { pixels: 1.1e6, occlusion: false },
  { pixels: 0.7e6, occlusion: false },
];

export class Pipeline {
  private readonly post: THREE.RenderPipeline;
  private tier = 0;
  private slow = 0;
  private samples: number[] = [];
  private built: boolean | null = null;
  private disposables: { dispose: () => void }[] = [];
  /** 0..1, darkens the frame edges and lifts exposure on a big score. */
  readonly flash = uniform(0);

  private constructor(
    readonly renderer: THREE.WebGPURenderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly grain: number
  ) {
    this.post = new THREE.RenderPipeline(renderer);
    this.post.outputColorTransform = false;
    // Phones start lower: on a small screen it's the same picture, and it's a cooler phone to hold.
    if (matchMedia('(pointer: coarse)').matches) this.tier = isPhone() ? 2 : 1;
    this.build();
  }

  static async create(
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    reducedMotion: boolean
  ) {
    // `?renderer=webgl` forces the fallback, for testing it on a WebGPU browser.
    const forceWebGL = new URLSearchParams(location.search).get('renderer') === 'webgl';
    const renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      forceWebGL,
    });
    await renderer.init();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.82;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    return new Pipeline(renderer, canvas, scene, camera, reducedMotion ? 0 : 0.055);
  }

  get backend(): 'webgpu' | 'webgl2' {
    return (this.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
  }

  private build() {
    const { occlusion } = TIERS[this.tier];
    if (this.built === occlusion) return;
    this.built = occlusion;
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    const { scene, camera } = this;

    const pre = pass(scene, camera);
    pre.transparent = false;
    pre.setMRT(mrt({ output: packNormalToRGB(normalView), velocity }));
    const depth = pre.getTextureNode('depth');
    const beauty = pass(scene, camera);
    this.disposables.push(pre, beauty);
    if (occlusion) {
      const normal = sample((at) => unpackRGBToNormal(pre.getTextureNode().sample(at)));
      const occluder = ao(depth, normal, camera);
      occluder.resolutionScale = 0.5;
      occluder.radius.value = 0.16;
      occluder.thickness.value = 0.6;
      beauty.contextNode = builtinAOContext(occluder.getTextureNode().sample(screenUV).r);
      this.disposables.push(occluder);
    }
    const smooth = traa(beauty, depth, pre.getTextureNode('velocity'), camera);
    const glow = bloom(smooth, 0.24, 0.5, 1.6);
    this.disposables.push(smooth, glow);

    const edge = screenUV.sub(0.5).length();
    const vignette = float(1).sub(smoothstep(0.38, 0.95, edge).mul(0.62));
    const lit = smooth.rgb.add(glow.rgb).mul(vignette).mul(this.flash.mul(0.35).add(1));
    const graded = renderOutput(vec4(lit, 1));
    // Slightly cool shadows, warm highlights.
    const luma = graded.rgb.dot(vec3(0.2126, 0.7152, 0.0722));
    const tinted = graded.rgb.mul(mix(vec3(0.985, 0.995, 1.03), vec3(1.02, 1, 0.97), luma));
    this.post.outputNode = this.grain ? film(vec4(tinted, 1), float(this.grain)) : vec4(tinted, 1);
    this.post.needsUpdate = true;
  }

  resize(width: number, height: number) {
    const native = Math.min(2, devicePixelRatio || 1);
    const budget = Math.sqrt(TIERS[this.tier].pixels / Math.max(1, width * height));
    this.renderer.setPixelRatio(Math.min(native, budget));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Watches frame times and trades resolution, then occlusion, for smoothness. */
  watch(dt: number) {
    this.samples.push(dt);
    if (this.samples.length < 50) return;
    const median = this.samples.sort((a, b) => a - b)[25];
    this.samples = [];
    this.slow = median > 1 / 46 ? this.slow + 1 : 0;
    if (this.slow < 2 || this.tier >= TIERS.length - 1) return;
    this.slow = 0;
    this.tier++;
    this.build();
    this.resize(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  render() {
    this.post.render();
  }

  get quality() {
    return this.tier;
  }

  dispose() {
    this.disposables.forEach((d) => d.dispose());
    this.post.dispose();
    this.renderer.dispose();
  }
}
