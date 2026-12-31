/**
 * The ground itself, from the street court to the full bowl: stands with their roofs, floodlights,
 * boards round the pitch, dugouts, the clubhouse and its name over the far stand. A `Plan` says what
 * is there (the pitch is in grass.ts, the goals in goals.ts, the houses around it in town.ts). All
 * built by code — nothing to download. Browser-only (three.js, no React).
 */
import * as THREE from "three";

import type { StadiumDesign } from "@/lib/game/stadium";
import { BALL_PHYSICS } from "@/lib/match3d/director";
import { depthOf, type Plan, type Stand, type Tier } from "@/lib/match3d/ground";

import { AISLE, bake, canvas, Glow, halos, join, painted, Pieces, place, SEAT, stations, straightPath, sweep, terraceMaterial, type Station, type Trash } from "./build";
import type { Seat } from "./crowd";
import { fence, GoalFrame, netTexture } from "./goals";
import type { Daylight } from "./mood";

const steps = (t: Tier): [number, number][] => {
  const p: [number, number][] = [];
  for (let k = 0; k < t.rows; k++) p.push([t.from + k * t.deep, t.base + k * t.high], [t.from + (k + 1) * t.deep, t.base + k * t.high]);
  p.push([t.from + t.rows * t.deep, t.base + t.rows * t.high]);
  return p;
};

/** The front row of a stand, a point every `step` metres. */
const pathOf = (front: Plan["front"], stand: Stand, step: number, cornerStep?: number): Station[] =>
  stand.side === "round" ? stations(front, step, cornerStep) : straightPath(front, stand.side, stand.half, step);

/** Every occupied seat, in blocks along the stands. `density` 0–1. */
export function seats({ front: FRONT, stands, pitch }: Plan, density: number): Seat[][] {
  const out: Seat[][] = [];
  let a = 12345;
  const r = () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
  const gap = SEAT;
  for (const stand of stands) {
    const path = pathOf(FRONT, stand, gap, gap / FRONT.r), total = path[path.length - 1].s, blocks = Math.max(1, Math.round(total / 22)), first = out.length;
    for (let i = 0; i < blocks; i++) out.push([]);
    stand.tiers.forEach((t, dark) => {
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
            const light = dark ? 0.62 - depth * 0.22 : 0.86 - depth * depth * (stand.roof ? 0.42 : 0.16);
            out[first + Math.min(blocks - 1, Math.floor((p.s / total) * blocks))].push({ x, y: t.base + k * t.high, z, side: x > pitch.halfLength + 2 && z < pitch.halfWidth * 0.24 ? -1 : 1, light });
          }
        }
      }
    });
  }
  return out;
}

/* ---------------------------------------------------------------- pictures */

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

/** The name of the ground in lit letters, its neighbourhood in smaller ones. */
function nameTexture(name: string, area: string | null, ink: string) {
  const { c, g } = canvas(1024, 128);
  g.fillStyle = "#0a0d13";
  g.fillRect(0, 0, 1024, 128);
  g.strokeStyle = ink;
  g.lineWidth = 5;
  g.strokeRect(6, 6, 1012, 116);
  g.textAlign = "center";
  g.textBaseline = "middle";
  const line = (text: string, y: number, size: number, colour: string) => {
    g.save();
    g.translate(512, y);
    g.font = `900 ${size}px Arial, Helvetica, sans-serif`;
    g.scale(Math.min(1, 940 / g.measureText(text).width), 1);
    g.fillStyle = colour;
    g.fillText(text, 0, 0);
    g.restore();
  };
  // (Greek capitals have no accents: the Greek rules leave the other languages alone.)
  line(name.toLocaleUpperCase("el"), area ? 50 : 67, area ? 66 : 82, "#ffffff");
  if (area) line(area.toLocaleUpperCase("el"), 101, 30, ink);
  return painted(c, false);
}

/** The outside of a round ground: three storeys of lit arches. One print is 12 m wide. */
function archesTexture() {
  const { c, g } = canvas(256, 512);
  g.fillStyle = "#c9c4ba";
  g.fillRect(0, 0, 256, 512);
  for (let j = 0; j < 3; j++) {
    const y = 60 + j * 150;
    g.fillStyle = "#8f8a80";
    g.fillRect(0, y - 34, 256, 7);
    for (let i = 0; i < 2; i++) {
      const x = i * 128 + 64, light = g.createLinearGradient(0, y, 0, y + 104);
      light.addColorStop(0, "#8a5a26");
      light.addColorStop(1, "#ffd08a");
      g.fillStyle = j === 2 ? "#14171d" : light;
      g.beginPath();
      g.arc(x, y + 34, 36, Math.PI, 0);
      g.lineTo(x + 36, y + (j === 2 ? 92 : 104));
      g.lineTo(x - 36, y + (j === 2 ? 92 : 104));
      g.fill();
    }
  }
  return painted(c, true, false);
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

/* ------------------------------------------------------------------ stadium */

/** What the roofs are made of. */
const ROOFS: Record<StadiumDesign, string> = { classic: "#866a5e", modern: "#7d8896", bowl: "#4d7355", fortress: "#4d7690" };

export type StadiumOptions = { homeTeam: string; awayTeam: string; homeColor: string; awayColor: string; shadows: boolean };

export class Stadium {
  readonly group = new THREE.Group();
  private readonly trash: Trash = [];
  private readonly goals: GoalFrame[];
  private readonly shift = { value: 0 };
  private readonly soft = { value: 0 };
  private readonly time = { value: 0 };
  private t = 0;

  constructor(o: StadiumOptions, plan: Plan, private readonly light: Daylight) {
    const { trash, group } = this, { pitch, ground, stands } = plan, { halfLength: L, halfWidth: W } = pitch;
    const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
    const matt = keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const solid = new Pieces(light), glass = new Pieces(light), outside = new Pieces(light, true), glow = new Glow();
    /** Lamps: their faces, and where groups of them dazzle. */
    const lampFaces: THREE.BufferGeometry[] = [], stars: { x: number; y: number; z: number; size: number; colour: THREE.Color }[] = [];
    const cold = new THREE.Color(0.75, 0.85, 1).multiplyScalar(0.8 * light.mood.glare), warm = new THREE.Color(1, 0.72, 0.4).multiplyScalar(0.7);

    const banners = keep(bannerTexture(o.homeTeam, o.homeColor)), cloth = keep(new THREE.MeshBasicMaterial({ map: banners, vertexColors: true, side: THREE.DoubleSide }));
    const terrace = keep(terraceMaterial());
    for (const stand of stands) this.stand(plan, stand, o.homeColor, { matt, terrace, cloth, keep, solid, outside, lampFaces, stars, cold });

    if (stands[0].side !== "round" && !pitch.cage) this.rail(plan, solid);
    this.masts(plan, solid, lampFaces, stars, cold, warm);
    if (plan.club.level > 1) clubhouse(plan, solid, glow, glass, o.homeColor);
    if (ground.name) this.sign(plan, keep, solid, o.homeColor);

    if (lampFaces.length) {
      const lamps = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 5.6, 6.2), side: THREE.DoubleSide }));
      lamps.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAlong;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlong = uv.x;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAlong;").replace("#include <color_fragment>", "#include <color_fragment>\nfloat l = fract(vAlong / 2.2); diffuseColor.rgb *= .06 + smoothstep(.12, .2, l) * smoothstep(.88, .8, l);");
      };
      lamps.defines = { USE_UV: "" };
      lampFaces.forEach((g) => ["color", "wide"].forEach((a) => g.deleteAttribute(a)));
      group.add(new THREE.Mesh(keep(join(lampFaces)), lamps));
    }
    if (stars.length) group.add(halos(stars, trash));

    this.boards(plan, o, keep, solid);
    const net = keep(netTexture());
    this.goals = [-L, L].map((x) => new GoalFrame(x, pitch, o.shadows, net, trash));
    this.goals.forEach((g) => group.add(g.group));
    const wire = keep(new THREE.MeshBasicMaterial({ map: net, color: "#7f8894", transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }));
    if (pitch.cage) group.add(new THREE.Mesh(keep(fence(pitch, solid, glass)), wire));
    // On an open ground nobody wants to fetch the ball from the street.
    else if (stands[0].side !== "round" && stands[0].tiers[0].rows < 10) group.add(new THREE.Mesh(keep(ballStops(plan, solid)), wire));

    // Dugouts in the teams' colours.
    for (const [x, colour] of pitch.cage ? [] : ([[-15, o.homeColor], [15, o.awayColor]] as const)) {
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
    for (const [x, z] of pitch.cage ? [] : [[-L, -W], [L, -W], [-L, W], [L, W]]) {
      solid.add(new THREE.CylinderGeometry(0.02, 0.025, 1.55, 8), place(x, 0.775, z), "#f3f4f6");
      flags.push(new THREE.PlaneGeometry(0.46, 0.34, 8, 1).translate(0.23, 0, 0).applyMatrix4(place(x, 1.36, z)));
    }
    const things = new THREE.Mesh(keep(solid.one()), matt);
    things.castShadow = o.shadows;
    group.add(things);
    if (!outside.empty) group.add(new THREE.Mesh(keep(outside.one()), matt));
    if (!glass.empty) group.add(new THREE.Mesh(keep(glass.one()), keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }))));
    if (!glow.empty) group.add(glow.mesh(trash));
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
    group.add(new THREE.Mesh(keep(join(flags)), yellow));
  }

  /** Concrete steps with coloured seats, a wall in front and behind, and a dark roof over them. */
  private stand(plan: Plan, stand: Stand, colour: string, m: { matt: THREE.Material; terrace: THREE.Material; cloth: THREE.Material; keep: <T extends { dispose(): void }>(x: T) => T; solid: Pieces; outside: Pieces; lampFaces: THREE.BufferGeometry[]; stars: { x: number; y: number; z: number; size: number; colour: THREE.Color }[]; cold: THREE.Color }) {
    const { group, light } = this, { front: FRONT, pitch, ground: { design } } = plan, { tiers: [LOWER, UPPER], roof: ROOF } = stand, open = stand.side !== "round", { keep } = m;
    const path = pathOf(FRONT, stand, 8, 0.16);
    const concrete = new THREE.Color("#2a2f38"), wall = new THREE.Color(open ? "#3b4048" : "#171b22"), dark = new THREE.Color("#0c0f15"), top = new THREE.Color(ROOFS[design]);
    // A few rows are wooden benches, more of them have seats in the club's colour.
    const seat = open && LOWER.rows < 6 ? new THREE.Color("#6b4526").multiplyScalar(0.6) : new THREE.Color(colour).multiplyScalar(0.16);
    const shape = (profile: [number, number][], tint: (j: number) => THREE.Color) => sweep(path, FRONT.r, profile, tint, open);
    const add = (profile: [number, number][], tint: (j: number) => THREE.Color, mat: THREE.Material = m.matt) => group.add(new THREE.Mesh(keep(bake(shape(profile, tint), light)), mat));
    /** Rows of seats: the further back, the deeper in the shade of what is above them. */
    const rows = (t: Tier, shade: (back: number) => number) => add(steps(t), (j) => (j % 2 ? seat : concrete).clone().multiplyScalar(shade(j / 2 / t.rows)), m.terrace);
    const rail = LOWER.base + 0.85;
    add([[-0.35, 0], [-0.35, rail], [-0.1, rail], [-0.1, LOWER.base]], () => wall);
    // The home club's banners along the wall in front of the first row.
    const cloths = bake(shape([[-0.38, Math.max(0.04, rail - 1.43)], [-0.38, rail - 0.07]], () => new THREE.Color("#ffffff")), light), cu = cloths.getAttribute("uv");
    for (let i = 0; i < cu.count; i++) cu.setX(i, cu.getX(i) / BANNER);
    group.add(new THREE.Mesh(keep(cloths), m.cloth));
    rows(LOWER, (back) => 1 - back * back * (ROOF ? 0.62 : 0.2));
    const lowTop = LOWER.base + LOWER.rows * LOWER.high, lowEnd = LOWER.from + LOWER.rows * LOWER.deep, last = UPPER ?? LOWER;
    if (UPPER) {
      add([[lowEnd, lowTop], [lowEnd, UPPER.base - 2.1]], () => wall);
      add([[lowEnd + 1.7, UPPER.base - 2.1], [lowEnd - 1.4, UPPER.base - 2.1], [lowEnd - 1.4, UPPER.base + 0.85], [lowEnd - 1.2, UPPER.base + 0.85], [lowEnd - 1.2, UPPER.base], [UPPER.from, UPPER.base]], () => wall);
      rows(UPPER, (back) => 0.8 - back * 0.36);
    }
    const height = last.base + last.rows * last.high, end = last.from + last.rows * last.deep;

    if (open) {
      const back = height + 1.1;
      add([[end, height], [end + 0.9, height], [end + 0.9, back], [end + 1.05, back]], () => wall);
      // From outside: the back wall with its pillars and a band in the club's colour, and both ends.
      const brick = new THREE.Color({ classic: "#b59b7a", modern: "#8d8f92", bowl: "#a89c86", fortress: "#8b9aa3" }[design]);
      group.add(new THREE.Mesh(keep(bake(shape([[end + 1.05, back], [end + 1.05, 0]], () => wall), light, brick, true)), m.matt));
      if (back > 3) group.add(new THREE.Mesh(keep(bake(shape([[end + 1.09, back - 0.35], [end + 1.09, back - 1.05]], () => wall), light, new THREE.Color(colour), true)), m.matt));
      for (const p of straightPath(FRONT, stand.side as "far", stand.half - 0.25, 5.2)) m.outside.box(p.nx ? 0.35 : 0.5, back, p.nx ? 0.5 : 0.35, p.x + p.nx * (end + 1.2), 0, p.z + p.nz * (end + 1.2), brick.clone().multiplyScalar(0.82));
      const side = new THREE.Shape([[-0.35, 0], [-0.35, rail], [-0.1, rail], ...steps(LOWER), [end + 1.05, height], [end + 1.05, 0]].map(([e, y]) => new THREE.Vector2(e, y)));
      for (const p of [path[0], path[path.length - 1]]) {
        // "Back" is the shape's x, "up" its y.
        const at = new THREE.Matrix4().makeBasis(new THREE.Vector3(p.nx, 0, p.nz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-p.nz, 0, p.nx)).setPosition(p.x, 0, p.z);
        m.solid.add(new THREE.ShapeGeometry(side), at, "#4a4f57");
      }
      if (!ROOF) return;
      // A light roof on slim columns, with an edge in the club's colour.
      const { inner, outer, y } = ROOF, rim = new THREE.Color(colour).multiplyScalar(0.75);
      add([[inner, y + 0.95], [inner, y], [outer, y + 1.4], [outer, y + 2.1]], (j) => [rim, dark, rim][j]);
      group.add(new THREE.Mesh(keep(bake(shape([[inner, y + 0.95], [outer, y + 2.1]], () => top), light, top, true)), m.matt));
      const cover = new THREE.Shape([[outer, y + 2.1], [inner, y + 0.95], [inner, y], [outer, y + 1.4]].map(([e, h]) => new THREE.Vector2(e, h)));
      for (const p of [path[0], path[path.length - 1]]) m.solid.add(new THREE.ShapeGeometry(cover), new THREE.Matrix4().makeBasis(new THREE.Vector3(p.nx, 0, p.nz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-p.nz, 0, p.nx)).setPosition(p.x, 0, p.z), rim);
      const every = straightPath(FRONT, stand.side as "far", stand.half - 0.4, 8);
      for (const p of every) {
        const e = end + 0.4, h = y + 1.2;
        m.solid.box(0.3, h, 0.3, p.x + p.nx * e, 0, p.z + p.nz * e, "#9aa1ab");
        // The beam that carries the roof.
        const long = e - inner - 0.3, mid = (e + inner) / 2;
        m.solid.add(new THREE.BoxGeometry(0.18, 0.28, long), place(p.x + p.nx * mid, y + 0.42, p.z + p.nz * mid, 0.09, Math.atan2(-p.nx, -p.nz)), "#9aa1ab");
      }
    } else if (ROOF) {
      add([[end, height], [end + 1.5, height], [end + 1.5, ROOF.y + 1.5]], () => wall);
      add([[ROOF.outer, ROOF.y + 2.6], [ROOF.inner, ROOF.y + 1.4], [ROOF.inner, ROOF.y], [ROOF.outer, ROOF.y + 1.2]], () => dark);
      // From outside: the top of the roof, and storeys of lit arches.
      group.add(new THREE.Mesh(keep(bake(shape([[ROOF.inner - 0.05, ROOF.y + 1.5], [ROOF.outer + 0.1, ROOF.y + 2.7]], () => top), light, top, true)), m.matt));
      const run = ROOF.outer - ROOF.inner, up = Math.atan2(1.2, run);
      path.forEach((p, i) => {
        if (i % 2) return;
        const e = (ROOF.outer + ROOF.inner) / 2;
        m.outside.add(new THREE.BoxGeometry(0.4, 0.55, run - 0.6), place(p.x + p.nx * e, ROOF.y + 2.25, p.z + p.nz * e, up, Math.atan2(-p.nx, -p.nz)), top.clone().multiplyScalar(1.5));
      });
      const arches = bake(shape([[ROOF.outer - 0.6, ROOF.y + 1.4], [ROOF.outer - 0.6, 0]], () => wall), light, new THREE.Color("#ffffff"), true), u = arches.getAttribute("uv");
      for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) / 8, 1 - u.getY(i));
      group.add(new THREE.Mesh(keep(arches), keep(new THREE.MeshBasicMaterial({ map: keep(archesTexture()), vertexColors: true, side: THREE.DoubleSide }))));
    } else {
      add([[end, height], [end + 0.9, height], [end + 0.9, height + 1.1], [end + 1.05, height + 1.1]], () => wall);
      group.add(new THREE.Mesh(keep(bake(shape([[end + 1.05, height + 1.1], [end + 1.05, 0]], () => wall), light, new THREE.Color("#6f6b64"), true)), m.matt));
    }

    if (ROOF && plan.roofLamps) {
      // A bright line of lamps along the edge of the roof.
      m.lampFaces.push(shape([[ROOF.inner + 0.1, ROOF.y - 0.05], [ROOF.inner + 1.5, ROOF.y - 0.02]], () => dark));
      for (const p of path.filter((_, i) => i % (open ? 1 : 3) === 0)) m.stars.push({ x: p.x + p.nx * (ROOF.inner + 0.4), y: ROOF.y - 0.3, z: p.z + p.nz * (ROOF.inner + 0.4), size: pitch.cage ? 5 : open ? 9 : 15, colour: m.cold });
    }
  }

  /** A low rail around the pitch wherever there is no stand. */
  private rail({ front, stands }: Plan, solid: Pieces) {
    const path = stations(front, 2.6, 0.16), white = "#d5d9de";
    const free = (p: Station) => !stands.some((s) => (s.side === "far" ? p.nz === -1 && Math.abs(p.x) < s.half : s.side === "near" ? p.nz === 1 && Math.abs(p.x) < s.half : s.side === "left" ? p.nx === -1 && Math.abs(p.z) < s.half : p.nx === 1 && Math.abs(p.z) < s.half));
    path.forEach((p, i) => {
      const q = path[(i + 1) % path.length];
      if (!free(p) || !free(q)) return;
      solid.box(0.07, 1.08, 0.07, p.x, 0, p.z, white);
      const long = Math.hypot(q.x - p.x, q.z - p.z), at = place((p.x + q.x) / 2, 0, (p.z + q.z) / 2, 0, Math.atan2(-(q.z - p.z), q.x - p.x));
      for (const y of [0.55, 1.05]) solid.add(new THREE.BoxGeometry(long, 0.055, 0.055), at.clone().setPosition((p.x + q.x) / 2, y, (p.z + q.z) / 2), white);
    });
  }

  /** Floodlights on masts, or on the smallest ground one street lamp. */
  private masts({ masts }: Plan, solid: Pieces, faces: THREE.BufferGeometry[], stars: { x: number; y: number; z: number; size: number; colour: THREE.Color }[], cold: THREE.Color, warm: THREE.Color) {
    for (const { x, z, high, panels } of masts) {
      const turn = Math.atan2(-x, -z);
      if (!panels) {
        solid.add(new THREE.CylinderGeometry(0.07, 0.12, high, 8), place(x, high / 2, z), "#59616c");
        const arm = place(x, high, z, 0.12, turn);
        solid.add(new THREE.BoxGeometry(0.09, 0.09, 1.7), arm.clone().multiply(place(0, 0, 0.8)), "#59616c");
        faces.push(new THREE.PlaneGeometry(0.42, 0.75).applyMatrix4(arm.clone().multiply(place(0, -0.09, 1.5, Math.PI / 2))));
        const p = new THREE.Vector3(0, -0.15, 1.5).applyMatrix4(arm);
        stars.push({ x: p.x, y: p.y, z: p.z, size: 5, colour: warm });
        continue;
      }
      const wide = 2.8 + panels * 0.7, tall = 0.35 + panels * 1.02;
      solid.add(new THREE.CylinderGeometry(0.12, 0.2 + high * 0.008, high, 8), place(x, high / 2, z), "#5b6470");
      // The panel looks down at the middle of the pitch.
      const at = place(x, high, z, 0.42, turn);
      solid.add(new THREE.BoxGeometry(wide + 0.2, tall, 0.22), at.clone().multiply(place(0, 0, -0.14)), "#232932");
      for (let i = 0; i < panels; i++) {
        const g = new THREE.PlaneGeometry(wide, 0.86), uv = g.getAttribute("uv");
        for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 8.8); // four lamps in a row
        faces.push(g.applyMatrix4(at.clone().multiply(place(0, (i - (panels - 1) / 2) * 1.02, 0))));
      }
      stars.push({ x, y: high, z, size: 9 + panels * 2, colour: cold });
    }
  }

  /** The ground's name over the far stand. */
  private sign(plan: Plan, keep: <T extends { dispose(): void }>(x: T) => T, solid: Pieces, colour: string) {
    const { front, stands: [far], pitch, ground } = plan, t = far.tiers[far.tiers.length - 1], round = far.side === "round", big = round && far.roof;
    const wide = big ? 34 : Math.min(pitch.cage ? 12 : 20, far.half ? far.half * 1.1 : 14), high = wide / 8;
    const e = far.roof ? far.roof.inner + 0.3 : t.from + t.rows * t.deep + 1, y = far.roof ? far.roof.y + (round ? 1.6 : 1.2) : t.base + t.rows * t.high + 1.3;
    const board = new THREE.PlaneGeometry(wide, high), m = keep(new THREE.MeshBasicMaterial({ map: keep(nameTexture(ground.name, ground.area, `#${new THREE.Color(colour).lerp(new THREE.Color("#ffffff"), 0.35).getHexString()}`)), color: new THREE.Color(1.25, 1.25, 1.25) }));
    const sign = new THREE.Mesh(keep(board), m);
    sign.position.set(0, y + high / 2, -(front.z + e));
    this.group.add(sign);
    solid.box(wide + 0.1, high + 0.1, 0.12, 0, y - 0.05, -(front.z + e + 0.1), "#1a1e25");
    for (const s of [-0.4, 0.4]) solid.box(0.14, far.roof ? 1.4 : y, 0.14, s * wide, far.roof ? y - 1.2 : 0, -(front.z + e + 0.2), "#3a414b");
  }

  /** Boards round the pitch (on a small one they are its walls): glowing ones where there is proper light, painted ones elsewhere. */
  private boards({ pitch, ground, front, stands: [first] }: Plan, o: StadiumOptions, keep: <T extends { dispose(): void }>(x: T) => T, solid: Pieces) {
    const { halfLength: L, halfWidth: W, cage, goalHalf: G } = pitch, faces: THREE.BufferGeometry[] = [];
    const map = keep(boardsTexture(o.homeTeam, o.awayTeam, o.homeColor, o.awayColor)), bright = ground.levels.lighting >= 3;
    const boardH = cage ? BALL_PHYSICS.wallHeight - 0.08 : 0.95, bx = cage ? L + 0.02 : L + 5.2, bz = cage ? W + 0.02 : W + 4.6;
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
    if (bright) this.group.add(new THREE.Mesh(keep(join(faces)), keep(ledMaterial(map, 0.95, { uShift: this.shift, uSoft: this.soft }))));
    else this.group.add(new THREE.Mesh(keep(bake(join(faces), this.light, new THREE.Color("#e8e6e0"))), keep(new THREE.MeshBasicMaterial({ map, vertexColors: true }))));
    // A ribbon along the front of an upper tier.
    const [LOWER, UPPER] = first.tiers;
    if (!UPPER) return;
    const lowEnd = LOWER.from + LOWER.rows * LOWER.deep, rib = sweep(pathOf(front, first, 8, 0.16), front.r, [[lowEnd - 1.42, UPPER.base - 1.75], [lowEnd - 1.42, UPPER.base + 0.15]], () => new THREE.Color("#ffffff"), first.side !== "round");
    const ru = rib.getAttribute("uv");
    for (let i = 0; i < ru.count; i++) ru.setX(i, ru.getX(i) / 120);
    const ribbon = keep(ledMaterial(map, 0.7, { uShift: this.shift, uSoft: this.soft }));
    ribbon.side = THREE.DoubleSide;
    this.group.add(new THREE.Mesh(keep(rib), ribbon));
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

/** High nets behind both goals, as one cloth; their posts go to `solid`. */
function ballStops({ front, stands, pitch }: Plan, solid: Pieces) {
  const high = 5.5, half = 17, cell = 0.14;
  return join([-1, 1].map((s) => {
    const x = s * (front.x + Math.max(0, ...stands.filter((t) => t.side === "left").map(depthOf)) + 0.6), g = new THREE.PlaneGeometry(2 * half, high), uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 2 * half) / cell, (uv.getY(i) * high) / cell);
    for (let i = 0; i <= 6; i++) solid.box(0.09, high, 0.09, x, 0, -half + (i * half) / 3, "#4a525d");
    solid.box(0.08, 0.08, 2 * half, x, high, 0, "#4a525d");
    return g.applyMatrix4(place(x, high / 2, 0, 0, (-Math.sign(pitch.halfLength * s) * Math.PI) / 2));
  }));
}

/** From a container to change in, to a sports centre. */
function clubhouse({ club: { x, z, w, d, level }, ground: { design } }: Plan, solid: Pieces, glow: Glow, glass: Pieces, colour: string) {
  const front = z + d / 2, light = new THREE.Color(1.5, 1.12, 0.62), roof = ROOFS[design], white = { classic: "#e9d9bd", modern: "#c3c8cf", bowl: "#e6e2d3", fortress: "#dfe6ea" }[design];
  const lit = (wx: number, wy: number, ww: number, wh: number) => {
    solid.box(ww + 0.18, wh + 0.18, 0.06, wx, wy - 0.09, front + 0.02, "#40464f");
    glow.add(new THREE.PlaneGeometry(ww, wh), place(wx, wy + wh / 2, front + 0.06), light);
  };
  if (level === 2) {
    // A container on blocks, with a bench in front of it.
    const long = Math.min(w, 6.4);
    solid.box(long, 2.6, 2.5, x, 0.25, front - 1.25, colour);
    for (let i = 0; i < long / 0.32 - 1; i++) solid.box(0.1, 2.3, 0.05, x - long / 2 + 0.3 + i * 0.32, 0.4, front, new THREE.Color(colour).multiplyScalar(0.72));
    solid.box(0.95, 2.05, 0.08, x - long * 0.28, 0.3, front + 0.02, "#dfe3e8");
    lit(x + long * 0.2, 1.35, 1.2, 0.8);
    solid.box(long, 0.1, 2.7, x, 2.85, front - 1.2, "#3a414b");
    solid.box(2.4, 0.08, 0.4, x + long * 0.2, 0.45, front + 0.9, "#8a5a2e");
    return;
  }
  const floors = level === 3 ? 1 : level === 4 ? 2 : 3, storey = 3.3, high = floors * storey;
  solid.box(w, high, d, x, 0, z, white);
  solid.box(w + 0.02, 0.45, d + 0.02, x, 0, z, "#6d6a64");
  if (level === 3) {
    // One floor under a pitched roof, with a porch.
    const gable = new THREE.Shape([new THREE.Vector2(-d / 2 - 0.7, 0), new THREE.Vector2(0, 2.3), new THREE.Vector2(d / 2 + 0.7, 0)]);
    solid.add(new THREE.ExtrudeGeometry(gable, { depth: w + 1, bevelEnabled: false }), place(x - w / 2 - 0.5, high, z, 0, Math.PI / 2), roof);
    solid.box(w * 0.5, 0.14, 1.9, x, 2.75, front + 0.95, roof);
    for (const s of [-1, 1]) solid.box(0.14, 2.75, 0.14, x + s * w * 0.23, 0, front + 1.75, "#d9dde2");
  } else {
    solid.box(w + 0.5, 0.35, d + 0.5, x, high, z, roof);
    for (let f = 1; f < floors; f++) solid.box(w + 0.14, 0.24, d + 0.14, x, f * storey - 0.12, z, colour);
  }
  const n = Math.max(3, Math.floor(w / 2.6));
  for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
    const wx = x - w / 2 + ((i + 0.5) * w) / n;
    if (level === 5) lit(wx, f * storey + 0.55, w / n - 0.3, 2.3); // a front of glass
    else if (f === 0 && i === Math.floor(n / 2)) solid.box(1.15, 2.2, 0.08, wx, 0, front + 0.02, colour);
    else lit(wx, f * storey + 1, 1.2, 1.25);
  }
  if (level < 4) return;
  // The café in front: tables under parasols, or a wide canopy over the way in.
  if (level === 5) {
    solid.box(w * 0.4, 0.2, 3.4, x, 3, front + 1.7, colour);
    for (const s of [-1, 1]) solid.box(0.2, 3, 0.2, x + s * w * 0.18, 0, front + 3.1, "#c9ced5");
    glass.add(new THREE.BoxGeometry(w * 0.36, 2.8, 0.05), place(x, 1.5, front + 1.6), "#c4d6e4");
  }
  for (let i = 0; i < 4; i++) {
    const px = x - w / 2 + ((i + 0.5) * w) / 4 + (level === 5 ? (i < 2 ? -1.2 : 1.2) : 0), pz = front + 2;
    solid.add(new THREE.ConeGeometry(1.35, 0.55, 8), place(px, 2.45, pz), i % 2 ? "#f1ead8" : colour);
    solid.box(0.06, 2.3, 0.06, px, 0, pz, "#d9dde2");
    solid.add(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 10), place(px, 0.74, pz), "#e6e2d8");
    for (const s of [-1, 1]) solid.box(0.42, 0.45, 0.42, px + s * 0.8, 0, pz, "#7d5a3a");
  }
}
