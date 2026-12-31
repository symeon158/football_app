/**
 * The stadium at night: two tiers of seats all the way round, a roof with floodlights, LED boards,
 * goals with nets that bulge, dugouts and corner flags (the pitch itself is in grass.ts). A small
 * pitch lies in a ground of its own: boards along the lines, a fence above them, a few rows of seats
 * and floodlight masts, with the lights of the town behind. A `Plan` says what is there. All built
 * by code — nothing to download. Browser-only (three.js, no React).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { BALL_PHYSICS } from "@/lib/match3d/director";
import type { Pitch } from "@/lib/match3d/pitch";

import type { Seat } from "./crowd";
import { lightOn } from "./light";

/** Rows of seats: how many, how deep and high each is, how far behind the front row they begin, and how high. */
type Tier = { rows: number; deep: number; high: number; from: number; base: number };
/** What is built around a pitch (metres). */
export type Plan = {
  pitch: Pitch;
  /** Front row of the stands: half-length, half-width and corner radius. */
  front: { x: number; z: number; r: number };
  tiers: [Tier, ...Tier[]];
  /** Its edges, seen from the front row, and its height; without one there are masts for the lights. */
  roof: { inner: number; outer: number; y: number } | null;
};

export function planFor(pitch: Pitch): Plan {
  const { halfLength: L, halfWidth: W } = pitch;
  if (pitch.cage) return { pitch, front: { x: L + 3.6, z: W + 3.2, r: 5 }, tiers: [{ rows: 9, deep: 0.8, high: 0.44, from: 0, base: 1 }], roof: null };
  return {
    pitch, front: { x: L + 9, z: W + 9, r: 17 },
    tiers: [{ rows: 22, deep: 0.8, high: 0.42, from: 0, base: 1.2 }, { rows: 20, deep: 0.85, high: 0.6, from: 19.4, base: 14.2 }],
    roof: { inner: 3, outer: 40, y: 32 },
  };
}

/** Stairs between the blocks of seats, in metres along the front row. */
const AISLE = { every: 15, wide: 1.3, from: 7 };
const SEAT = 0.58;

/* ------------------------------------------------------------------ helpers */

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
};

/** Points around the pitch: where the front row is, and which way is "back". */
type Station = { x: number; z: number; nx: number; nz: number; s: number };

function stations(FRONT: Plan["front"], step: number, cornerStep = 0.2): Station[] {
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

/** Sweeps a profile (distance back, height) around the stadium. Each stretch is flat-shaded. */
function sweep(path: Station[], r: number, profile: [number, number][], colour: (stretch: number) => THREE.Color) {
  const n = path.length, m = profile.length - 1, cols = n;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], wide: number[] = [], idx: number[] = [];
  const total = path[n - 1].s + Math.hypot(path[0].x - path[n - 1].x, path[0].z - path[n - 1].z);
  for (let j = 0; j < m; j++) {
    const [e0, y0] = profile[j], [e1, y1] = profile[j + 1];
    const l = Math.hypot(e1 - e0, y1 - y0) || 1, up = (e1 - e0) / l, out = -(y1 - y0) / l; // normal in the (back, up) plane
    const c = colour(j);
    const at = pos.length / 3;
    for (let i = 0; i <= cols; i++) {
      const p = path[i % n], s = i === n ? total : p.s;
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
function terraceMaterial() {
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
 * and becomes part of the colour. (Everything is seen from the pitch: that side of it counts.)
 */
function bake(g: THREE.BufferGeometry, tint?: THREE.Color) {
  const pos = g.getAttribute("position"), nor = g.getAttribute("normal"), old = g.getAttribute("color") as THREE.BufferAttribute | undefined;
  const col = new Float32Array(pos.count * 3), p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nor, i);
    p.fromBufferAttribute(pos, i);
    if (!tint && n.x * p.x + n.y * (p.y - 8) + n.z * p.z > 0) n.negate();
    lightOn(n, c);
    if (tint) c.multiply(tint);
    else if (old) c.setRGB(c.r * old.getX(i), c.g * old.getY(i), c.b * old.getZ(i));
    c.toArray(col, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** Many small things that never move, as one: `add` a shape at its place, then make `one` of them all. */
class Pieces {
  private readonly list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, at: THREE.Matrix4, tint: THREE.ColorRepresentation) {
    this.list.push(bake(g.applyMatrix4(at), new THREE.Color(tint)));
  }
  one() {
    const g = mergeGeometries(this.list)!;
    this.list.forEach((x) => x.dispose());
    return g;
  }
}
const place = (x: number, y: number, z: number, rx = 0, ry = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0, "YXZ")).setPosition(x, y, z);

const steps = (t: Tier): [number, number][] => {
  const p: [number, number][] = [];
  for (let k = 0; k < t.rows; k++) p.push([t.from + k * t.deep, t.base + k * t.high], [t.from + (k + 1) * t.deep, t.base + k * t.high]);
  p.push([t.from + t.rows * t.deep, t.base + t.rows * t.high]);
  return p;
};

/** Every occupied seat, in blocks along the stands. `density` 0–1. */
export function seats({ front: FRONT, tiers, pitch }: Plan, density: number, blocks = 20): Seat[][] {
  const out: Seat[][] = Array.from({ length: blocks }, () => []);
  let a = 12345;
  const r = () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
  const gap = SEAT;
  const path = stations(FRONT, gap, gap / FRONT.r), total = path[path.length - 1].s;
  tiers.forEach((t, dark) => {
    for (let k = 0; k < t.rows; k++) {
      const e = t.from + (k + 0.45) * t.deep;
      const spread = (FRONT.r + e) / FRONT.r; // more seats around the outside of a corner
      for (const p of path) {
        const corner = Math.abs(p.nx) > 0.01 && Math.abs(p.nz) > 0.01;
        const n = corner ? spread : 1;
        for (let q = 0; q < Math.floor(n + r()); q++) {
          if (r() > density * 0.95) continue;
          if ((p.s + AISLE.from) % AISLE.every < AISLE.wide / n) continue;
          const j = corner ? ((q + r()) / n - 0.5) * gap : (r() - 0.5) * 0.12;
          // Along the row: at right angles to "back".
          const x = p.x + p.nx * e - p.nz * j * (corner ? spread : 1), z = p.z + p.nz * e + p.nx * j * (corner ? spread : 1);
          // The back rows sit in the shade of the tier above or the roof.
          const depth = k / t.rows;
          const light = dark ? 0.62 - depth * 0.22 : 0.86 - depth * depth * 0.42;
          out[Math.min(blocks - 1, Math.floor((p.s / total) * blocks))].push({ x, y: t.base + k * t.high, z, side: x > pitch.halfLength + 4 && z < pitch.halfWidth * 0.24 ? -1 : 1, light });
        }
      }
    }
  });
  return out;
}

/* ---------------------------------------------------------------- LED boards */

/** What the boards say: the game's own messages and both teams' names. */
function boardsTexture(home: string, away: string, homeColor: string, awayColor: string) {
  const { c, g } = canvas(4096, 128);
  const p: [string, string, string][] = [
    ["#070b16", "#ffd54a", "FOOTBALL LEGENDS"],
    [homeColor, "#ffffff", home.toUpperCase()],
    ["#b9c4d6", "#0b1a33", "PLAY FAIR"],
    ["#0d5c33", "#ffffff", "KICK OFF!"],
    ["#070b16", "#ffd54a", "FOOTBALL LEGENDS"],
    [awayColor, "#ffffff", away.toUpperCase()],
    ["#b9c4d6", "#0b1a33", "RESPECT"],
    ["#571a86", "#ffffff", "BUILD YOUR TEAM"],
  ];
  const w = 4096 / p.length;
  p.forEach(([bg, ink, text], i) => {
    g.fillStyle = bg;
    g.fillRect(i * w, 0, w + 1, 128);
    g.fillStyle = ink;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.save();
    g.translate(i * w + w / 2, 68);
    g.font = "italic 900 84px Arial, Helvetica, sans-serif";
    g.scale(Math.min(1, (w * 0.86) / g.measureText(text).width), 1);
    g.fillText(text, 0, 0);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Metres of wall one print of the banners covers. */
const BANNER = 36;

/** Cloth banners in the club's colours: its name, a star, and stripes in between. */
function bannerTexture(team: string, colour: string) {
  const { c, g } = canvas(2048, 80);
  const base = new THREE.Color(colour), css = (k: number) => `#${base.clone().multiplyScalar(k).getHexString()}`;
  g.fillStyle = css(0.32);
  g.fillRect(0, 0, 2048, 80);
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const x of [512, 1536]) {
    g.fillStyle = css(0.62);
    for (let i = 0; i < 5; i++) {
      g.beginPath(); // slanted stripes at the ends of each banner
      for (const s of [-1, 1]) {
        const l = x + s * (505 - i * 26);
        g.moveTo(l, 0);
        g.lineTo(l - s * 12, 0);
        g.lineTo(l - s * 32, 80);
        g.lineTo(l - s * 20, 80);
      }
      g.fill();
    }
    g.save();
    g.translate(x, 43);
    g.font = "900 58px Arial, Helvetica, sans-serif";
    const text = `★  ${team.toUpperCase()}  ★`;
    g.scale(Math.min(1, 700 / g.measureText(text).width), 1);
    g.fillStyle = "#e9edf3";
    g.fillText(text, 0, 0);
    g.restore();
    g.fillStyle = "#05070c"; // the gap to the next one
    g.fillRect(x + 508, 0, 8, 80);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** A glowing display: visible lamps up close, brighter than anything matt (so it blooms). */
function ledMaterial(map: THREE.Texture, power: number, uniforms: { uShift: THREE.IUniform; uSoft: THREE.IUniform }) {
  const m = new THREE.MeshBasicMaterial({ map, toneMapped: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uShift = uniforms.uShift;
    sh.uniforms.uSoft = uniforms.uSoft;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uShift, uSoft;")
      .replace("#include <map_fragment>", `
        vec4 led = texture2D(map, vMapUv + vec2(uShift, 0.), uSoft * 1.2);
        vec2 lamp = fract(vMapUv * vec2(4096., 128.) / 2.);
        float fade = clamp(1.2 - length(fwidth(vMapUv * vec2(4096., 128.))) * .5, 0., 1.) * .5;
        led.rgb *= mix(1., smoothstep(.62, .3, length(lamp - .5)) * 1.5, fade);
        diffuseColor.rgb = led.rgb * ${power.toFixed(2)};`);
  };
  m.customProgramCacheKey = () => `led-${power}`;
  return m;
}

/* -------------------------------------------------------------------- goals */

/** One goal: round posts, and a net that sags and bulges where the ball hits it. */
class GoalFrame {
  readonly group = new THREE.Group();
  /** What throws shadows on the grass, and how dark they are: the posts, and the thin net. */
  readonly casters: { mesh: THREE.Mesh; dark: number }[];
  private readonly hit = { value: new THREE.Vector4(0, 0, 0, 0) };
  private readonly d: number;
  private age = 9;

  constructor(x: number, private readonly pitch: Pitch, shadows: boolean, net: THREE.Texture, trash: { dispose(): void }[]) {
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

function netTexture() {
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

function glareTexture() {
  const { c, g } = canvas(128, 128);
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.06, "rgba(255,255,255,.55)");
  r.addColorStop(0.22, "rgba(255,255,255,.14)");
  r.addColorStop(0.6, "rgba(255,255,255,.03)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------- a small ground */

/** How high the fence around a small pitch is. */
const FENCE = 4.2;

/** The fence above the boards, as one cloth; its posts go to `solid`. The side of the cameras has glass boards instead of LED ones. */
function fence({ halfLength: L, halfWidth: W, goalHalf: G, goalHeight: H }: Pitch, solid: Pieces, glass: Pieces) {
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
  const g = mergeGeometries(sheets)!;
  sheets.forEach((s) => s.dispose());
  return g;
}

/** Floodlights on masts behind the stands: four in the corners, and two behind the far side of a longer pitch. */
function mastsOf({ front, tiers: [t], pitch }: Plan, solid: Pieces) {
  const back = t.rows * t.deep + 2.2, high = 13 + pitch.halfLength * 0.12, faces: THREE.BufferGeometry[] = [], groups: { x: number; y: number; z: number }[] = [];
  const spots = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => [sx * (front.x + back * 0.8), sz * (front.z + back * 0.8)]);
  if (pitch.halfLength > 20) spots.push([-front.x * 0.36, -front.z - back], [front.x * 0.36, -front.z - back]);
  for (const [x, z] of spots) {
    solid.add(new THREE.CylinderGeometry(0.13, 0.24, high, 8), place(x, high / 2, z), "#5b6470");
    // The panel looks down at the middle of the pitch.
    const at = place(x, high, z, 0.42, Math.atan2(-x, -z));
    solid.add(new THREE.BoxGeometry(4.6, 2.3, 0.22), at.clone().multiply(place(0, 0, -0.14)), "#232932");
    for (const y of [-0.56, 0.56]) {
      const g = new THREE.PlaneGeometry(4.4, 0.95), uv = g.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 8.8); // four lamps in a row
      faces.push(g.applyMatrix4(at.clone().multiply(place(0, y, 0))));
    }
    groups.push({ x, y: high, z });
  }
  const lamps = mergeGeometries(faces)!;
  faces.forEach((g) => g.dispose());
  return { lamps, groups };
}

/** Windows of a house at night: most are dark. One print covers 8 x 8 windows. */
function windowsTexture() {
  const { c, g } = canvas(256, 256);
  g.fillStyle = "#10151f";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    const q = Math.random();
    g.fillStyle = q < 0.62 ? "#0a0e16" : q < 0.86 ? "#c99a55" : q < 0.95 ? "#e9d3a4" : "#8fb2d9";
    g.globalAlpha = q < 0.62 ? 1 : 0.45 + Math.random() * 0.55;
    g.fillRect(i * 32 + 9, j * 32 + 7, 14, 18);
    g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The town around a small ground: streets in the dark, and houses with lit windows. */
class Town {
  readonly group = new THREE.Group();
  private readonly trash: { dispose(): void }[] = [];

  constructor({ front, tiers: [t] }: Plan) {
    let a = 4242;
    const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
    const near = Math.max(front.x, front.z) + t.rows * t.deep + 14, houses: THREE.BufferGeometry[] = [];
    // Two rings of houses: low ones in front, taller ones behind.
    for (const [ring, count, low, tall] of [[near, 26, 7, 15], [near + 34, 30, 16, 42]] as const) {
      for (let i = 0; i < count; i++) {
        const angle = ((i + r() * 0.5) / count) * Math.PI * 2, w = 10 + r() * 9, d = 9 + r() * 7, h = low + r() * r() * (tall - low), far = ring + r() * 9;
        const g = new THREE.BoxGeometry(w, h, d), uv = g.getAttribute("uv"), n = g.getAttribute("normal"), shade = 0.5 + r() * 0.6, sx = Math.floor(r() * 8) / 8, sy = Math.floor(r() * 8) / 8;
        const colour = new Float32Array(uv.count * 3);
        for (let k = 0; k < uv.count; k++) {
          // A window every 3 m; roofs are dark.
          const roof = Math.abs(n.getY(k)) > 0.5, wide = Math.abs(n.getX(k)) > 0.5 ? d : w;
          uv.setXY(k, roof ? 0 : sx + (uv.getX(k) * Math.round(wide / 3)) / 8, roof ? 0 : sy + (uv.getY(k) * Math.round(h / 3)) / 8);
          colour.fill(roof ? 0.35 : shade, k * 3, k * 3 + 3);
        }
        g.setAttribute("color", new THREE.BufferAttribute(colour, 3));
        houses.push(g.applyMatrix4(place(Math.sin(angle) * far, h / 2, Math.cos(angle) * far, 0, angle + (r() - 0.5) * 0.3)));
      }
    }
    const map = windowsTexture(), walls = new THREE.MeshBasicMaterial({ map, vertexColors: true }), all = mergeGeometries(houses)!;
    houses.forEach((g) => g.dispose());
    const street = new THREE.CircleGeometry(320, 40).rotateX(-Math.PI / 2), tar = new THREE.MeshBasicMaterial({ color: "#0c0f14" });
    const ground = new THREE.Mesh(street, tar);
    ground.position.y = -0.06;
    this.group.add(new THREE.Mesh(all, walls), ground);
    this.trash.push(map, walls, all, street, tar);
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
    this.group.clear();
  }
}

/* ------------------------------------------------------------------ stadium */

export type StadiumOptions = { homeTeam: string; awayTeam: string; homeColor: string; awayColor: string; shadows: boolean };

export class Stadium {
  readonly group = new THREE.Group();
  private readonly trash: { dispose(): void }[] = [];
  private readonly goals: GoalFrame[];
  private readonly shift = { value: 0 };
  private readonly soft = { value: 0 };
  private readonly time = { value: 0 };
  private t = 0;

  constructor(o: StadiumOptions, plan: Plan) {
    const { trash, group } = this, { pitch, front: FRONT, roof: ROOF, tiers: [LOWER, UPPER] } = plan, { halfLength: L, halfWidth: W } = pitch;
    const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
    // Stands: concrete steps with coloured seats, a wall between the tiers, a dark roof.
    const path = stations(FRONT, 8, 0.16);
    const concrete = new THREE.Color("#2a2f38"), seat = new THREE.Color(o.homeColor).multiplyScalar(0.16), wall = new THREE.Color("#171b22"), roof = new THREE.Color("#0c0f15");
    const matt = keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const add = (profile: [number, number][], colour: (j: number) => THREE.Color, mat: THREE.Material = matt) => group.add(new THREE.Mesh(keep(bake(sweep(path, FRONT.r, profile, colour))), mat));
    /** Rows of seats: the further back, the deeper in the shade of what is above them. */
    const terrace = keep(terraceMaterial());
    const rows = (t: Tier, shade: (back: number) => number) => add(steps(t), (j) => (j % 2 ? seat : concrete).clone().multiplyScalar(shade(j / 2 / t.rows)), terrace);
    const rail = LOWER.base + 0.85;
    add([[-0.35, 0], [-0.35, rail], [-0.1, rail], [-0.1, LOWER.base]], () => wall);
    // The home club's banners along the wall in front of the first row.
    const banners = keep(bannerTexture(o.homeTeam, o.homeColor));
    const cloths = bake(sweep(path, FRONT.r, [[-0.38, rail - 1.43], [-0.38, rail - 0.07]], () => new THREE.Color("#ffffff")));
    const cu = cloths.getAttribute("uv");
    for (let i = 0; i < cu.count; i++) cu.setX(i, cu.getX(i) / BANNER);
    group.add(new THREE.Mesh(keep(cloths), keep(new THREE.MeshBasicMaterial({ map: banners, vertexColors: true, side: THREE.DoubleSide }))));
    rows(LOWER, (back) => 1 - back * back * 0.62);
    const lowTop = LOWER.base + LOWER.rows * LOWER.high, lowEnd = LOWER.from + LOWER.rows * LOWER.deep, last = UPPER ?? LOWER;
    if (UPPER) {
      add([[lowEnd, lowTop], [lowEnd, UPPER.base - 2.1]], () => wall);
      add([[lowEnd + 1.7, UPPER.base - 2.1], [lowEnd - 1.4, UPPER.base - 2.1], [lowEnd - 1.4, UPPER.base + 0.85], [lowEnd - 1.2, UPPER.base + 0.85], [lowEnd - 1.2, UPPER.base], [UPPER.from, UPPER.base]], () => wall);
      rows(UPPER, (back) => 0.8 - back * 0.36);
    }
    const top = last.base + last.rows * last.high, end = last.from + last.rows * last.deep;
    if (ROOF) {
      add([[end, top], [end + 1.5, top], [end + 1.5, ROOF.y + 1.5]], () => wall);
      add([[ROOF.outer, ROOF.y + 2.6], [ROOF.inner, ROOF.y + 1.4], [ROOF.inner, ROOF.y], [ROOF.outer, ROOF.y + 1.2]], () => roof);
    } else add([[end, top], [end + 0.9, top], [end + 0.9, top + 1.1], [end + 1.05, top + 1.1], [end + 1.05, 0]], () => wall);

    // Floodlights: a bright line of lamps along the edge of the roof.
    const lamps = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 5.6, 6.2), side: THREE.DoubleSide }));
    lamps.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAlong;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlong = uv.x;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAlong;").replace("#include <color_fragment>", "#include <color_fragment>\nfloat l = fract(vAlong / 2.2); diffuseColor.rgb *= .06 + smoothstep(.12, .2, l) * smoothstep(.88, .8, l);");
    };
    lamps.defines = { USE_UV: "" };
    const solid = new Pieces(), glass = new Pieces(), faces: THREE.BufferGeometry[] = [];
    /** Where groups of lamps are. */
    let groups: { x: number; y: number; z: number }[];
    if (ROOF) {
      group.add(new THREE.Mesh(keep(sweep(path, FRONT.r, [[ROOF.inner + 0.1, ROOF.y - 0.05], [ROOF.inner + 1.5, ROOF.y - 0.02]], () => roof)), lamps));
      groups = path.filter((_, i) => i % 3 === 0).map((p) => ({ x: p.x + p.nx * (ROOF.inner + 0.4), y: ROOF.y - 0.3, z: p.z + p.nz * (ROOF.inner + 0.4) }));
    } else {
      const masts = mastsOf(plan, solid);
      groups = masts.groups;
      group.add(new THREE.Mesh(keep(masts.lamps), lamps), keep(new Town(plan)).group);
    }

    // Glare: a soft star where groups of lamps face the camera.
    const star = keep(glareTexture()), square = keep(new THREE.PlaneGeometry(15, 15));
    const glow = keep(new THREE.MeshBasicMaterial({ map: star, color: new THREE.Color(0.75, 0.85, 1).multiplyScalar(0.8), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    glow.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <project_vertex>", "vec4 mvPosition = viewMatrix * vec4(instanceMatrix[3].xyz, 1.); mvPosition.xy += position.xy; gl_Position = projectionMatrix * mvPosition;");
    };
    const glare = new THREE.InstancedMesh(square, glow, groups.length);
    groups.forEach((p, i) => glare.setMatrixAt(i, place(p.x, p.y, p.z)));
    glare.frustumCulled = false;
    glare.renderOrder = 5;
    group.add(keep(glare));

    // LED boards round the pitch (on a small one they are its walls), and a ribbon along the front of the upper tier.
    const boards = keep(boardsTexture(o.homeTeam, o.awayTeam, o.homeColor, o.awayColor));
    const led = keep(ledMaterial(boards, 0.95, { uShift: this.shift, uSoft: this.soft })), ribbon = keep(ledMaterial(boards, 0.7, { uShift: this.shift, uSoft: this.soft }));
    const { cage, goalHalf: G } = pitch, boardH = cage ? BALL_PHYSICS.wallHeight - 0.08 : 0.95, bx = cage ? L + 0.02 : L + 5.2, bz = cage ? W + 0.02 : W + 4.6;
    const beside = W - G - 0.12, middle = G + 0.12 + beside / 2; // (the boards to both sides of a small goal)
    for (const [x, z, ry, len] of cage
      ? ([[0, -bz, 0, 2 * L], ...[-1, 1].flatMap((s) => [-1, 1].map((t) => [s * bx, t * middle, (-s * Math.PI) / 2, beside] as const))] as const)
      : ([[0, -bz, 0, 2 * L + 8], [-bx, 0, Math.PI / 2, 2 * W + 7], [bx, 0, -Math.PI / 2, 2 * W + 7], [-33, bz, Math.PI, 41], [33, bz, Math.PI, 41]] as const)) {
      const g = new THREE.PlaneGeometry(len, boardH);
      const uv = g.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * len) / 60 + (x + z) * 0.013); // the same scale everywhere: one lap of the picture per 60 m
      const at = place(x, boardH / 2 + 0.06, z, cage ? 0 : -0.1, ry);
      faces.push(g.applyMatrix4(at));
      solid.add(new THREE.BoxGeometry(len, boardH + 0.05, 0.12), at.clone().multiply(place(0, 0, -0.12)), "#11151c");
    }
    group.add(new THREE.Mesh(keep(mergeGeometries(faces)!), led));
    faces.forEach((g) => g.dispose());
    if (UPPER) {
      const rib = sweep(path, FRONT.r, [[lowEnd - 1.42, UPPER.base - 1.75], [lowEnd - 1.42, UPPER.base + 0.15]], () => wall);
      const ru = rib.getAttribute("uv");
      for (let i = 0; i < ru.count; i++) ru.setX(i, ru.getX(i) / 120);
      group.add(new THREE.Mesh(keep(rib), ribbon));
      ribbon.side = THREE.DoubleSide;
    }

    const net = keep(netTexture());
    this.goals = [-L, L].map((x) => new GoalFrame(x, pitch, o.shadows, net, trash));
    this.goals.forEach((g) => group.add(g.group));
    if (cage) group.add(new THREE.Mesh(keep(fence(pitch, solid, glass)), keep(new THREE.MeshBasicMaterial({ map: net, color: "#7f8894", transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }))));
    // Dugouts in the teams' colours.
    for (const [x, colour] of cage ? [] : ([[-15, o.homeColor], [15, o.awayColor]] as const)) {
      const box = (into: Pieces, w: number, h: number, d: number, px: number, py: number, pz: number, tint: string) => into.add(new THREE.BoxGeometry(w, h, d), place(x + px, py, W + 6.2 + pz), tint);
      box(solid, 10, 0.12, 1.9, 0, 0.06, 0, "#20262f");
      box(glass, 10, 0.08, 1.7, 0, 2.05, 0.05, "#c4d6e4");
      box(glass, 10, 1.9, 0.06, 0, 1.05, 0.88, "#c4d6e4");
      for (let i = 0; i < 12; i++) {
        box(solid, 0.6, 0.12, 0.5, -4.4 + i * 0.8, 0.5, 0.35, colour);
        box(solid, 0.6, 0.75, 0.1, -4.4 + i * 0.8, 0.9, 0.62, colour);
      }
    }
    // Corner flags: the cloths flutter.
    const flags: THREE.BufferGeometry[] = [];
    for (const [x, z] of cage ? [] : [[-L, -W], [L, -W], [-L, W], [L, W]]) {
      solid.add(new THREE.CylinderGeometry(0.02, 0.025, 1.55, 8), place(x, 0.775, z), "#f3f4f6");
      flags.push(new THREE.PlaneGeometry(0.46, 0.34, 8, 1).translate(0.23, 0, 0).applyMatrix4(place(x, 1.36, z)));
    }
    const things = new THREE.Mesh(keep(solid.one()), matt);
    things.castShadow = o.shadows;
    group.add(things, new THREE.Mesh(keep(glass.one()), keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }))));
    if (!flags.length) return;
    const yellow = keep(new THREE.MeshBasicMaterial({ color: "#d3ad19", side: THREE.DoubleSide }));
    yellow.defines = { USE_UV: "" };
    yellow.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;").replace("#include <begin_vertex>", `#include <begin_vertex>
        float wave = uTime * 7. + position.z * .3 - uv.x * 5.;
        transformed.y -= uv.x * .03;
        transformed.z += sin(wave) * .06 * uv.x;`);
    };
    group.add(new THREE.Mesh(keep(mergeGeometries(flags)!), yellow));
    flags.forEach((g) => g.dispose());
  }

  get casters() {
    return this.goals.flatMap((g) => g.casters);
  }

  /** `soft`: how far out of focus the background is (0–1). */
  update(dt: number, ball: { x: number; y: number; z: number; netted: boolean }, soft: number) {
    this.t += dt;
    // The boards change to the next message every few seconds with a quick slide.
    const every = 7, n = Math.floor(this.t / every), f = Math.min(1, (this.t - n * every) / 0.7);
    this.shift.value = ((n + f * f * (3 - 2 * f)) / 8) % 1;
    this.soft.value += (soft - this.soft.value) * (1 - Math.exp(-dt * 6));
    this.goals.forEach((g) => g.update(dt, ball));
    this.time.value = this.t;
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
    this.group.clear();
  }
}
