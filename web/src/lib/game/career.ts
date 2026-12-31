/**
 * The career of a player of one's own: what he can be, how good he is in his position, and what it
 * takes to get better. The database keeps the player and has the last word (20261231000300_career.sql);
 * the numbers it shares with this file are marked.
 */
import { STAT_KEYS, type StatKey } from "./player";
import type { Position } from "./team-rating";

export type Abilities = Record<StatKey, number>;

export const STYLES = [
  { id: "finisher", name: "Finisher", hint: "Lives for goals" },
  { id: "speedster", name: "Speedster", hint: "Too fast to stop" },
  { id: "playmaker", name: "Playmaker", hint: "Sees every pass" },
  { id: "engine", name: "Engine", hint: "Everywhere at once" },
  { id: "rock", name: "Rock", hint: "Nobody gets past" },
] as const;
export type Style = (typeof STYLES)[number]["id"];

/** Where he can play, from the front to the back. (No goalkeepers.) `spot`: on the pitch, as on a team sheet (0–100 across, and from one's own goal to the other). */
export const POSITIONS = [
  { id: "ST", name: "Striker", spot: { x: 50, y: 84 } },
  { id: "LW", name: "Left winger", spot: { x: 18, y: 76 } },
  { id: "RW", name: "Right winger", spot: { x: 82, y: 76 } },
  { id: "CAM", name: "Attacking midfielder", spot: { x: 50, y: 66 } },
  { id: "LM", name: "Left midfielder", spot: { x: 14, y: 52 } },
  { id: "CM", name: "Midfielder", spot: { x: 50, y: 50 } },
  { id: "RM", name: "Right midfielder", spot: { x: 86, y: 52 } },
  { id: "CDM", name: "Defensive midfielder", spot: { x: 50, y: 38 } },
  { id: "LB", name: "Left back", spot: { x: 15, y: 28 } },
  { id: "CB", name: "Centre back", spot: { x: 50, y: 24 } },
  { id: "RB", name: "Right back", spot: { x: 85, y: 28 } },
] as const satisfies { id: Position; name: string; spot: { x: number; y: number } }[];
export type CareerPosition = (typeof POSITIONS)[number]["id"];
export const positionOf = (id: string) => POSITIONS.find((p) => p.id === id) ?? POSITIONS[0];

/** What counts in a position (hundredths, in the order of `STAT_KEYS`: pace, shooting, passing, dribbling, defending, physicality). */
const WING = [30, 20, 18, 28, 2, 2], WIDE = [24, 10, 28, 24, 8, 6], BACK = [28, 2, 16, 12, 32, 10];
const COUNTS: Record<CareerPosition, readonly number[]> = {
  ST: [20, 40, 8, 16, 0, 16], LW: WING, RW: WING, CAM: [12, 22, 34, 28, 2, 2], LM: WIDE, RM: WIDE,
  CM: [10, 10, 34, 20, 14, 12], CDM: [8, 4, 26, 8, 34, 20], LB: BACK, RB: BACK, CB: [12, 0, 10, 4, 46, 28],
};

/** How good somebody with these abilities is in this position. */
export const overallOf = (position: CareerPosition, a: Abilities) => Math.round(STAT_KEYS.reduce((sum, k, i) => sum + a[k] * COUNTS[position][i], 0) / 100);

/** Nobody gets better than this; career XP for one skill point. (As in the database.) */
export const BEST = 95, XP_PER_POINT = 25;
/** Skill points it takes to get from one less to `value`. (As in the database.) */
export const costOf = (value: number) => (value < 80 ? 1 : value < 90 ? 2 : 3);
export const costBetween = (from: number, to: number) => {
  let sum = 0;
  for (let v = from + 1; v <= to; v++) sum += costOf(v);
  return sum;
};

const TITLES = [[90, "Legend"], [86, "World star"], [81, "Star"], [76, "First-team player"], [70, "Prospect"], [0, "Street talent"]] as const;
/** What people call a player who is this good, and from which rating on they call him the next thing (null at the top). */
export function titleOf(overall: number) {
  const i = TITLES.findIndex(([from]) => overall >= from);
  return { title: TITLES[i][1], next: i > 0 ? { title: TITLES[i - 1][1], at: TITLES[i - 1][0] } : null };
}
