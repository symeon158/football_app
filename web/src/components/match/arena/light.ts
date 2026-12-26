/**
 * Light and picture: floodlights with one crisp set of shadows that follows the play, reflections
 * from a ring of stadium lamps, and the finishing touches a TV picture has (glow around bright
 * lights, colour grading, a soft vignette). Browser-only (three.js, no React).
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import { Lens } from "./lens";

/** The floodlights: the way to them (length 1), their colour and their strength. The first throws the sharp shadows. */
export const LAMPS = [
  { to: new THREE.Vector3(-0.42, 1, 0.62).normalize(), colour: new THREE.Color("#fff7ea"), power: 2.7 }, // over the main stand
  { to: new THREE.Vector3(38, 46, -52).normalize(), colour: new THREE.Color("#dfeaff"), power: 1.35 }, // from the other side: edges of players stand out from the grass
  { to: new THREE.Vector3(-60, 38, -20).normalize(), colour: new THREE.Color("#e8f0ff"), power: 0.55 },
];
const KEY = LAMPS[0].to;
/** The night sky above and the pitch below. */
const SKY = { above: new THREE.Color("#b9cdf5"), below: new THREE.Color("#2d4420"), power: 0.75 };
/** Whoever stands on the floodlit grass gets a good part of the light back from below: under the brow, the chin and the arms. */
const BOUNCE = new THREE.Color(0.18, 0.18, 0.125);
/** What the surroundings (see `reflect`) add on something that faces up, and on something that faces sideways. */
const AROUND = { up: new THREE.Color(0.206, 0.21, 0.221), side: new THREE.Color(0.124, 0.127, 0.134) };
/** The same for the grass, which is flat: the light of each lamp, and what comes from all around. */
export const GROUND = { lamps: LAMPS.map((l) => l.colour.clone().multiplyScalar(l.power / Math.PI)), around: SKY.above.clone().multiplyScalar(SKY.power / Math.PI).add(AROUND.up) };
const SHADOW = { size: 2048, reach: 25 };

/** Light on something matt that faces `n`, for what never moves: worked out once instead of for every pixel. */
export function lightOn(n: THREE.Vector3, out: THREE.Color) {
  const flat = Math.sqrt(Math.max(0, 1 - n.y * n.y)), up = Math.max(0, n.y), c = new THREE.Color();
  out.copy(SKY.below).lerp(SKY.above, 0.5 + n.y / 2).multiplyScalar(SKY.power / Math.PI);
  for (const l of LAMPS) out.add(c.copy(l.colour).multiplyScalar((l.power * Math.max(0, n.dot(l.to))) / Math.PI));
  return out.add(c.copy(AROUND.up).multiplyScalar(up * up)).add(c.copy(AROUND.side).multiplyScalar(flat * flat));
}

export class Floodlights {
  readonly group = new THREE.Group();
  private readonly key: THREE.DirectionalLight;
  private env: THREE.WebGLRenderTarget | null = null;
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly at = new THREE.Vector3();

  /** `reflections` cost a computer without a graphics card too much: it gets plain, brighter light. */
  constructor(gl: THREE.WebGLRenderer, scene: THREE.Scene, { shadows, reflections }: { shadows: boolean; reflections: boolean }) {
    const [key, rim, left] = LAMPS.map((l) => {
      const d = new THREE.DirectionalLight(l.colour, l.power);
      d.position.copy(l.to).multiplyScalar(80);
      return d;
    });
    this.key = key;
    key.castShadow = shadows;
    key.shadow.mapSize.set(SHADOW.size, SHADOW.size);
    const c = key.shadow.camera;
    c.left = c.bottom = -SHADOW.reach;
    c.right = c.top = SHADOW.reach;
    c.near = 10;
    c.far = 160;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 3;
    key.shadow.intensity = 0.82; // lamps all around the ground: no shadow is ever quite black
    this.group.add(key, key.target, new THREE.HemisphereLight(SKY.above, reflections ? BOUNCE : SKY.below, reflections ? SKY.power : 1.9));
    if (reflections) {
      this.group.add(rim, left);
      this.reflect(gl, scene);
    }
    this.follow(0, 0, SHADOW.reach);
  }

  private reflect(gl: THREE.WebGLRenderer, scene: THREE.Scene) {
    // Reflections: a dark bowl with a ring of bright lamps, and green light from the grass.
    const room = new THREE.Scene();
    const mat = (hex: string, k = 1, side: THREE.Side = THREE.BackSide) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side });
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(60, 48, 34, 32, 1, true), mat("#2a3346", 0.8));
    bowl.position.y = 15;
    const sky = new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(Math.PI / 2), mat("#0a1226", 1, THREE.DoubleSide));
    sky.position.y = 32;
    const grass = new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2), mat("#2f5a22", 0.7, THREE.DoubleSide));
    grass.position.y = -1.6;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(52, 52, 2.4, 48, 1, true), mat("#ffffff", 9));
    ring.position.y = 28;
    room.add(bowl, sky, grass, ring);
    const pmrem = new THREE.PMREMGenerator(gl);
    this.env = pmrem.fromScene(room, 0.02);
    pmrem.dispose();
    room.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    scene.environment = this.env.texture;
    scene.environmentIntensity = 0.75;
  }

  setShadows(on: boolean) {
    this.key.castShadow = on;
  }

  /** Keeps the sharp shadows around what the camera is looking at (`reach` metres each way). */
  follow(x: number, z: number, reach: number) {
    const { key, right, up, at } = this;
    const c = key.shadow.camera;
    if (Math.abs(c.right - reach) > 0.5) {
      c.left = c.bottom = -reach;
      c.right = c.top = reach;
      c.updateProjectionMatrix();
    }
    // Move in whole shadow pixels, so edges do not shimmer.
    const px = (2 * c.right) / SHADOW.size;
    right.set(0, 1, 0).cross(KEY).normalize();
    up.copy(KEY).cross(right).normalize();
    at.set(x, 0, z);
    const a = Math.round(at.dot(right) / px) * px, b = Math.round(at.dot(up) / px) * px, d = at.dot(KEY);
    at.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(KEY, d);
    key.target.position.copy(at);
    key.position.copy(at).addScaledVector(KEY, 80);
    key.target.updateMatrixWorld();
  }

  dispose() {
    this.env?.dispose();
    this.key.shadow.map?.dispose();
  }
}

const Grade = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAspect: { value: 1.78 } },
  vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime, uAspect;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(.2126, .7152, .0722));
      c = mix(vec3(l), c, 1.07); // a touch more colour
      c = mix(c, c * c * (3. - 2. * c), .16); // and contrast
      c += vec3(-.006, .0, .012) * (1. - l); // cool shadows, warm lights
      c *= vec3(1.012, 1.0, .985);
      vec2 p = (vUv - .5) * vec2(uAspect / 1.78, 1.);
      c *= 1. - smoothstep(.42, .95, length(p)) * .34;
      float n = fract(sin(dot(vUv * 913. + fract(uTime) * 71., vec2(12.9898, 78.233))) * 43758.5453);
      gl_FragColor = vec4(c + (n - .5) * .012, 1.);
    }`,
};

/** The TV picture: the long lens in close-ups, glow and grading, for devices that can take it (others draw straight to the screen). */
export class Picture {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  readonly lens: Lens;

  constructor(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const size = gl.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(size.x, size.y) });
    this.composer = new EffectComposer(gl, target);
    this.composer.setPixelRatio(1);
    this.composer.setSize(size.x, size.y);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.3, 0.6, 1.7);
    this.grade = new ShaderPass(Grade);
    this.lens = new Lens(camera);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.lens);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.grade);
  }

  /** Where the scene is drawn first (its shaders must be prepared for this). */
  get target() {
    return this.composer.renderTarget1;
  }

  resize(gl: THREE.WebGLRenderer) {
    const size = gl.getDrawingBufferSize(new THREE.Vector2());
    this.composer.setSize(size.x, size.y);
  }

  render(dt: number, aspect: number) {
    this.grade.uniforms.uTime.value += dt;
    this.grade.uniforms.uAspect.value = aspect;
    this.composer.render(dt);
  }

  dispose() {
    this.composer.passes.forEach((p) => p.dispose());
    this.composer.dispose();
  }
}
