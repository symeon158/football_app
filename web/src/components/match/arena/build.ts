/**
 * What the ground and its neighbourhood are built with: walls and rows swept along the pitch, many
 * small shapes made into one, painted pictures, and light that is worked out once. Browser-only
 * (three.js, no React).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import type { Plan, StandSide } from "@/lib/match3d/ground";

import type { Daylight } from "./mood";

/** Stairs between the blocks of seats, in metres along the front row. */
export const AISLE = { every: 15, wide: 1.3, from: 7 };
export const SEAT = 0.58;

export const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
};

/** Points around the pitch: where the front row is, and which way is "back". */
export type Station = { x: number; z: number; nx: number; nz: number; s: number };

export function stations(FRONT: Plan["front"], step: number, cornerStep = 0.2): Station[] {
  const out: Station[] = [];
  const hx = FRONT.x - FRONT.r, hz = FRONT.z - FRONT.r;
  let s = 0;
  const line = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / step));
    for (let i = 0; i < n; i++) out.push({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n, nx, nz, s: s + (len * i) / n });
    s += len;
  };
  const arc = (cx: number, cz: number, a0: number) => {
    const n = Math.max(1, Math.round(Math.PI / 2 / cornerStep));
    for (let i = 0; i < n; i++) {
      const a = a0 + (Math.PI / 2) * (i / n);
      out.push({ x: cx + Math.cos(a) * FRONT.r, z: cz + Math.sin(a) * FRONT.r, nx: Math.cos(a), nz: Math.sin(a), s: s + FRONT.r * (Math.PI / 2) * (i / n) });
    }
    s += (FRONT.r * Math.PI) / 2;
  };
  line(-hx, -FRONT.z, hx, -FRONT.z, 0, -1); // far side (opposite the cameras)
  arc(hx, -hz, -Math.PI / 2);
  line(FRONT.x, -hz, FRONT.x, hz, 1, 0); // right end
  arc(hx, hz, 0);
  line(hx, FRONT.z, -hx, FRONT.z, 0, 1); // camera side
  arc(-hx, hz, Math.PI / 2);
  line(-FRONT.x, hz, -FRONT.x, -hz, -1, 0); // left end
  arc(-hx, -hz, Math.PI);
  return out;
}

/** The front row of a straight stand, from its left end to its right one as the people in it see the pitch. */
export function straightPath(FRONT: Plan["front"], side: Exclude<StandSide, "round">, half: number, step: number): Station[] {
  const n = Math.max(1, Math.round((2 * half) / step)), [nx, nz] = { far: [0, -1], near: [0, 1], left: [-1, 0], right: [1, 0] }[side];
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = (2 * half * i) / n, a = s - half;
    return { x: nx * FRONT.x - nz * a, z: nz * FRONT.z + nx * a, nx, nz, s };
  });
}

/** Sweeps a profile (distance back, height) around the stadium, or along a straight stand (`open`). Each stretch is flat-shaded. */
export function sweep(path: Station[], r: number, profile: [number, number][], colour: (stretch: number) => THREE.Color, open = false) {
  const n = path.length, m = profile.length - 1, cols = open ? n - 1 : n;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], wide: number[] = [], idx: number[] = [];
  const total = open ? path[n - 1].s : path[n - 1].s + Math.hypot(path[0].x - path[n - 1].x, path[0].z - path[n - 1].z);
  for (let j = 0; j < m; j++) {
    const [e0, y0] = profile[j], [e1, y1] = profile[j + 1];
    const l = Math.hypot(e1 - e0, y1 - y0) || 1, up = (e1 - e0) / l, out = -(y1 - y0) / l; // normal in the (back, up) plane
    const c = colour(j);
    const at = pos.length / 3;
    for (let i = 0; i <= cols; i++) {
      const p = path[i % n], s = i === n && !open ? total : p.s;
      for (const [e, y, v] of [[e0, y0, 0], [e1, y1, 1]] as const) {
        pos.push(p.x + p.nx * e, y, p.z + p.nz * e);
        nor.push(p.nx * out, up, p.nz * out);
        col.push(c.r, c.g, c.b);
        uv.push(s, v);
        wide.push(Math.abs(p.nx) > 0.01 && Math.abs(p.nz) > 0.01 ? (r + e) / r : 1); // corners fan out
      }
    }
    for (let i = 0; i < cols; i++) {
      const a = at + i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("wide", new THREE.Float32BufferAttribute(wide, 1));
  g.setIndex(idx);
  return g;
}

/** Rows of single seats, with stairs in between. */
export function terraceMaterial() {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.defines = { USE_UV: "" };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float wide;\nvarying vec3 vRow;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRow = vec3(uv, wide);");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vRow;").replace("#include <color_fragment>", `#include <color_fragment>
      float px = fwidth(vRow.x) * vRow.z, along = mod(vRow.x + ${AISLE.from.toFixed(1)}, ${AISLE.every.toFixed(1)}) * vRow.z;
      float stairs = 1. - smoothstep(${AISLE.wide.toFixed(1)} - px, ${AISLE.wide.toFixed(1)} + px, along);
      float seat = abs(fract(vRow.x * vRow.z / ${SEAT}) - .5) * 2.; // the gap between two seats
      diffuseColor.rgb *= mix(1., .35 + .65 * smoothstep(1., .82, seat), clamp(1. - px * 4., 0., 1.));
      float grey = dot(diffuseColor.rgb, vec3(.3, .5, .2)) + .012;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.5, 1.55, 1.65) * grey, stairs);`);
  };
  return m;
}

/**
 * Neither the stands nor the floodlights ever move: their light is worked out once, for every corner,
 * and becomes part of the colour. (The inside of the ground is seen from the pitch: that side of it
 * counts. `street`: something outside, lit by the street, as its own normals say.)
 */
export function bake(g: THREE.BufferGeometry, light: Daylight, tint?: THREE.Color, street = false) {
  const pos = g.getAttribute("position"), nor = g.getAttribute("normal"), old = g.getAttribute("color") as THREE.BufferAttribute | undefined;
  const col = new Float32Array(pos.count * 3), p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nor, i);
    p.fromBufferAttribute(pos, i);
    if (street) light.outside(n, p.y, c);
    else {
      if (!tint && n.x * p.x + n.y * (p.y - 8) + n.z * p.z > 0) n.negate();
      light.on(n, c);
    }
    if (tint) c.multiply(tint);
    else if (old) c.setRGB(c.r * old.getX(i), c.g * old.getY(i), c.b * old.getZ(i));
    c.toArray(col, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** Many small things that never move, as one: `add` a shape at its place, then make `one` of them all. */
export class Pieces {
  private readonly list: THREE.BufferGeometry[] = [];
  constructor(private readonly light: Daylight, private readonly street = false) {}
  add(g: THREE.BufferGeometry, at: THREE.Matrix4, tint: THREE.ColorRepresentation) {
    this.list.push(bake(plain(g.applyMatrix4(at)), this.light, new THREE.Color(tint), this.street));
  }
  /** A box that stands on `y`. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, tint: THREE.ColorRepresentation, ry = 0) {
    this.add(new THREE.BoxGeometry(w, h, d), place(x, y + h / 2, z, 0, ry), tint);
  }
  get empty() {
    return this.list.length === 0;
  }
  one() {
    return join(this.list);
  }
}
/** Shapes only go together when all of them have an index and the same attributes. */
function plain(g: THREE.BufferGeometry) {
  if (!g.index) g.setIndex(Array.from({ length: g.getAttribute("position").count }, (_, i) => i));
  return g;
}
export function join(list: THREE.BufferGeometry[]) {
  const g = mergeGeometries(list)!;
  list.forEach((x) => x.dispose());
  return g;
}
export const place = (x: number, y: number, z: number, rx = 0, ry = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0, "YXZ")).setPosition(x, y, z);

/** Lit things: windows, signs, lamps. They shine by themselves, whatever the hour. */
export class Glow {
  private readonly list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, at: THREE.Matrix4, colour: THREE.Color) {
    plain(g.applyMatrix4(at));
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute("position").count }, () => colour.toArray()).flat(), 3));
    this.list.push(g);
  }
  get empty() {
    return this.list.length === 0;
  }
  mesh(trash: Trash) {
    const g = join(this.list), m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    trash.push(g, m);
    return new THREE.Mesh(g, m);
  }
}

/**
 * What is drawn first hides the rest, and what is hidden costs nothing: people and stands come
 * first (0), then the pitch, the neighbourhood, the ground it stands on, and the sky last of all.
 */
export const DRAWN = { pitch: 1, town: 2, floor: 3, sky: 4 };

/** The same dice every time: a ground looks the same whenever it is shown. */
export const dice = (seed: number) => {
  let a = seed;
  return () => (a = (a * 16807) % 2147483647) / 2147483647;
};
/** Everything that has to be thrown away again. */
export type Trash = { dispose(): void }[];

/** A picture that is drawn once: colours, repeated in both directions. */
export function painted(c: HTMLCanvasElement, across = true, up = across) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (across) t.wrapS = THREE.RepeatWrapping;
  if (up) t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Soft stars around lamps: they always face the camera. The size is the scale of each one. */
export function halos(list: { x: number; y: number; z: number; size: number; colour: THREE.Color }[], trash: Trash) {
  const { c, g } = canvas(128, 128), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of [[0, 1], [0.06, 0.55], [0.22, 0.14], [0.6, 0.03], [1, 0]]) r.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(c), square = new THREE.PlaneGeometry(1, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <project_vertex>", "vec4 mvPosition = viewMatrix * vec4(instanceMatrix[3].xyz, 1.); mvPosition.xy += position.xy * length(instanceMatrix[0].xyz); gl_Position = projectionMatrix * mvPosition;");
  };
  const mesh = new THREE.InstancedMesh(square, m, list.length), at = new THREE.Matrix4();
  list.forEach((p, i) => {
    mesh.setMatrixAt(i, at.makeScale(p.size, p.size, p.size).setPosition(p.x, p.y, p.z));
    mesh.setColorAt(i, p.colour);
  });
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  trash.push(map, square, m, mesh);
  return mesh;
}
