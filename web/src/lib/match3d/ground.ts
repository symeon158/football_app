/**
 * A home ground as the 3D view shows it. The four levels of the club's stadium decide what is built
 * around the pitch: how many rows and roofs (seating), masts and lamps (lighting), what the ball
 * rolls on (pitch) and the clubhouse (facilities). The style decides the neighbourhood it stands in
 * (components/match/arena/town.ts). Only for the eye: nothing here changes how a match is played.
 */
import type { StadiumDesign, StadiumLevels } from "../game/stadium";
import type { Pitch } from "./pitch";

export type Ground = { design: StadiumDesign; levels: StadiumLevels; name: string; area: string | null };

/** The ground of a club, from its stadium in the database. */
export const groundOf = ({ design, levels, name, area }: Ground): Ground => ({ design, levels: { ...levels }, name, area });

/** Where matches from before the home grounds are shown: in a finished one. */
export const ANYWHERE: Ground = { design: "modern", levels: { seating: 5, lighting: 5, pitch: 5, facilities: 5 }, name: "", area: null };

/** Rows of seats: how many, how deep and high each is, how far behind the front row they begin, and how high. */
export type Tier = { rows: number; deep: number; high: number; from: number; base: number };
/** The edges of a roof, seen from the front row, and its height. */
export type Roof = { inner: number; outer: number; y: number };
/** `far` is opposite the cameras, `near` below them; `round` goes all the way round. */
export type StandSide = "far" | "near" | "left" | "right" | "round";
export type Stand = {
  side: StandSide;
  /** Half of its length (not for a round one). */
  half: number;
  tiers: [Tier, ...Tier[]];
  roof: Roof | null;
};
/** Floodlights on a mast. `panels`: rows of lamps (0 = a street lamp). */
export type Mast = { x: number; z: number; high: number; panels: number };

/** What is built around a pitch (metres). */
export type Plan = {
  pitch: Pitch;
  ground: Ground;
  /** The front row of the stands: half-length, half-width and corner radius. */
  front: { x: number; z: number; r: number };
  stands: Stand[];
  masts: Mast[];
  /** Lamps along the edge of the roofs. */
  roofLamps: boolean;
  /** What the ball rolls on: 1 hard ground, 2 and 3 artificial, 4 and 5 grass. */
  surface: number;
  /** The clubhouse: its middle, how large it is, and its level (1 = none). */
  club: { x: number; z: number; w: number; d: number; level: number };
  /** Everything that belongs to the ground lies inside: the neighbourhood begins here. */
  edge: { x: number; far: number; near: number };
};

const tier = (rows: number, base = 1.2): Tier => ({ rows, deep: 0.8, high: 0.42, from: 0, base });
const part = (level: number) => Math.max(1, Math.min(5, Math.round(level) || 1));
/** How far behind the front row a stand ends. */
export const depthOf = ({ tiers, roof }: Stand) => {
  const last = tiers[tiers.length - 1];
  return Math.max(last.from + last.rows * last.deep + 1.2, roof?.outer ?? 0);
};

/** A straight stand; the roof lies over its rows from the third one on. */
function straight(side: StandSide, half: number, rows: number, covered = false, base = 1.2): Stand {
  const t = tier(rows, base), end = rows * t.deep;
  return { side, half, tiers: [t], roof: covered ? { inner: 1.6, outer: end + 1.6, y: base + rows * t.high + 3.4 } : null };
}

function standsFor(pitch: Pitch, level: number): Stand[] {
  const { halfLength: L, halfWidth: W } = pitch;
  if (pitch.cage) {
    // (Nobody may sit in front of the main camera, so the side below it stays low and has no roof.)
    if (level === 1) return [straight("far", L * 0.62, 2, false, 0.5)];
    if (level === 2) return [straight("far", L * 0.86, 4, false, 0.7), straight("left", W * 0.5, 2, false, 0.5), straight("right", W * 0.5, 2, false, 0.5)];
    if (level === 3) return [straight("far", L, 7, true, 1), ...(["left", "right"] as const).map((s) => straight(s, W * 0.8, 4, false, 0.8)), straight("near", L * 0.8, 3, false, 0.6)];
    if (level === 4) return [{ side: "round", half: 0, tiers: [{ rows: 9, deep: 0.8, high: 0.44, from: 0, base: 1 }], roof: null }];
    return [straight("far", L + 1.5, 15, true, 1), ...(["left", "right"] as const).map((s) => straight(s, W + 0.5, 12, true, 1)), straight("near", L, 8, false, 1)];
  }
  if (level === 1) return [straight("far", 25, 3, false, 0.6), ...(["left", "right"] as const).map((s) => straight(s, 11, 2, false, 0.4))];
  if (level === 2) return [straight("far", 36, 7, false, 0.8), ...(["left", "right"] as const).map((s) => straight(s, 16, 4, false, 0.6)), straight("near", 26, 3, false, 0.6)];
  if (level === 3) return [straight("far", 42, 14, true), ...(["left", "right"] as const).map((s) => straight(s, 22, 8)), straight("near", 34, 6)];
  if (level === 4) return [straight("far", 47, 22, true), ...(["left", "right"] as const).map((s) => straight(s, 30, 16, true)), straight("near", 47, 13)];
  return [{ side: "round", half: 0, tiers: [{ rows: 22, deep: 0.8, high: 0.42, from: 0, base: 1.2 }, { rows: 20, deep: 0.85, high: 0.6, from: 19.4, base: 14.2 }], roof: { inner: 3, outer: 40, y: 32 } }];
}

export function planFor(pitch: Pitch, ground: Ground = ANYWHERE): Plan {
  const { halfLength: L, halfWidth: W, cage } = pitch, { levels } = ground;
  const front = cage ? { x: L + 3.6, z: W + 3.2, r: 5 } : { x: L + 9, z: W + 9, r: 17 };
  const stands = standsFor(pitch, part(levels.seating)), light = part(levels.lighting), house = part(levels.facilities);
  const behind = (...sides: StandSide[]) => Math.max(1, ...stands.filter((s) => s.side === "round" || sides.includes(s.side)).map(depthOf));
  const reach = { x: front.x + behind("left", "right"), far: front.z + behind("far"), near: front.z + behind("near") };
  const round = stands[0].side === "round", roofed = round && stands[0].roof;

  // The clubhouse stands in the corner beside the far stand; behind a round ground.
  const size = cage ? [0, 6, 8, 10, 14][house - 1] : [0, 7, 13, 17, 24][house - 1], d = cage ? 4 + house * 0.8 : 5 + house * 1.4;
  const club = { level: house, w: size, d, x: round ? -(reach.x - size / 2 - (cage ? 0 : 8)) : -(stands[0].half + 2.5 + size / 2), z: round ? -(reach.far + d / 2 + 1) : -(front.z + 1.5 + d / 2) };

  // Masts in the corners; behind the roof of a round ground they have to look over it.
  const high = (cage ? [6.5, 11, 13, 15.5, 17] : [8, 19, 24, 29, 34])[light - 1] + (roofed ? 18 : 0);
  const x = round ? reach.x * (cage ? 0.93 : 0.9) : front.x + (cage ? 1.2 : 6), far = round ? reach.far * (cage ? 0.95 : 0.9) : front.z + (cage ? 1.2 : 5), near = round ? reach.near * (cage ? 0.95 : 0.9) : front.z + (cage ? 1.2 : 5);
  const panels = [0, 1, 2, 3, 4][light - 1], roofLamps = light >= 4 && stands.some((s) => s.roof);
  const corners: [number, number][] = light === 1 ? [[x, -far]] : light === 2 ? [[-x, -far], [x, -far]] : [[-x, -far], [x, -far], [-x, near], [x, near]];
  if (light >= 4 && L > 20 && !roofed) corners.push([-front.x * 0.36, -reach.far - 1.2], [front.x * 0.36, -reach.far - 1.2]);
  const masts = roofed && roofLamps ? [] : corners.map(([mx, mz]) => ({ x: mx, z: mz, high, panels }));

  const clubFar = house > 1 ? -club.z + d / 2 + 1 : 0, clubSide = house > 1 ? -club.x + size / 2 + 1 : 0;
  return {
    pitch, ground, front, stands, masts, roofLamps, surface: part(levels.pitch), club,
    // The main camera hangs behind the near stand: no house may stand in its way.
    edge: { x: Math.max(reach.x, clubSide, ...masts.map((m) => Math.abs(m.x) + 1.5)), far: Math.max(reach.far, clubFar, ...masts.map((m) => -m.z + 1.5)), near: Math.max(reach.near, W + (cage ? 17 : 24)) },
  };
}
