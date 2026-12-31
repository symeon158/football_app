/**
 * The hour of the day a neighbourhood is shown at: the sky, the colour of the light on the pitch, and
 * how light it still is in the streets. The floodlights always hang in the same places, so shadows
 * fall the same way everywhere. Browser-only (three.js, no React).
 */
import * as THREE from "three";

import type { StadiumDesign } from "@/lib/game/stadium";

/** The ways to the floodlights (length 1). The first throws the sharp shadows: over the main stand. It is also where the sun is. */
export const LAMP_WAYS = [new THREE.Vector3(-0.42, 1, 0.62).normalize(), new THREE.Vector3(38, 46, -52).normalize(), new THREE.Vector3(-60, 38, -20).normalize()];

type Hue = [colour: string, power: number];
type Mood = {
  /** The main light, the one from the other side (edges of players stand out from the grass), and the one from the left. */
  lamps: [Hue, Hue, Hue];
  /** Light from the sky above and from the ground below. */
  above: Hue;
  below: string;
  /** What the surroundings add (1 = a stadium at night), and their colour. */
  air: Hue;
  sky: { top: string; middle: string; low: string; /** Around the sun, or over the lights of the town. */ glow: Hue; sunUp: number; stars: number; clouds: Hue };
  /** What far things fade into. */
  haze: { colour: string; near: number; far: number };
  /** The streets: light from everywhere, from the sun, and from their own lamps; and how many windows are lit. */
  street: { all: Hue; sun: Hue; lamps: Hue; windows: number };
  /** How much the floodlights dazzle. */
  glare: number;
};

export const MOODS: Record<StadiumDesign, Mood> = {
  // Old town: the sun is going down, everything is gold.
  classic: {
    lamps: [["#ffe6c2", 2.75], ["#ffdcc0", 1.25], ["#dfe0ff", 0.55]], above: ["#c3bfe6", 0.8], below: "#3a4022", air: ["#ffeedd", 1.02],
    sky: { top: "#33508f", middle: "#a98bab", low: "#ffb277", glow: ["#ffcf8a", 1.1], sunUp: 0.1, stars: 0, clouds: ["#ffb08e", 0.75] },
    haze: { colour: "#d39a83", near: 110, far: 520 },
    street: { all: ["#a9a3cc", 0.62], sun: ["#ffc185", 1.5], lamps: ["#ffb35c", 0.35], windows: 0.42 }, glare: 0.55,
  },
  // Urban: night, neon and lit windows.
  modern: {
    lamps: [["#fff7ea", 2.7], ["#dfeaff", 1.35], ["#e8f0ff", 0.55]], above: ["#b9cdf5", 0.75], below: "#2d4420", air: ["#ffffff", 1],
    sky: { top: "#050a18", middle: "#0f1a35", low: "#3a2d4c", glow: ["#c8785a", 0.12], sunUp: -0.1, stars: 0.7, clouds: ["#4a3b5c", 0.35] },
    haze: { colour: "#1a1b33", near: 90, far: 420 },
    street: { all: ["#6c7aa3", 0.6], sun: ["#8fa6e0", 0.16], lamps: ["#ffc48a", 0.6], windows: 0.46 }, glare: 1,
  },
  // Park: a bright late afternoon.
  bowl: {
    lamps: [["#fff3da", 3], ["#eaf2ff", 1.15], ["#e8f0ff", 0.6]], above: ["#c6dcff", 0.95], below: "#3d5a26", air: ["#f4f8ff", 1.15],
    sky: { top: "#2a68b4", middle: "#7fb4e2", low: "#e9dfc4", glow: ["#fff0c4", 0.8], sunUp: 0.42, stars: 0, clouds: ["#ffffff", 0.9] },
    haze: { colour: "#b9cbd3", near: 120, far: 560 },
    street: { all: ["#a8c0e0", 0.85], sun: ["#ffe9bd", 1.9], lamps: ["#ffcf8a", 0], windows: 0.08 }, glare: 0.3,
  },
  // Harbour: the blue hour, with the last light on the water.
  fortress: {
    lamps: [["#fff5e6", 2.7], ["#ffd2b4", 1.3], ["#d5e6ff", 0.6]], above: ["#aac4f4", 0.8], below: "#2d4028", air: ["#eef4ff", 1],
    sky: { top: "#0b1c40", middle: "#2f5c93", low: "#f0a076", glow: ["#ffb27a", 0.7], sunUp: 0.02, stars: 0.35, clouds: ["#c9798a", 0.6] },
    haze: { colour: "#46587f", near: 100, far: 520 },
    street: { all: ["#6f8ac0", 0.62], sun: ["#ffb48a", 0.55], lamps: ["#ffb469", 0.6], windows: 0.5 }, glare: 0.85,
  },
};

/** What the surroundings (see `reflect` in light.ts) add on something that faces up, and on something that faces sideways. */
const AROUND = { up: new THREE.Color(0.206, 0.21, 0.221), side: new THREE.Color(0.124, 0.127, 0.134) };
const times = ([colour, power]: Hue) => new THREE.Color(colour).multiplyScalar(power);

/** The light of one mood, as numbers for whatever is lit by hand: the grass, the stands and the neighbourhood. */
export class Daylight {
  readonly mood: Mood;
  readonly lamps: { to: THREE.Vector3; colour: THREE.Color; power: number }[];
  readonly above: THREE.Color;
  readonly below: THREE.Color;
  readonly air: THREE.Color;
  /** For the grass, which is flat: the light of each lamp, and what comes from all around. */
  readonly ground: { lamps: THREE.Color[]; around: THREE.Color };
  /** The way to the sun. */
  readonly sun: THREE.Vector3;
  private readonly c = new THREE.Color();
  private readonly street: { all: THREE.Color; sun: THREE.Color; lamps: THREE.Color };

  constructor(design: StadiumDesign) {
    const m = (this.mood = MOODS[design]);
    this.lamps = m.lamps.map(([colour, power], i) => ({ to: LAMP_WAYS[i], colour: new THREE.Color(colour), power }));
    this.above = new THREE.Color(m.above[0]);
    this.below = new THREE.Color(m.below);
    this.air = times(m.air);
    this.ground = { lamps: this.lamps.map((l) => l.colour.clone().multiplyScalar(l.power / Math.PI)), around: this.above.clone().multiplyScalar(m.above[1] / Math.PI).add(AROUND.up.clone().multiply(this.air)) };
    this.sun = new THREE.Vector3(LAMP_WAYS[0].x, 0, LAMP_WAYS[0].z).normalize().multiplyScalar(Math.sqrt(1 - m.sky.sunUp ** 2)).setY(m.sky.sunUp);
    this.street = { all: times(m.street.all), sun: times(m.street.sun), lamps: times(m.street.lamps) };
  }

  /** Under the floodlights: light on something matt that faces `n`, for what never moves (worked out once instead of for every pixel). */
  on(n: THREE.Vector3, out: THREE.Color) {
    const flat = Math.sqrt(Math.max(0, 1 - n.y * n.y)), up = Math.max(0, n.y), { c } = this;
    out.copy(this.below).lerp(this.above, 0.5 + n.y / 2).multiplyScalar(this.mood.above[1] / Math.PI);
    for (const l of this.lamps) out.add(c.copy(l.colour).multiplyScalar((l.power * Math.max(0, n.dot(l.to))) / Math.PI));
    return out.add(c.copy(AROUND.up).multiply(this.air).multiplyScalar(up * up)).add(c.copy(AROUND.side).multiply(this.air).multiplyScalar(flat * flat));
  }

  /** In the streets, `y` metres above them: the sky, the sun, and the lamps from below. */
  outside(n: THREE.Vector3, y: number, out: THREE.Color) {
    const { c, street: s, sun } = this;
    // (The sun stands low, but it should also reach what faces up.)
    out.copy(s.all).multiplyScalar(0.62 + 0.38 * n.y).add(c.copy(s.sun).multiplyScalar(Math.max(0, n.x * sun.x + n.z * sun.z) * 0.8 + Math.max(0, n.y) * (0.25 + 0.5 * Math.max(0, sun.y))));
    return out.add(c.copy(s.lamps).multiplyScalar(Math.exp(-Math.max(0, y) / 5) * (0.55 + 0.45 * (1 - Math.abs(n.y)))));
  }
}
