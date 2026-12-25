/**
 * The stadium at night: a mown pitch with crisp markings, two tiers of seats all the way round, a
 * roof with floodlights, LED boards, goals with nets that bulge, dugouts and corner flags. All
 * built by code — nothing to download. Browser-only (three.js, no React).
 */
import * as THREE from "three";

import { PITCH } from "@/lib/match3d/director";

import type { Seat } from "./crowd";

const L = PITCH.halfLength, W = PITCH.halfWidth;
/** Front row of the stands: half-length, half-width and corner radius (metres). */
const FRONT = { x: L + 9, z: W + 9, r: 17 };
const LOWER = { rows: 22, deep: 0.8, high: 0.42, from: 0, base: 1.2 };
const UPPER = { rows: 20, deep: 0.85, high: 0.6, from: 19.4, base: 14.2 };
const ROOF = { inner: 3, outer: 40, y: 32 };

/* ------------------------------------------------------------------ helpers */

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
};

/** Points around the pitch: where the front row is, and which way is "back". */
type Station = { x: number; z: number; nx: number; nz: number; s: number };

function stations(step: number, cornerStep = 0.2): Station[] {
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
function sweep(path: Station[], profile: [number, number][], colour: (stretch: number) => THREE.Color, closed = true) {
  const n = path.length, m = profile.length - 1, cols = closed ? n : n - 1;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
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
  g.setIndex(idx);
  return g;
}

const steps = (t: typeof LOWER): [number, number][] => {
  const p: [number, number][] = [];
  for (let k = 0; k < t.rows; k++) p.push([t.from + k * t.deep, t.base + k * t.high], [t.from + (k + 1) * t.deep, t.base + k * t.high]);
  p.push([t.from + t.rows * t.deep, t.base + t.rows * t.high]);
  return p;
};

/** Every occupied seat, in blocks along the stands. `density` 0–1. */
export function seats(density: number, blocks = 20): Seat[][] {
  const out: Seat[][] = Array.from({ length: blocks }, () => []);
  let a = 12345;
  const r = () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
  const gap = 0.58;
  const path = stations(gap, gap / FRONT.r), total = path[path.length - 1].s;
  for (const [t, dark] of [[LOWER, 0], [UPPER, 1]] as const) {
    for (let k = 0; k < t.rows; k++) {
      const e = t.from + (k + 0.45) * t.deep;
      const spread = (FRONT.r + e) / FRONT.r; // more seats around the outside of a corner
      for (const p of path) {
        const corner = Math.abs(p.nx) > 0.01 && Math.abs(p.nz) > 0.01;
        const n = corner ? spread : 1;
        for (let q = 0; q < Math.floor(n + r()); q++) {
          if (r() > density * 0.95) continue;
          if ((p.s + 7) % 15 < 1.3) continue; // aisles
          const j = corner ? ((q + r()) / n - 0.5) * gap : (r() - 0.5) * 0.12;
          // Along the row: at right angles to "back".
          const x = p.x + p.nx * e - p.nz * j * (corner ? spread : 1), z = p.z + p.nz * e + p.nx * j * (corner ? spread : 1);
          // The back rows sit in the shade of the tier above or the roof.
          const depth = k / t.rows;
          const light = dark ? 0.62 - depth * 0.22 : 0.86 - depth * depth * 0.42;
          out[Math.min(blocks - 1, Math.floor((p.s / total) * blocks))].push({ x, y: t.base + k * t.high, z, side: x > L + 4 && z < 8 ? -1 : 1, light });
        }
      }
    }
  }
  return out;
}

/* -------------------------------------------------------------------- grass */

/** Smooth random noise that repeats without seams (r, g, b, a = four sizes). */
function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const layer = (cells: number, k: number) => {
    const v = Array.from({ length: cells * cells }, () => Math.random());
    const at = (x: number, y: number) => v[((y + cells) % cells) * cells + ((x + cells) % cells)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells, ix = Math.floor(fx), iy = Math.floor(fy);
      const s = (t: number) => t * t * (3 - 2 * t), u = s(fx - ix), w = s(fy - iy);
      const n = (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - w) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * w;
      data[(y * size + x) * 4 + k] = n * 255;
    }
  };
  [8, 24, 64, 128].forEach(layer);
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** A patch of real-looking turf seen from above: thousands of single blades. */
function bladesTexture(size = 512) {
  const { c, g } = canvas(size, size);
  g.fillStyle = "rgb(92,92,92)";
  g.fillRect(0, 0, size, size);
  const N = 26000;
  for (let i = 0; i < N; i++) {
    const x = Math.random() * size, y = Math.random() * size, a = Math.random() * Math.PI * 2, l = 5 + Math.random() * 9;
    const v = Math.round(38 + (i / N) * 130 + (Math.random() - 0.5) * 90);
    g.strokeStyle = `rgba(${v},${v},${Math.round(v * 0.8)},0.75)`;
    g.lineWidth = 0.7 + Math.random() * 0.9;
    const dx = Math.cos(a) * l, dy = Math.sin(a) * l;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox < -25 || x + ox > size + 25 || y + oy < -25 || y + oy > size + 25) continue;
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.quadraticCurveTo(x + ox + dx * 0.5 + dy * 0.15, y + oy + dy * 0.5 - dx * 0.15, x + ox + dx, y + oy + dy);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  return t;
}

/** The pitch: mown bands, turf detail up close, and markings drawn by the shader (sharp at any distance). */
function pitch(trash: { dispose(): void }[]) {
  const noise = noiseTexture(), blades = bladesTexture();
  const g = new THREE.PlaneGeometry(150, 112).rotateX(-Math.PI / 2);
  const m = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0 });
  trash.push(noise, blades, g, m);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = { value: noise };
    sh.uniforms.uBlades = { value: blades };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vPitch;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPitch = position.xz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec2 vPitch;
        uniform sampler2D uNoise, uBlades;
        float rectLine(vec2 p, vec2 b) { vec2 d = abs(p) - b; return abs(length(max(d, 0.)) + min(max(d.x, d.y), 0.)); }
        /** Distance to the nearest marking, in metres. */
        float markings(vec2 p) {
          vec2 a = abs(p);
          float d = rectLine(p, vec2(${L.toFixed(1)}, ${W.toFixed(1)}));
          if (a.y < ${W.toFixed(1)}) d = min(d, a.x);
          d = min(d, abs(length(p) - 9.15));
          d = min(d, length(p) - .06);
          vec2 q = vec2(${L.toFixed(1)} - a.x, p.y); // from the goal line inwards
          d = min(d, rectLine(q - vec2(8.25, 0.), vec2(8.25, 20.16)));
          d = min(d, rectLine(q - vec2(2.75, 0.), vec2(2.75, 9.16)));
          d = min(d, length(q - vec2(11., 0.)) - .06);
          if (q.x > 16.5) d = min(d, abs(length(q - vec2(11., 0.)) - 9.15));
          vec2 k = vec2(${L.toFixed(1)} - a.x, ${W.toFixed(1)} - a.y);
          if (k.x > 0. && k.y > 0.) d = min(d, abs(length(k) - 1.));
          return d;
        }`)
      .replace("#include <map_fragment>", `
        vec2 P = vPitch;
        float far = length(fwidth(P));
        float inPlay = step(abs(P.x), 57.) * step(abs(P.y), 38.5);
        // Mown bands: the grass lies one way, then the other, so they swap as the camera goes round.
        vec3 toEye = normalize(cameraPosition - vec3(P.x, 0., P.y));
        float bandW = ${(105 / 18).toFixed(4)};
        float e = fract((P.x + 52.5) / (bandW * 2.));
        float w = clamp(far / (bandW * 2.), .004, .2);
        float band = smoothstep(.5 - w, .5 + w, e) - smoothstep(1. - w, 1., e) + (1. - smoothstep(0., w, e)) * 0.;
        float across = fract((P.y + 34.) / 11.334);
        float band2 = smoothstep(.5 - .02, .5 + .02, across) - smoothstep(.98, 1., across);
        float lie = (band * 2. - 1.) * (.55 + .45 * abs(toEye.z)) + (band2 * 2. - 1.) * .22;
        vec4 n1 = texture2D(uNoise, P / 46.), n2 = texture2D(uNoise, P / 7.3);
        float patchy = (n1.r - .5) * .7 + (n1.g - .5) * .5 + (n2.b - .5) * .35;
        vec3 grass = mix(vec3(.041, .112, .024), vec3(.074, .172, .036), .5 + lie * .32 + patchy * .42);
        // Turf is never one flat colour: finer and coarser grain, whatever the camera can still see.
        float grain = (texture2D(uNoise, P / 3.1).a - .5) * .34 + (texture2D(uNoise, P.yx / 1.13).b - .5) * .3 + (texture2D(uNoise, P / .41).b - .5) * .26;
        grass *= 1. + grain;
        // Worn, drier turf in the goalmouths and the centre.
        float worn = exp(-pow(length((vec2(50.5 - abs(P.x), P.y)) / vec2(3.4, 4.6)), 2.)) + .5 * exp(-dot(P, P) / 9.);
        grass = mix(grass, vec3(.19, .2, .075), clamp(worn * (.35 + n2.g * .6), 0., .5));
        // Single blades up close.
        float near = clamp(1. - far * 26., 0., 1.);
        vec3 bl = texture2D(uBlades, P / 1.1).rgb;
        float tuft = texture2D(uNoise, P / 1.7).a * .6 + texture2D(uNoise, P / .53).b * .4;
        grass *= mix(vec3(1.), (.38 + bl * 1.75) * (.72 + tuft * .56), .3 + .7 * near);
        // Paint: a little uneven, blades poking through.
        float d = markings(P);
        float aa = max(far * .7, .004);
        float paint = 1. - smoothstep(.06 - aa, .06 + aa, d);
        paint *= mix(1., clamp(.12 + .055 / max(far, .055), 0., 1.), step(.055, far)); // far away a line covers part of a pixel
        paint *= .8 + .2 * smoothstep(.12, .4, bl.g);
        grass = mix(grass, vec3(.82, .85, .8), clamp(paint, 0., 1.) * .93);
        // Outside the lines: a darker surround.
        diffuseColor.rgb = mix(vec3(.03, .075, .024) * (.7 + .6 * n2.g), grass, inPlay);`);
  };
  m.customProgramCacheKey = () => "pitch-3";
  const mesh = new THREE.Mesh(g, m);
  return mesh;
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
  private readonly hit = { value: new THREE.Vector4(0, 0, 0, 0) };
  private readonly d: number;
  private age = 9;

  constructor(x: number, shadows: boolean, net: THREE.Texture, trash: { dispose(): void }[]) {
    const d = (this.d = Math.sign(x)), H = PITCH.goalHeight, G = PITCH.goalHalf, r = 0.06, deep = 2.0, top = 0.95;
    this.group.position.x = x;
    const white = new THREE.MeshStandardMaterial({ color: "#f2f4f7", roughness: 0.28, metalness: 0.05 });
    const grey = new THREE.MeshStandardMaterial({ color: "#aeb6c0", roughness: 0.4, metalness: 0.5 });
    const tube = (a: number[], b: number[], rad: number, mat: THREE.Material) => {
      const A = new THREE.Vector3(...(a as [number, number, number])), B = new THREE.Vector3(...(b as [number, number, number]));
      const g = new THREE.CylinderGeometry(rad, rad, A.distanceTo(B), 14);
      const m = new THREE.Mesh(g, mat);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize());
      m.castShadow = shadows;
      trash.push(g);
      this.group.add(m);
    };
    for (const z of [-G - r, G + r]) {
      tube([0, 0, z], [0, H + r, z], r, white);
      tube([0, H + r, z], [d * top, H + r, z], 0.022, grey);
      tube([d * top, H + r, z], [d * deep, 0.02, z], 0.022, grey);
      tube([0, 0.02, z], [d * deep, 0.02, z], 0.022, grey);
    }
    tube([0, H + r, -G - r * 2], [0, H + r, G + r * 2], r, white);
    tube([d * deep, 0.02, -G - r], [d * deep, 0.02, G + r], 0.022, grey);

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
    const m = new THREE.MeshStandardMaterial({ map: net, color: "#ffffff", transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.8, emissive: "#ffffff", emissiveIntensity: 0.12 });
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
    trash.push(g, m, white, grey);
  }

  /** The ball pushes the net out; it swings back. */
  update(dt: number, ball: { x: number; y: number; z: number; netted: boolean }) {
    this.age += dt;
    const h = this.hit.value;
    if (ball.netted && Math.sign(ball.x) === this.d && Math.abs(ball.x) > Math.abs(this.group.position.x) + 1.1) {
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

/* ------------------------------------------------------------------ stadium */

export type StadiumOptions = { homeTeam: string; awayTeam: string; homeColor: string; awayColor: string; shadows: boolean };

export class Stadium {
  readonly group = new THREE.Group();
  private readonly trash: { dispose(): void }[] = [];
  private readonly goals: GoalFrame[];
  private readonly shift = { value: 0 };
  private readonly soft = { value: 0 };
  private readonly flags: THREE.Mesh[] = [];
  private t = 0;

  constructor(o: StadiumOptions) {
    const { trash, group } = this;
    const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
    const grass = pitch(trash);
    grass.receiveShadow = o.shadows;
    group.add(grass);

    // Stands: concrete steps with coloured seats, a wall between the tiers, a dark roof.
    const path = stations(8, 0.16);
    const concrete = new THREE.Color("#2a2f38"), seat = new THREE.Color(o.homeColor).multiplyScalar(0.13), wall = new THREE.Color("#171b22"), roof = new THREE.Color("#0c0f15");
    const cloth = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
    const add = (profile: [number, number][], colour: (j: number) => THREE.Color, mat: THREE.Material = cloth) => {
      const m = new THREE.Mesh(keep(sweep(path, profile, colour)), mat);
      group.add(m);
      return m;
    };
    add([[-0.35, 0], [-0.35, 2.05], [-0.1, 2.05], [-0.1, LOWER.base]], () => wall);
    // The home club's banners along the wall in front of the first row.
    const banners = keep(bannerTexture(o.homeTeam, o.homeColor));
    const cloths = sweep(path, [[-0.38, 0.62], [-0.38, 1.98]], () => new THREE.Color("#ffffff"));
    const cu = cloths.getAttribute("uv");
    for (let i = 0; i < cu.count; i++) cu.setX(i, cu.getX(i) / BANNER);
    group.add(new THREE.Mesh(keep(cloths), keep(new THREE.MeshStandardMaterial({ map: banners, roughness: 0.95, side: THREE.DoubleSide }))));
    add(steps(LOWER), (j) => (j % 2 ? seat : concrete));
    const lowTop = LOWER.base + LOWER.rows * LOWER.high, lowEnd = LOWER.from + LOWER.rows * LOWER.deep;
    add([[lowEnd, lowTop], [lowEnd, UPPER.base - 2.1]], () => wall);
    add([[lowEnd + 1.7, UPPER.base - 2.1], [lowEnd - 1.4, UPPER.base - 2.1], [lowEnd - 1.4, UPPER.base + 0.85], [lowEnd - 1.2, UPPER.base + 0.85], [lowEnd - 1.2, UPPER.base], [UPPER.from, UPPER.base]], () => wall);
    add(steps(UPPER), (j) => (j % 2 ? seat : concrete));
    const upTop = UPPER.base + UPPER.rows * UPPER.high, upEnd = UPPER.from + UPPER.rows * UPPER.deep;
    add([[upEnd, upTop], [upEnd + 1.5, upTop], [upEnd + 1.5, ROOF.y + 1.5]], () => wall);
    add([[ROOF.outer, ROOF.y + 2.6], [ROOF.inner, ROOF.y + 1.4], [ROOF.inner, ROOF.y], [ROOF.outer, ROOF.y + 1.2]], () => roof);

    // Floodlights: a bright line of lamps along the edge of the roof.
    const lamps = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 5.6, 6.2), side: THREE.DoubleSide }));
    lamps.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAlong;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlong = uv.x;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAlong;").replace("#include <color_fragment>", "#include <color_fragment>\nfloat l = fract(vAlong / 2.2); diffuseColor.rgb *= .06 + smoothstep(.12, .2, l) * smoothstep(.88, .8, l);");
    };
    const strip = sweep(path, [[ROOF.inner + 0.1, ROOF.y - 0.05], [ROOF.inner + 1.5, ROOF.y - 0.02]], () => roof);
    strip.setAttribute("uv", strip.getAttribute("uv"));
    lamps.defines = { USE_UV: "" };
    group.add(new THREE.Mesh(keep(strip), lamps));

    // Glare: a soft star where groups of lamps face the camera.
    const star = keep(glareTexture());
    const glow = keep(new THREE.SpriteMaterial({ map: star, color: new THREE.Color(0.75, 0.85, 1).multiplyScalar(0.8), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    path.forEach((p, i) => {
      if (i % 3) return;
      const s = new THREE.Sprite(glow);
      s.position.set(p.x + p.nx * (ROOF.inner + 0.4), ROOF.y - 0.3, p.z + p.nz * (ROOF.inner + 0.4));
      s.scale.set(15, 15, 1);
      s.renderOrder = 5;
      group.add(s);
    });

    // LED boards round the pitch, and a ribbon along the front of the upper tier.
    const boards = keep(boardsTexture(o.homeTeam, o.awayTeam, o.homeColor, o.awayColor));
    const led = keep(ledMaterial(boards, 0.95, { uShift: this.shift, uSoft: this.soft })), ribbon = keep(ledMaterial(boards, 0.7, { uShift: this.shift, uSoft: this.soft }));
    const dark = keep(new THREE.MeshStandardMaterial({ color: "#11151c", roughness: 0.7 }));
    const boardH = 0.95, bx = L + 5.2, bz = W + 4.6;
    for (const [x, z, ry, len] of [[0, -bz, 0, 2 * L + 8], [-bx, 0, Math.PI / 2, 2 * W + 7], [bx, 0, -Math.PI / 2, 2 * W + 7], [-33, bz, Math.PI, 41], [33, bz, Math.PI, 41]] as const) {
      const g = keep(new THREE.PlaneGeometry(len, boardH));
      const uv = g.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * len) / 60 + (x + z) * 0.013); // the same scale everywhere: one lap of the picture per 60 m
      const face = new THREE.Mesh(g, led);
      const lean = new THREE.Group();
      lean.position.set(x, boardH / 2 + 0.06, z);
      lean.rotation.y = ry;
      face.rotation.x = -0.1;
      const back = new THREE.Mesh(keep(new THREE.BoxGeometry(len, boardH + 0.05, 0.12)), dark);
      back.position.z = -0.12;
      back.rotation.x = -0.1;
      back.castShadow = o.shadows;
      lean.add(face, back);
      group.add(lean);
    }
    const rib = sweep(path, [[lowEnd - 1.42, UPPER.base - 1.75], [lowEnd - 1.42, UPPER.base + 0.15]], () => wall);
    const ru = rib.getAttribute("uv");
    for (let i = 0; i < ru.count; i++) ru.setX(i, ru.getX(i) / 120);
    group.add(new THREE.Mesh(keep(rib), ribbon));
    ribbon.side = THREE.DoubleSide;

    const net = keep(netTexture());
    this.goals = [-L, L].map((x) => new GoalFrame(x, o.shadows, net, trash));
    this.goals.forEach((g) => group.add(g.group));
    this.furniture(o, keep);
  }

  /** Dugouts, the tunnel and the corner flags. */
  private furniture(o: StadiumOptions, keep: <T extends { dispose(): void }>(x: T) => T) {
    const glass = keep(new THREE.MeshStandardMaterial({ color: "#9fb6c8", transparent: true, opacity: 0.28, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false }));
    const frame = keep(new THREE.MeshStandardMaterial({ color: "#20262f", roughness: 0.6 }));
    for (const [x, colour] of [[-15, o.homeColor], [15, o.awayColor]] as const) {
      const g = new THREE.Group();
      g.position.set(x, 0, W + 6.2);
      const box = (w: number, h: number, d: number, px: number, py: number, pz: number, mat: THREE.Material) => {
        const m = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), mat);
        m.position.set(px, py, pz);
        m.castShadow = o.shadows;
        g.add(m);
      };
      const seat = keep(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5 }));
      box(10, 0.12, 1.9, 0, 0.06, 0, frame);
      box(10, 0.08, 1.7, 0, 2.05, 0.05, glass);
      box(10, 1.9, 0.06, 0, 1.05, 0.88, glass);
      for (let i = 0; i < 12; i++) {
        box(0.6, 0.12, 0.5, -4.4 + i * 0.8, 0.5, 0.35, seat);
        box(0.6, 0.75, 0.1, -4.4 + i * 0.8, 0.9, 0.62, seat);
      }
      this.group.add(g);
    }
    const pole = keep(new THREE.CylinderGeometry(0.02, 0.025, 1.55, 8)), cloth = keep(new THREE.PlaneGeometry(0.46, 0.34, 8, 1));
    const white = keep(new THREE.MeshStandardMaterial({ color: "#f3f4f6", roughness: 0.4 })), yellow = keep(new THREE.MeshStandardMaterial({ color: "#ffd21f", roughness: 0.8, side: THREE.DoubleSide }));
    for (const [x, z] of [[-L, -W], [L, -W], [-L, W], [L, W]]) {
      const p = new THREE.Mesh(pole, white);
      p.position.set(x, 0.775, z);
      p.castShadow = o.shadows;
      const f = new THREE.Mesh(cloth.clone(), yellow);
      keep(f.geometry);
      f.position.set(x, 1.36, z);
      this.flags.push(f);
      this.group.add(p, f);
    }
  }

  /** `soft`: how far out of focus the background is (0–1). */
  update(dt: number, ball: { x: number; y: number; z: number; netted: boolean }, soft: number) {
    this.t += dt;
    // The boards change to the next message every few seconds with a quick slide.
    const every = 7, n = Math.floor(this.t / every), f = Math.min(1, (this.t - n * every) / 0.7);
    this.shift.value = ((n + f * f * (3 - 2 * f)) / 8) % 1;
    this.soft.value += (soft - this.soft.value) * (1 - Math.exp(-dt * 6));
    this.goals.forEach((g) => g.update(dt, ball));
    this.flags.forEach((m, i) => {
      const p = m.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const u = (k % 9) / 8;
        p.setXYZ(k, u * 0.46, (k < 9 ? 0.17 : -0.17) - u * 0.03, Math.sin(this.t * 7 + i * 2 - u * 5) * 0.06 * u);
      }
      p.needsUpdate = true;
    });
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
    this.group.clear();
  }
}
