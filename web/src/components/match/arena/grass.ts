/**
 * The playing surface: mown bands, grain, wear and markings drawn by a shader (sharp at any
 * distance), and single blades of grass wherever a camera comes down to the pitch. Everything is
 * made by code — nothing to download. Browser-only (three.js, no React).
 *
 * The ground fills most of the picture, so it has a light formula of its own: it is flat and matt,
 * and what the other materials work out for every pixel (reflections, several shiny lights) would
 * look the same here and cost a laptop half of its time.
 */
import * as THREE from "three";

import type { StadiumDesign } from "@/lib/game/stadium";
import type { Plan } from "@/lib/match3d/ground";
import type { Pitch } from "@/lib/match3d/pitch";
import type { Stage } from "@/lib/match3d/stage";

import { DRAWN } from "./build";
import type { Daylight } from "./mood";
import { SHADE, type Shade } from "./shade";

/** A number as the shader language wants it. */
const num = (v: number) => v.toFixed(3);

/** Smooth random noise that repeats without seams (r, g, b, a = four sizes: 8, 24, 64 and 128 spots across). */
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
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** A patch of real-looking turf seen from above: thousands of single blades. */
function bladesTexture(size = 512) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgb(92,92,92)";
  g.fillRect(0, 0, size, size);
  const N = 26000;
  for (let i = 0; i < N; i++) {
    const x = Math.random() * size, y = Math.random() * size, a = Math.random() * Math.PI * 2, l = 5 + Math.random() * 9;
    const v = Math.round(38 + (i / N) * 130 + (Math.random() - 0.5) * 90);
    g.strokeStyle = `rgba(${v},${v},${v},0.75)`;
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
  t.anisotropy = 8;
  return t;
}

/**
 * What the ball rolls on. `dark` and `light`: its two colours, `bands`: how clearly it is mown in
 * stripes, `patches`: how uneven it is, `worn`: how much is left bare where most of the running is
 * done, and the colour below. `hard`: no blades at all. `boxes`: a street court has painted areas.
 */
type Surface = { dark: string; light: string; bands: number; patches: number; worn: number; bare: string; hard?: boolean; paint: number; boxes?: string };
const SURFACES: Surface[] = [
  { dark: "vec3(.16, .105, .062)", light: "vec3(.235, .165, .1)", bands: 0, patches: 1.3, worn: 0.5, bare: "vec3(.27, .2, .13)", hard: true, paint: 0.66 }, // dry earth
  { dark: "vec3(.05, .125, .04)", light: "vec3(.075, .165, .05)", bands: 0.12, patches: 0.5, worn: 0.35, bare: "vec3(.11, .14, .06)", paint: 0.9 }, // artificial, sanded
  { dark: "vec3(.045, .13, .036)", light: "vec3(.082, .187, .05)", bands: 0.8, patches: 0.35, worn: 0.12, bare: "vec3(.1, .15, .055)", paint: 0.94 }, // artificial
  { dark: "vec3(.066, .126, .037)", light: "vec3(.107, .18, .055)", bands: 0.8, patches: 1.15, worn: 0.62, bare: "vec3(.145, .145, .06)", paint: 0.9 }, // grass that is played on every day
  { dark: "vec3(.061, .127, .036)", light: "vec3(.107, .187, .055)", bands: 1, patches: 1, worn: 0.42, bare: "vec3(.135, .152, .055)", paint: 0.92 }, // a carpet
];
/** The street court of each neighbourhood: tarmac with painted areas. */
const COURT: Surface = { dark: "vec3(.052, .06, .07)", light: "vec3(.078, .088, .1)", bands: 0, patches: 0.8, worn: 0.3, bare: "vec3(.1, .105, .11)", hard: true, paint: 0.85 };
const COURTS: Record<StadiumDesign, string> = { classic: "vec3(.24, .085, .045)", modern: "vec3(.045, .1, .26)", bowl: "vec3(.05, .15, .07)", fortress: "vec3(.03, .145, .175)" };
const surfaceOf = (pitch: Pitch, level: number, design: StadiumDesign): Surface => (level === 1 && pitch.cage ? { ...COURT, boxes: COURTS[design] } : SURFACES[level - 1]);

/**
 * Colour of the turf at a place on the pitch, shared by the ground and by the blades that stand on
 * it. `far`: metres that one pixel covers there. `eye`: the way to the camera (length 1).
 */
const turfOf = ({ halfLength: L, halfWidth: W, penaltySpot, box, circle, goalHalf, cage }: Pitch, s: Surface) => `
  uniform sampler2D uNoise, uBlades;
  float rectLine(vec2 p, vec2 b) { vec2 d = abs(p) - b; return abs(length(max(d, 0.)) + min(max(d.x, d.y), 0.)); }
  /** Distance to the nearest marking, in metres. */
  float markings(vec2 p) {
    vec2 a = abs(p);
    float d = rectLine(p, vec2(${num(L)}, ${num(W)}));
    if (a.y < ${num(W)}) d = min(d, a.x);
    d = min(d, abs(length(p) - ${num(circle)}));
    d = min(d, length(p) - .06);
    vec2 q = vec2(${num(L)} - a.x, p.y); // from the goal line inwards
    d = min(d, rectLine(q - vec2(${num(box.deep / 2)}, 0.), vec2(${num(box.deep / 2)}, ${num(box.half)})));
    d = min(d, length(q - vec2(${num(L - penaltySpot)}, 0.)) - .06);${cage ? "" : `
    d = min(d, rectLine(q - vec2(2.75, 0.), vec2(2.75, 9.16)));
    if (q.x > ${num(box.deep)}) d = min(d, abs(length(q - vec2(${num(L - penaltySpot)}, 0.)) - ${num(circle)}));
    vec2 k = vec2(${num(L)} - a.x, ${num(W)} - a.y);
    if (k.x > 0. && k.y > 0.) d = min(d, abs(length(k) - 1.));`}
    return d;
  }
  /** Bands w metres wide: −1 and 1 by turns, softened where a pixel covers a good part of one. */
  float bands(float x, float w, float far) {
    float soft = clamp(far / w, .006, .5), e = abs(fract(x / (2. * w)) * 2. - 1.);
    return clamp((.5 - e) / soft, -1., 1.);
  }
  vec3 turf(vec2 P, float far, vec3 eye) {
    // Two looks at the noise give eight sizes of it, from patches of 6 m to tufts of 4 cm.
    vec4 big = texture2D(uNoise, P / 46.), fine = texture2D(uNoise, vec2(P.x * .8 - P.y * .6, P.x * .6 + P.y * .8) / 5.3);
    // Mown up and down in one direction, then faintly across: a band is light when its blades lean away from the camera.
    vec2 from = eye.xz / max(length(eye.xz), .001);
    float edge = (big.b - .5) * .06; // no mower drives like a ruler
    float lie = bands(P.x - ${num(bandOf(L) / 2)} + edge, ${num(bandOf(L))}, far) * (.3 + .7 * abs(from.y)) + bands(P.y - ${num(W / 6)} + edge, ${num(W / 3)}, far) * (.12 + .4 * abs(from.x));
    float patchy = (big.r - .5) * .5 + (big.g - .5) * .36 + (big.b - .5) * .18 + (fine.r - .5) * .12;
    vec3 grass = mix(${s.dark}, ${s.light}, clamp(.5 + lie * ${num(0.34 * s.bands)} + patchy * ${num(0.5 * s.patches)}, 0., 1.));${s.boxes ? `
    // Painted areas in front of the goals and in the middle, rubbed off here and there.
    vec2 area = vec2(${num(L)} - abs(P.x), abs(P.y));
    float inside = max(step(area.x, ${num(box.deep)}) * step(0., area.x) * step(area.y, ${num(box.half)}), step(length(P), ${num(circle)}));
    grass = mix(grass, ${s.boxes} * (.85 + .3 * patchy), inside * smoothstep(.2, .42, big.g * .6 + fine.g * .4 + .12));` : ""}
    // Never one flat colour: tufts, whatever size the camera can still see.
    float grain = (big.a - .5) * .1 + (fine.g - .5) * .16 + (fine.b - .5) * .26 + (fine.a - .5) * .28;
    grass *= 1. + grain;
    // Thinner, drier turf where most of the running is done: goalmouths, penalty spots, the centre.
    float a = abs(P.x);
    vec2 mouth = vec2((${num(L - (cage ? 1.6 : 2.7))} - a) / ${cage ? "1.8" : "2.9"}, P.y / ${num(goalHalf * 1.2)});
    float worn = exp(-dot(mouth, mouth)) + .5 * exp(-dot(vec2(a - ${num(penaltySpot)}, P.y), vec2(a - ${num(penaltySpot)}, P.y)) / 1.6) + .55 * exp(-dot(P, P) / 5.);
    grass = mix(grass, ${s.bare} * (1. + grain), smoothstep(.5, 1.25, worn + (big.g + fine.r + fine.g) * .5 - .4) * ${num(s.worn)});
    return grass;
  }
  /** How much of a place is white paint (0–1). */
  float painted(vec2 P, float far) {
    float d = markings(P), soft = max(far * .7, .004);
    float p = 1. - smoothstep(.06 - soft, .06 + soft, d);
    return p * mix(1., clamp(.12 + .055 / max(far, .055), 0., 1.), step(.055, far)); // far away a line covers only part of a pixel
  }
  const vec3 PAINT = vec3(.8, .83, .78);
  uniform vec4 uRing[2]; // middle, radius, how bright (0 = none)
  uniform vec3 uRingColour[2];
  /** Rings of light on the grass (see \`mark\`): their colour, and how much of it is here. */
  vec4 rings(vec2 P, float far) {
    vec4 c = vec4(0.);
    for (int i = 0; i < 2; i++) {
      float inwards = uRing[i].z - length(P - uRing[i].xy);
      float line = 1. - smoothstep(.05, .05 + max(far * 1.5, .02), abs(inwards)), glow = step(0., inwards) * .3 * smoothstep(.42, 0., inwards);
      float a = max(line, glow) * uRing[i].w;
      if (a > c.a) c = vec4(uRingColour[i], a);
    }
    return c;
  }`;

/** How wide a mown band is: about 6 m, and a whole number of them fits. */
const bandOf = (L: number) => (2 * L) / (2 * Math.round(L / 5.8333));
/** Where the grass ends (half-length, half-width): a little outside the lines, or at the boards of a small pitch. */
const edgeOf = ({ halfLength: L, halfWidth: W, cage }: Pitch): [number, number] => (cage ? [L + 0.1, W + 0.1] : [L + 4.1, W + 4]);

/** A flat piece with round corners, as the front row has: beyond them is the street. */
function rounded(x: number, z: number, r: number) {
  const s = new THREE.Shape();
  for (const [sx, sz, a] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) s.absarc(sx * (x - r), sz * (z - r), r, (a * Math.PI) / 2, ((a + 1) * Math.PI) / 2, false);
  return new THREE.ShapeGeometry(s, 10);
}

/** Light on the ground: the floodlights, each with its own shadows, and what comes from the sky and the stands. */
const LIGHT = `
  uniform vec3 uLampTo[3], uLampLight[3], uAround;
  vec3 groundLight(vec3 n, vec4 dark) {
    vec3 sum = uAround * (1. - dark.a) * (1. - dark.r * .25);
    for (int i = 0; i < 3; i++) sum += uLampLight[i] * max(dot(n, uLampTo[i]), 0.) * (1. - dark[i]);
    return sum;
  }`;

export type TurfOptions = {
  plan: Plan;
  light: Daylight;
  /** The shadows on it (null: none). */
  shade: Shade | null;
  /** Blades of grass for low cameras (0 = none). */
  blades: number;
};

/** Under the player the user steers, and under the team-mate his pass would go to. */
const OFFSIDE = new THREE.Color("#ff3b30");
const RINGS = [{ colour: new THREE.Color("#ffce3d").multiplyScalar(1.25), radius: 0.57, power: 0.95 }, { colour: new THREE.Color("#ffffff"), radius: 0.44, power: 0.7 }];

export class Turf {
  readonly group = new THREE.Group();
  private readonly trash: { dispose(): void }[] = [];
  private readonly lawns: Lawn[] = [];
  private readonly rings = RINGS.map(() => new THREE.Vector4());
  private readonly ringColours = RINGS.map((r) => r.colour.clone());
  private t = 0;

  constructor(o: TurfOptions) {
    const { pitch, surface: level, ground, front, stands } = o.plan, s = surfaceOf(pitch, level, ground.design), lamps = o.light.lamps.map((l) => l.to), { ground: lit } = o.light;
    const noise = noiseTexture(), blades = bladesTexture();
    const shared = { uNoise: { value: noise }, uBlades: { value: blades }, uLampTo: { value: lamps }, uLampLight: { value: lit.lamps }, uAround: { value: lit.around }, uRing: { value: this.rings }, uRingColour: { value: this.ringColours }, ...o.shade?.uniforms };
    const defines: Record<string, string> = o.shade ? { SHADED: "" } : {}, turf = turfOf(pitch, s), [ex, ez] = edgeOf(pitch);
    // Up to the front row; between open stands the ground of the neighbourhood begins there.
    const round = stands[0].side === "round", geometry = round ? new THREE.PlaneGeometry(2 * (front.x + 13), 2 * (front.z + 13)) : rounded(front.x + 0.4, front.z + 0.4, front.r + 0.4);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shared },
      defines,
      fog: true,
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        varying vec2 vPitch;
        void main() {
          #include <begin_vertex>
          #include <project_vertex>
          #include <fog_vertex>
          vPitch = position.xz;
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        varying vec2 vPitch;
        ${turf}
        ${LIGHT}
        ${SHADE}
        void main() {
          vec2 P = vPitch;
          float far = length(fwidth(P)) * .75;
          vec3 eye = normalize(cameraPosition - vec3(P.x, 0., P.y));
          vec3 col = turf(P, far, eye), n = vec3(0., 1., 0.);
          // From close by: the blades themselves, and light catching on them.
          float near = clamp(1. - far * 26., 0., 1.);
          ${s.hard ? `// Grit instead of blades.
          float blade = texture2D(uNoise, P / 1.3).a * .55 + texture2D(uNoise, P.yx / .47).a * .45, other = texture2D(uNoise, P / .61 + .37).a;
          n = normalize(vec3((blade - .5) * near * .5, 1., (other - .5) * near * .5));
          col *= mix(1., .72 + .56 * blade, near);` : `float blade = texture2D(uBlades, P / 1.1).r, other = texture2D(uBlades, P.yx / .83 + .37).r;
          n = normalize(vec3((blade - .42) * near * 1.1, 1., (other - .42) * near * 1.1));
          col *= mix(1., .42 + 1.25 * smoothstep(.12, .78, blade), near);`}
          float paint = painted(P, far) * (.8 + .2 * smoothstep(.12, .4, blade));
          col = mix(col, PAINT, paint * ${num(s.paint)});
          // Outside the lines: a dark strip of artificial turf up to the boards (tarmac around a small pitch, more earth around a dry one).
          float inPlay = (1. - smoothstep(${num(ex)} - far, ${num(ex)} + far, abs(P.x))) * (1. - smoothstep(${num(ez)} - far, ${num(ez)} + far, abs(P.y)));
          if (inPlay < 1.) col = mix(${pitch.cage ? "vec3(.034, .036, .041)" : s.hard ? "vec3(.15, .108, .07)" : "vec3(.021, .05, .026)"} * (.86 + .28 * texture2D(uNoise, P / 2.3).b), col, inPlay);
          vec4 dark = vec4(0.);
          #ifdef SHADED
            // The main lamp's shadows are the sharpest; the darkness around the feet is soft.
            vec2 q = shadePlace(P);
            dark = vec4(texture2D(uShade, q, .3).r, texture2D(uShade, q, 1.2).gb, texture2D(uShade, q, 1.8).a) * shadeInside(q);
          #endif
          gl_FragColor = vec4(col * groundLight(n, dark), 1.);
          // A faint sheen towards the main lamp, as on short, healthy grass.
          gl_FragColor.rgb += uLampLight[0] * pow(max(dot(n, normalize(uLampTo[0] + eye)), 0.), 14.) * ${s.hard ? ".008" : ".0236"} * (1. - dark.r) * inPlay;
          vec4 ring = rings(P, far);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, ring.rgb * mix(1., .55 + 1.1 * blade, near), ring.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const field = new THREE.Mesh(geometry, material);
    field.renderOrder = DRAWN.pitch;
    this.group.add(field);
    this.trash.push(noise, blades, geometry, material);
    // Blades stand up only on real grass.
    if (o.blades > 0 && level > 3) {
      // Thick close to the camera, thinner further out (where every blade hides more of the ground).
      for (const [part, size, near] of [[0.55, 7, 0], [0.45, 22, 3.1]] as const) {
        const lawn = new Lawn(Math.round(o.blades * part), size, near, shared, defines, turf, pitch);
        this.lawns.push(lawn);
        this.group.add(lawn.mesh);
        this.trash.push(lawn);
      }
    }
  }

  /** `px`: metres that one pixel covers one metre away from the camera. */
  update(dt: number, camera: THREE.PerspectiveCamera, px: number) {
    for (const l of this.lawns) l.update(dt, camera, px);
  }

  /** In a match played by hand: shows who the user steers, and where his pass would go (red: he is offside). */
  mark(stage: Stage, dt: number) {
    const p = stage.pointer;
    this.t += dt;
    this.ringColours[0].copy(p?.stranded ? OFFSIDE : RINGS[0].colour);
    this.ringColours[1].copy(p?.offside ? OFFSIDE : RINGS[1].colour);
    [p ? stage.agents[p.player] : null, p && p.mate >= 0 ? stage.agents[p.mate] : null].forEach((who, i) => {
      const { radius, power } = RINGS[i];
      if (who) this.rings[i].set(who.pos.x, who.pos.z, radius * (i ? 1 : 1 + (p?.calling ? 0.3 : 0.05) * Math.sin(this.t * (p?.calling ? 16 : 6))), power);
      else this.rings[i].w = 0;
    });
  }

  /** Fewer blades, once the device turns out to be too slow for all of them (`part` 0–1). */
  thin(part: number) {
    for (const l of this.lawns) l.thin(part);
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
    this.group.clear();
  }
}

/** How tall the blades stand (metres), and the height at which a camera no longer sees single ones. */
const TALL = 0.027, HIGH = 6;
/** Blades in a tuft. */
const TUFT = 4;

/** A square of tufts that goes along with the camera; every blade keeps its place on the pitch. */
class Lawn {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly at = { value: new THREE.Vector2() };
  private readonly px = { value: 0.001 };
  private readonly time = { value: 0 };
  private readonly grown = { value: 1 };
  private readonly ahead = new THREE.Vector3();

  constructor(private readonly count: number, private readonly size: number, near: number, shared: Record<string, THREE.IUniform>, defines: Record<string, string>, turf: string, pitch: Pitch) {
    const [ex, ez] = edgeOf(pitch), band = bandOf(pitch.halfLength);
    const g = new THREE.InstancedBufferGeometry();
    // x: side of the blade, y: 0 at the root and 1 at the tip, z: which blade of the tuft.
    g.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: TUFT }, (_, k) => [-1, 0, k, 1, 0, k, 0, 1, k]).flat(), 3));
    const blade = new Float32Array(count * 4), n = Math.ceil(Math.sqrt(count));
    // One tuft in every little square, in no order: the first half of them is a lawn as well, only thinner.
    const order = Uint32Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1)), x = order[i];
      order[i] = order[j];
      order[j] = x;
    }
    for (let i = 0; i < count; i++) blade.set([((order[i] % n) + Math.random()) / n, (Math.floor(order[i] / n) + Math.random()) / n, Math.random(), Math.random()], i * 4);
    g.setAttribute("aBlade", new THREE.InstancedBufferAttribute(blade, 4));
    g.instanceCount = count;
    const m = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shared, uAt: this.at, uPx: this.px, uTime: this.time, uGrown: this.grown },
      defines,
      fog: true,
      side: THREE.DoubleSide,
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        attribute vec4 aBlade; // where in the square, and two throws of the dice
        uniform vec2 uAt;
        uniform float uPx, uTime, uGrown;
        varying vec3 vCol;
        ${turf}
        ${LIGHT}
        ${SHADE}
        void main() {
          const float SIZE = ${size.toFixed(1)};
          vec4 dice = fract(aBlade.zwzw * vec4(7.13, 11.7, 17.9, 23.3) * (position.z + 1.) + aBlade.wzzw * vec4(3.1, 5.3, 9.7, 13.1));
          vec2 P = uAt + mod(aBlade.xy * SIZE - uAt, SIZE) - SIZE * .5, off = abs(P - uAt) / SIZE;
          P += (dice.xy - .5) * ${((1.7 * size) / n).toFixed(4)};
          vec3 eye = cameraPosition - vec3(P.x, 0., P.y);
          float dist = length(eye), px = dist * uPx;
          float here = smoothstep(.5, .36, max(off.x, off.y)) * smoothstep(${(near - 0.6).toFixed(1)}, ${near.toFixed(1)}, max(off.x, off.y) * SIZE + .001) * uGrown * step(abs(P.x), ${num(ex)}) * step(abs(P.y), ${num(ez)});
          // Further away single blades cannot be seen: there they would only hide the lines.
          float tall = ${TALL} * (.6 + .65 * dice.z) * here * smoothstep(.0085, .0035, px);
          eye /= dist;
          float paint = painted(P, .012);
          tall *= 1. - paint * .45; // cut short where the line is painted
          vec3 col = mix(turf(P, px * 3., eye), PAINT, paint * (.55 + .4 * dice.x));
          // It stands across the line of sight, more or less, and leans the way it was mown.
          float a = (dice.w - .5) * 2.2;
          vec2 side = vec2(eye.z, -eye.x) / max(length(eye.xz), .001);
          side = vec2(side.x * cos(a) - side.y * sin(a), side.x * sin(a) + side.y * cos(a));
          float wide = max(.0017, px * .55) * (.8 + .5 * dice.x);
          vec2 lean = (dice.yz - .5) * 1.5 + vec2(0., bands(P.x - ${num(band / 2)}, ${num(band)}, .01) * -.4);
          lean += sin(uTime * 1.7 + P.x * .9 + P.y * .6 + dice.w * 2.) * .05;
          vec3 transformed = vec3(P.x + side.x * position.x * wide + lean.x * position.y * tall, position.y * tall, P.y + side.y * position.x * wide + lean.y * position.y * tall);
          // Darker between the stems, light at the tips; the light shines through some of them.
          vCol = col * mix(.7, 1.12 + .5 * dice.w, position.y) * mix(vec3(1.), vec3(1.13, 1.03, .72), dice.x * .6);
          vec4 dark = vec4(0.);
          #ifdef SHADED
            vec2 q = shadePlace(P);
            dark = textureLod(uShade, q, 1.) * shadeInside(q);
          #endif
          vCol *= groundLight(vec3(0., 1., 0.), dark);
          vec4 ring = rings(P, .01);
          vCol = mix(vCol, ring.rgb * (.55 + .6 * position.y), ring.a);
          if (tall < .003) transformed = vec3(P.x, -1., P.y); // not here
          vec4 mvPosition = viewMatrix * vec4(transformed, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        varying vec3 vCol;
        void main() {
          gl_FragColor = vec4(vCol, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  thin(part: number) {
    this.mesh.geometry.instanceCount = Math.round(this.count * part);
  }

  update(dt: number, camera: THREE.PerspectiveCamera, px: number) {
    const h = camera.position.y;
    this.mesh.visible = h < HIGH && this.mesh.geometry.instanceCount > 0;
    if (!this.mesh.visible) return;
    this.time.value += dt;
    this.px.value = px;
    this.grown.value = Math.min(1, (HIGH - h) / 1.5);
    // In front of the camera, where its picture begins on the grass.
    const a = this.ahead.set(0, 0, -1).applyQuaternion(camera.quaternion), flat = Math.hypot(a.x, a.z) || 1;
    const down = THREE.MathUtils.degToRad(camera.fov / 2) + Math.atan2(-a.y, flat);
    const first = Math.min(14, h / Math.tan(Math.max(0.06, down))), way = first + this.size * 0.42;
    this.at.value.set(camera.position.x + (a.x / flat) * way, camera.position.z + (a.z / flat) * way);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
