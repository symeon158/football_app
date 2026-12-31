/** Who of the eleven plays when a side has only five or three. */
import type { Slot } from "../match3d/director";
import { PITCHES, type Format } from "../match3d/pitch";
import { LAWS } from "./laws";
import type { Fixture } from "./record";
import type { PlayCard, PlayTeam } from "./team";

/** What counts in a place on a small pitch, and where on the team sheet the best men for it usually are (0 = the back line … 100 = the forwards). */
type Place = { slot: Slot; from: number; good: (c: PlayCard) => number };
const back = (c: PlayCard) => 0.5 * c.defending + 0.2 * c.physicality + 0.2 * c.passing + 0.1 * c.pace;
const middle = (c: PlayCard) => 0.35 * c.passing + 0.25 * c.dribbling + 0.2 * c.defending + 0.2 * c.pace;
const front = (c: PlayCard) => 0.45 * c.shooting + 0.25 * c.dribbling + 0.2 * c.pace + 0.1 * c.physicality;

/** The hardest place to fill first. */
const PLACES: Record<Exclude<Format, "11v11">, Place[]> = {
  "5v5": [
    { slot: { x: 50, y: 82 }, from: 80, good: front },
    { slot: { x: 50, y: 30 }, from: 25, good: back },
    { slot: { x: 16, y: 54 }, from: 50, good: middle },
    { slot: { x: 84, y: 54 }, from: 50, good: middle },
  ],
  "3v3": [
    { slot: { x: 64, y: 74 }, from: 80, good: front },
    { slot: { x: 36, y: 34 }, from: 30, good: back },
  ],
};

/** The best men of a team of eleven for a match with fewer (the goalkeeper stays). The order is the one on the pitch: from the back to the front. */
export function sideFor(team: PlayTeam, format: Format): PlayTeam {
  const { men } = PITCHES[format];
  if (format === "11v11" || team.cards.length <= men) return team;
  const free = team.cards.map((card, i) => ({ card, y: team.slots[i].y, i })).slice(1), chosen: { slot: Slot; card: PlayCard }[] = [];
  for (const { slot, from, good } of PLACES[format]) {
    // Somebody from the other end of the pitch has to be clearly better.
    const mark = (p: (typeof free)[number]) => good(p.card) - 0.12 * Math.abs(p.y - from);
    const best = free.reduce((a, b) => (mark(b) > mark(a) ? b : a));
    free.splice(free.indexOf(best), 1);
    chosen.push({ slot, card: best.card });
  }
  chosen.sort((a, b) => a.slot.y - b.slot.y || a.slot.x - b.slot.x);
  return { ...team, slots: [team.slots[0], ...chosen.map((c) => c.slot)], cards: [team.cards[0], ...chosen.map((c) => c.card)] };
}

/** The same match with fewer players on a small pitch: both managers send their best. Nobody is offside there, unless the rules say so. */
export const smaller = (f: Fixture, format: Format): Fixture =>
  format === "11v11" ? f : { ...f, format, laws: { ...(f.laws ?? LAWS), offside: false }, home: sideFor(f.home, format), away: sideFor(f.away, format) };
