/**
 * The long lens of a TV camera: the player it is focused on is sharp, everything further away melts
 * into soft light. Only the strongest devices get it, and only in close-ups. Browser-only (three.js).
 */
import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

/** Blur of something very far away, as a part of the picture's height. */
const MOST = 0.0135;
const TAPS = 30;

const COMMON = `
  uniform sampler2D tColour, tDepth;
  uniform vec2 uNearFar;
  uniform float uFocus, uSoft;
  varying vec2 vUv;
  /** How far from sharp a place in the picture is (0–1). */
  float blur(vec2 uv) {
    float z = texture2D(tDepth, uv).r, d = uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x));
    return uSoft * clamp((d - uFocus - 1.1) / d, 0., 1.);
  }`;
const PASS = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";

export class Lens extends Pass {
  private readonly half = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly calm = this.half.clone();
  private readonly uniforms = {
    tColour: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tSoft: { value: this.half.texture },
    tCalm: { value: this.calm.texture },
    uNearFar: { value: new THREE.Vector2() },
    uFocus: { value: 10 },
    uSoft: { value: 0 },
    uReach: { value: new THREE.Vector2() },
    uPoint: { value: new THREE.Vector2() }, // one point of the half-size picture
  };
  /**
   * Half the size of the picture: every point collects light from a disc around it. Each point in a
   * block of 4 × 4 looks at other places on its disc; `settle` then takes the average of such a block.
   * Otherwise a white line on the grass would turn into several faint ones.
   */
  private readonly gather = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: this.uniforms,
    vertexShader: PASS,
    fragmentShader: `
      ${COMMON}
      uniform vec2 uReach;
      void main() {
        vec3 sum = vec3(0.);
        float all = 0.;
        vec2 cell = mod(gl_FragCoord.xy - .5, 4.);
        float turn = (cell.x + mod(cell.y * 2. + floor(cell.y / 2.), 4.) * 4.) / 16., out0 = fract(turn * 5. + .1);
        for (int i = 0; i < ${TAPS}; i++) {
          float r = sqrt((float(i) + out0) / ${TAPS}.), a = float(i) * 2.39996 + turn * 6.28318;
          vec2 at = vUv + vec2(cos(a), sin(a)) * r * uReach;
          // Only what is out of focus itself spreads this far: a sharp player leaves no halo.
          float w = smoothstep(r - .12, r + .04, blur(at)) + 1e-4;
          vec3 c = min(texture2D(tColour, at).rgb, vec3(12.));
          w *= 1. + dot(c, vec3(.33)) * .25; // bright points become little discs
          sum += c * w;
          all += w;
        }
        gl_FragColor = vec4(sum / all, 1.);
      }`,
    depthTest: false,
    depthWrite: false,
  }));
  private readonly settle = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: this.uniforms,
    vertexShader: PASS,
    fragmentShader: `
      uniform sampler2D tSoft;
      uniform vec2 uPoint;
      varying vec2 vUv;
      void main() {
        // Each of these four lies between 2 × 2 points and gives their average.
        vec4 o = vec4(uPoint * .5, uPoint * -1.5);
        gl_FragColor = .25 * (texture2D(tSoft, vUv + o.xy) + texture2D(tSoft, vUv + o.zy) + texture2D(tSoft, vUv + o.xw) + texture2D(tSoft, vUv + o.zw));
      }`,
    depthTest: false,
    depthWrite: false,
  }));
  private readonly join = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: this.uniforms,
    vertexShader: PASS,
    fragmentShader: `
      ${COMMON}
      uniform sampler2D tCalm;
      uniform vec2 uPoint;
      void main() {
        gl_FragColor = vec4(mix(texture2D(tColour, vUv).rgb, texture2D(tCalm, vUv + uPoint * .5).rgb, smoothstep(.04, .22, blur(vUv))), 1.);
      }`,
    depthTest: false,
    depthWrite: false,
  }));

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    super();
    this.enabled = false;
  }

  /** `soft`: 0 (all sharp) to 1. `focus`: metres from the camera to what must be sharp. */
  set(soft: number, focus: number) {
    this.enabled = soft > 0.04;
    this.uniforms.uSoft.value = soft;
    this.uniforms.uFocus.value = focus;
  }

  override setSize(width: number, height: number) {
    for (const t of [this.half, this.calm]) t.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    this.uniforms.uPoint.value.set(1 / this.half.width, 1 / this.half.height);
    this.uniforms.uReach.value.set((MOST * height) / width, MOST);
  }

  override render(gl: THREE.WebGLRenderer, into: THREE.WebGLRenderTarget, from: THREE.WebGLRenderTarget) {
    const u = this.uniforms;
    u.tColour.value = from.texture;
    u.tDepth.value = from.depthTexture;
    u.uNearFar.value.set(this.camera.near, this.camera.far);
    gl.setRenderTarget(this.half);
    this.gather.render(gl);
    gl.setRenderTarget(this.calm);
    this.settle.render(gl);
    gl.setRenderTarget(this.renderToScreen ? null : into);
    this.join.render(gl);
  }

  override dispose() {
    this.half.dispose();
    this.calm.dispose();
    for (const q of [this.gather, this.settle, this.join]) {
      (q.material as THREE.Material).dispose();
      q.dispose();
    }
  }
}
