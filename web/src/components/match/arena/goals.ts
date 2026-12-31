/**
 * The goals, with nets that bulge where the ball hits them, and the fence around a small pitch.
 * Browser-only (three.js, no React).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { BALL_PHYSICS } from "@/lib/match3d/director";
import type { Pitch } from "@/lib/match3d/pitch";

import { canvas, join, place, type Pieces, type Trash } from "./build";

/** One goal: round posts, and a net that sags and bulges where the ball hits it. */
export class GoalFrame {
  readonly group = new THREE.Group();
  /** What throws shadows on the grass, and how dark they are: the posts, and the thin net. */
  readonly casters: { mesh: THREE.Mesh; dark: number }[];
  private readonly hit = { value: new THREE.Vector4(0, 0, 0, 0) };
  private readonly d: number;
  private age = 9;

  constructor(x: number, private readonly pitch: Pitch, shadows: boolean, net: THREE.Texture, trash: Trash) {
    const d = (this.d = Math.sign(x)), H = pitch.goalHeight, G = pitch.goalHalf, r = 0.06, deep = pitch.goalDepth, top = deep * 0.475;
    this.group.position.x = x;
    const white = new THREE.Color("#f2f4f7"), grey = new THREE.Color("#8d949e"), paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 });
    const tubes: THREE.BufferGeometry[] = [];
    const tube = (a: number[], b: number[], rad: number, colour: THREE.Color) => {
      const A = new THREE.Vector3(...(a as [number, number, number])), B = new THREE.Vector3(...(b as [number, number, number]));
      const g = new THREE.CylinderGeometry(rad, rad, A.distanceTo(B), rad > 0.05 ? 14 : 6);
      g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute("position").count }, () => colour.toArray()).flat(), 3));
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
      const mid = A.add(B).multiplyScalar(0.5);
      tubes.push(g.translate(mid.x, mid.y, mid.z));
    };
    for (const z of [-G - r, G + r]) {
      tube([0, 0, z], [0, H + r, z], r, white);
      tube([0, H + r, z], [d * top, H + r, z], 0.022, grey);
      tube([d * top, H + r, z], [d * deep, 0.02, z], 0.022, grey);
      tube([0, 0.02, z], [d * deep, 0.02, z], 0.022, grey);
    }
    tube([0, H + r, -G - r * 2], [0, H + r, G + r * 2], r, white);
    tube([d * deep, 0.02, -G - r], [d * deep, 0.02, G + r], 0.022, grey);
    const posts = new THREE.Mesh(mergeGeometries(tubes)!, paint);
    posts.castShadow = shadows;
    this.group.add(posts);
    tubes.forEach((t) => t.dispose());

    // The net: roof, back and both sides as one cloth.
    const pos: number[] = [], uv: number[] = [], pin: number[] = [], idx: number[] = [];
    const cell = 0.12;
    const sheet = (nu: number, nv: number, p: (u: number, v: number) => [number, number, number], lu: number, lv: number, loose: (u: number, v: number) => number) => {
      const at = pos.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        pos.push(...p(i / nu, j / nv));
        uv.push(((i / nu) * lu) / cell, ((j / nv) * lv) / cell);
        pin.push(loose(i / nu, j / nv));
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = at + j * (nu + 1) + i;
        idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
      }
    };
    const bow = (t: number) => Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
    sheet(40, 6, (u, v) => [d * top * v, H + r - bow(v) * bow(u) * 0.06, -G + 2 * G * u], 2 * G, top, (u, v) => bow(u) * v);
    sheet(40, 18, (u, v) => [d * (top + (deep - top) * v), (H + r) * (1 - v), -G + 2 * G * u], 2 * G, Math.hypot(H, deep - top), (u, v) => bow(u) * (0.35 + 0.65 * bow(v)));
    for (const z of [-G - r, G + r]) sheet(12, 14, (u, v) => { const y = (H + r) * (1 - v), back = top + (deep - top) * v; return [d * back * u, y, z]; }, deep, H, (u, v) => bow(u) * bow(v));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("loose", new THREE.Float32BufferAttribute(pin, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.MeshBasicMaterial({ map: net, color: "#d3d6db", transparent: true, side: THREE.DoubleSide, depthWrite: false });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uHit = this.hit;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float loose;\nuniform vec4 uHit;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          float near = exp(-dot(position - uHit.xyz, position - uHit.xyz) * 1.1);
          transformed.x += ${d.toFixed(1)} * near * uHit.w * loose * 1.25;
          transformed.y += near * uHit.w * loose * .22;`);
    };
    m.customProgramCacheKey = () => `net${d}`;
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 3;
    this.group.add(mesh);
    trash.push(g, m, posts.geometry, paint);
    this.casters = [{ mesh: posts, dark: 1 }, { mesh, dark: 0.16 }];
  }

  /** The ball pushes the net out; it swings back. */
  update(dt: number, ball: { x: number; y: number; z: number; netted: boolean }) {
    this.age += dt;
    const h = this.hit.value;
    if (ball.netted && Math.sign(ball.x) === this.d && Math.abs(ball.x) > Math.abs(this.group.position.x) + this.pitch.goalDepth * 0.55) {
      if (this.age > 3) this.age = 0;
      h.x = ball.x - this.group.position.x;
      h.y = ball.y;
      h.z = ball.z;
    }
    h.w = this.age < 3 ? Math.exp(-this.age * 2.4) * Math.cos(this.age * 9) * 0.55 + (ball.netted ? 0.06 : 0) : 0;
  }
}

export function netTexture() {
  const { c, g } = canvas(64, 64);
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = "rgba(255,255,255,1)";
  g.lineWidth = 6;
  g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** How high the fence around a small pitch is. */
const FENCE = 4.2;

/** The fence above the boards of a small pitch, as one cloth; its posts go to `solid`. The side of the cameras has glass boards instead of LED ones. */
export function fence({ halfLength: L, halfWidth: W, goalHalf: G, goalHeight: H }: Pitch, solid: Pieces, glass: Pieces) {
  const low = BALL_PHYSICS.wallHeight, x = L + 0.09, z = W + 0.09, dark = "#1b2028", cell = 0.14, sheets: THREE.BufferGeometry[] = [];
  const sheet = (wide: number, from: number, at: THREE.Matrix4) => {
    const g = new THREE.PlaneGeometry(wide, FENCE - from), uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * wide) / cell, (uv.getY(i) * (FENCE - from)) / cell);
    sheets.push(g.applyMatrix4(at));
  };
  const beside = W - G - 0.12;
  sheet(2 * L, low, place(0, (FENCE + low) / 2, -z));
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) sheet(beside, low, place(s * x, (FENCE + low) / 2, t * (G + 0.12 + beside / 2), 0, Math.PI / 2));
    sheet(2 * G + 0.24, H + 0.12, place(s * x, (FENCE + H + 0.12) / 2, 0, 0, Math.PI / 2));
  }
  // Posts, and a rail along the top.
  const post = (px: number, pz: number, h = FENCE) => solid.add(new THREE.BoxGeometry(0.07, h, 0.07), place(px, h / 2, pz), dark);
  const n = Math.round(L / 2.1), m = Math.round(beside / 3);
  for (let i = 0; i <= n; i++) post(-L + (2 * L * i) / n, -z - 0.05);
  for (const s of [-1, 1]) for (const t of [-1, 1]) for (let i = 0; i <= m; i++) post(s * (x + 0.05), t * (G + 0.14 + (beside * i) / m));
  solid.add(new THREE.BoxGeometry(2 * L + 0.3, 0.07, 0.07), place(0, FENCE, -z - 0.05), dark);
  for (const s of [-1, 1]) solid.add(new THREE.BoxGeometry(0.07, 0.07, 2 * W + 0.3), place(s * (x + 0.05), FENCE, 0), dark);
  // Towards the cameras: glass, so that nobody disappears behind it.
  const panes = Math.round(L / 1.5);
  glass.add(new THREE.BoxGeometry(2 * L, low, 0.03), place(0, low / 2, z), "#c4d6e4");
  solid.add(new THREE.BoxGeometry(2 * L + 0.2, 0.05, 0.06), place(0, low, z), "#8d97a5");
  for (let i = 0; i <= panes; i++) solid.add(new THREE.BoxGeometry(0.04, low, 0.05), place(-L + (2 * L * i) / panes, low / 2, z), "#8d97a5");
  return join(sheets);
}
