/**
 * Shadows on the grass. Once a picture, everybody is drawn flat onto the pitch, the way each floodlight
 * sees them, into one small picture that the grass then looks up: red, green and blue are the three
 * floodlights, alpha is how much of the light from all around is kept away close to the ground. The
 * pitch is flat, so this is exact where it matters: a boot and its shadow always touch. All the people
 * and all the lamps are one draw call of a simple model, so weak devices get these shadows too.
 * Browser-only (three.js, no React).
 */
import * as THREE from "three";

import { BONES } from "@/lib/match3d/motion";
import type { Pitch } from "@/lib/match3d/pitch";

import { LAMPS } from "./light";
import type { Person } from "./people";
import type { Squad } from "./squad";

/** The floodlights, and straight from above for the darkness under the feet. */
const FROM = [...LAMPS.map((l) => l.to), new THREE.Vector3(0, 1, 0)];
/** Half the width of the shaded square for cameras close to the grass, which see all the way to the stands. */
const NEAR = 24;

/** For the materials of the grass: how dark a place `P` (x, z) is, per lamp (rgb) and for the light from around (a). */
export const SHADE = `
  uniform sampler2D uShade;
  uniform vec3 uShadeAt; // middle (x, z) and 1 / width of the square
  vec2 shadePlace(vec2 P) { return (P - uShadeAt.xy) * uShadeAt.z * vec2(1., -1.) + .5; }
  float shadeInside(vec2 q) { vec2 e = abs(q - .5); return smoothstep(.5, .48, max(e.x, e.y)); }`;

const VERTEX = `
  attribute vec2 aWho; // which person, which lamp
  uniform vec3 uFrom[4], uShadeAt;
  uniform float uDark;
  varying vec4 vDark;
  #ifdef PERSON
    attribute vec4 skinIndex, skinWeight;
    uniform highp sampler2D uBones;
    vec3 posed() {
      vec4 q = vec4(position, 1.);
      vec3 sum = vec3(0.);
      int row = int(aWho.x + .5);
      for (int k = 0; k < 4; k++) {
        if (skinWeight[k] == 0.) continue;
        int b = int(skinIndex[k] + .5) * 3;
        sum += skinWeight[k] * vec3(dot(texelFetch(uBones, ivec2(b, row), 0), q), dot(texelFetch(uBones, ivec2(b + 1, row), 0), q), dot(texelFetch(uBones, ivec2(b + 2, row), 0), q));
      }
      return sum;
    }
  #else
    vec3 posed() { return (modelMatrix * vec4(position, 1.)).xyz; }
  #endif
  void main() {
    vec3 w = posed(), from = uFrom[int(aWho.y + .5)];
    float h = max(w.y, 0.);
    vec2 ground = w.xz - from.xz * h / from.y;
    gl_Position = vec4((ground - uShadeAt.xy) * uShadeAt.z * vec2(2., -2.), 0., 1.);
    // The lamps are wide, so a shadow gets paler with the distance from what throws it.
    float lamp = 1. / (1. + h * .12);
    #ifdef BALL
      float under = .8 / (1. + h * 2.2);
    #else
      float under = max(exp(-h * 4.), .42 / (1. + h * .6));
    #endif
    vDark = uDark * (aWho.y < .5 ? vec4(lamp, 0., 0., 0.) : aWho.y < 1.5 ? vec4(0., lamp, 0., 0.) : aWho.y < 2.5 ? vec4(0., 0., lamp, 0.) : vec4(0., 0., 0., under));
  }`;

/** The body and one head with the fewest triangles, as one shape. */
function silhouette(squad: Squad) {
  const pos: number[] = [], bones: number[] = [], weights: number[] = [], index: number[] = [];
  for (const g of [squad.body.shapes.at(-1)!, squad.heads[0].shapes.at(-1)!]) {
    const p = g.getAttribute("position"), b = g.getAttribute("skinIndex"), w = g.getAttribute("skinWeight"), ix = g.index!, used = new Map<number, number>();
    for (let i = 0; i < ix.count; i++) {
      const v = ix.getX(i);
      if (!used.has(v)) {
        used.set(v, pos.length / 3);
        pos.push(p.getX(v), p.getY(v), p.getZ(v));
        bones.push(b.getX(v), b.getY(v), b.getZ(v), b.getW(v));
        weights.push(w.getX(v), w.getY(v), w.getZ(v), w.getW(v));
      }
      index.push(used.get(v)!);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("skinIndex", new THREE.Float32BufferAttribute(bones, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  g.setIndex(index);
  return g;
}

export class Shade {
  /** Uniforms for `SHADE`. */
  readonly uniforms: { uShade: THREE.IUniform<THREE.Texture>; uShadeAt: THREE.IUniform<THREE.Vector3> };
  private readonly map: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly bones: THREE.DataTexture;
  private readonly ball: THREE.Mesh;
  private readonly trash: { dispose(): void }[] = [];
  /** Where shadows can be needed: the pitch and a little around it (half-length, half-width, metres). */
  private readonly area: { x: number; z: number };
  private readonly ray = new THREE.Vector3();
  private readonly box = new THREE.Box2();

  constructor(squad: Squad, private readonly persons: Person[], size: number, solids: { mesh: THREE.Mesh; dark: number }[], pitch: Pitch) {
    this.area = { x: pitch.halfLength + 5.5, z: pitch.halfWidth + 6 };
    this.map = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.map.texture.anisotropy = 2;
    this.uniforms = { uShade: { value: this.map.texture }, uShadeAt: { value: new THREE.Vector3(0, 0, 0.02) } };
    this.bones = new THREE.DataTexture(new Float32Array(BONES.length * 3 * persons.length * 4), BONES.length * 3, persons.length, THREE.RGBAFormat, THREE.FloatType);
    const add = (g: THREE.InstancedBufferGeometry, kind: "PERSON" | "BALL" | "SOLID", many: number, dark: number) => {
      const who: number[] = [];
      for (let i = 0; i < many; i++) FROM.forEach((_, k) => who.push(i, k));
      g.setAttribute("aWho", new THREE.InstancedBufferAttribute(new Float32Array(who), 2));
      g.instanceCount = many * FROM.length;
      // Where shadows of the same lamp overlap, the darker one counts, not both together.
      const m = new THREE.ShaderMaterial({
        defines: { [kind]: "" },
        uniforms: { uFrom: { value: FROM }, uDark: { value: dark }, uBones: { value: this.bones }, uShadeAt: this.uniforms.uShadeAt },
        vertexShader: VERTEX,
        fragmentShader: "varying vec4 vDark; void main() { gl_FragColor = vDark; }",
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.trash.push(g, m);
      return mesh;
    };
    add(silhouette(squad), "PERSON", persons.length, 1);
    const shared = (g: THREE.BufferGeometry) => {
      const c = new THREE.InstancedBufferGeometry();
      c.setAttribute("position", g.getAttribute("position"));
      c.index = g.index;
      return c;
    };
    const round = new THREE.SphereGeometry(1, 14, 10);
    this.ball = add(shared(round), "BALL", 1, 1);
    this.trash.push(round);
    for (const s of solids) {
      const mesh = add(shared(s.mesh.geometry), "SOLID", 1, s.dark);
      s.mesh.updateWorldMatrix(true, false);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(s.mesh.matrixWorld);
    }
  }

  /** The square of grass that needs shadows: what the camera sees of the pitch, or for a camera close to the grass what is around `at`. */
  private frame(camera: THREE.PerspectiveCamera, at: THREE.Vector3) {
    const { ray, box, area } = this, eye = camera.position;
    box.makeEmpty();
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ray.set(x, y, 0.5).unproject(camera).sub(eye).normalize();
      const far = ray.y < -0.01 ? Math.min(200, eye.y / -ray.y) : 200;
      box.expandByPoint({ x: THREE.MathUtils.clamp(eye.x + ray.x * far, -area.x, area.x), y: THREE.MathUtils.clamp(eye.z + ray.z * far, -area.z, area.z) } as THREE.Vector2);
    }
    let x = (box.min.x + box.max.x) / 2, z = (box.min.y + box.max.y) / 2, half = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) / 2 + 2;
    if (eye.y < 6 && half > NEAR) {
      // Mostly in front of the camera.
      const dx = at.x - eye.x, dz = at.z - eye.z, l = Math.hypot(dx, dz) || 1;
      x = at.x + (dx / l) * NEAR * 0.25;
      z = at.z + (dz / l) * NEAR * 0.25;
      half = NEAR;
    }
    half = Math.ceil(half / 3) * 3; // in steps, and moved by whole pixels, so that edges stay calm
    const px = (half * 2) / this.map.width;
    this.uniforms.uShadeAt.value.set(Math.round(x / px) * px, Math.round(z / px) * px, 1 / (half * 2));
  }

  draw(gl: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, at: THREE.Vector3, ball: { at: THREE.Vector3; r: number }) {
    this.frame(camera, at);
    const out = this.bones.image.data as Float32Array, row = BONES.length * 12;
    this.persons.forEach((p, i) => {
      const o = i * row;
      if (!p.root.visible) return void out.fill(0, o, o + row);
      p.skeleton.update();
      const m = p.skeleton.boneMatrices!, { x, z, yaw } = p.body.root, c = Math.cos(yaw) * p.size, s = Math.sin(yaw) * p.size;
      for (let b = 0; b < BONES.length; b++) for (let k = 0; k < 4; k++) {
        const q = b * 16 + k * 4, t = o + b * 12 + k, X = m[q], Z = m[q + 2];
        out[t] = X * c + Z * s + (k === 3 ? x : 0);
        out[t + 4] = m[q + 1] * p.size;
        out[t + 8] = Z * c - X * s + (k === 3 ? z : 0);
      }
    });
    this.bones.needsUpdate = true;
    this.ball.position.copy(ball.at);
    this.ball.scale.setScalar(ball.r);
    const target = gl.getRenderTarget(), alpha = gl.getClearAlpha();
    gl.setClearAlpha(0);
    gl.setRenderTarget(this.map);
    gl.render(this.scene, this.camera);
    gl.setRenderTarget(target);
    gl.setClearAlpha(alpha);
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
    this.bones.dispose();
    this.map.dispose();
    this.scene.clear();
  }
}
