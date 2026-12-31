/**
 * The laws of the game that a match can be played with: offside, cards, a golden goal and
 * "first to N goals". What a referee sees and decides is here; what happens then is in `game.ts`.
 */
import type { Side } from "../match3d/director";
import type { Game, RestartKind } from "./game";
import type { Body } from "./team";

export type Laws = {
  offside: boolean;
  /** Level at full time: extra time, and the next goal wins. */
  golden: boolean;
  /** The match is over when a side has this many goals (0 = off: then at `MOST_GOALS`). */
  first: number;
};
/** Every match that says nothing else. (Cards are always shown.) */
export const LAWS: Laws = { offside: true, golden: false, first: 0 };

/** With this many goals the match is decided, whatever the clock says (the records take no more, either). */
export const MOST_GOALS = 20;

/** Extra time lasts this part of a half: 30 minutes instead of 45. */
export const EXTRA = 2 / 3;

/* --------------------------------------------------------------- offside */

/** The benefit of the doubt (metres). */
const MARGIN = 0.25;
/** From these restarts nobody can be offside. */
export const FREE_FROM: readonly RestartKind[] = ["throw", "corner", "goalkick"];

/**
 * How far forward a player of this side may stand when a team-mate plays the ball, in metres along
 * his way of play from the middle of the pitch: level with the last opponent but one (the
 * goalkeeper is usually the last), with the ball, or on the halfway line, whichever is furthest.
 */
export function offsideLine(g: Game, side: Side): number {
  let last = -g.L, second = -g.L;
  const d = side === "home" ? 1 : -1;
  for (const o of g.bodies) {
    if (o.side === side || o.out) continue;
    const u = o.a.pos.x * d;
    if (u > last) [last, second] = [u, last];
    else if (u > second) second = u;
  }
  return Math.max(0, second, g.ball.pos.x * d);
}

/** Beyond that line. */
export const beyond = (b: Body, line: number) => b.a.pos.x * b.dir > line + MARGIN;

/* ----------------------------------------------------------------- cards */

export type Card = "yellow" | "red";
/** What a card was for (it is told on the screen and in the report). */
export type Booking = { by: number; card: Card; why: string };

/**
 * What the referee does about a foul: nothing more than the free kick, or a card. `behind`: through
 * the man from behind.
 */
export function cardFor(g: Game, by: Body, on: Body, behind: boolean, box: boolean, dice: number): Booking | null {
  if (by.a.isKeeper) return null;
  let card: Card | null = null, why = "";
  if (lastMan(g, by, on)) [card, why] = box || g.pitch.cage ? ["yellow", "Stopped a clear chance"] : ["red", "Last man"]; // (on a small pitch nearly everybody is the last man)
  else if (behind) [card, why] = dice < 0.08 ? ["red", "Dangerous tackle"] : dice < 0.8 ? ["yellow", "Tackle from behind"] : [null, ""];
  else if (dice < 0.4) [card, why] = ["yellow", "Late tackle"];
  if (!card) return null;
  if (card === "yellow" && by.card === "yellow") [card, why] = ["red", "Second yellow"];
  // (A side is never left with too few men.)
  if (card === "red" && g.bodies.filter((b) => b.side === by.side && b.out).length >= g.pitch.mostRed) return by.card ? null : { by: by.i, card: "yellow", why };
  return { by: by.i, card, why };
}

/** The man brought down had the ball and only the goalkeeper before him. */
function lastMan(g: Game, by: Body, on: Body) {
  const u = on.a.pos.x * on.dir, { k } = g;
  if (g.ball.owner !== on.i || u < 12 * k || Math.abs(on.a.pos.z) > 17 * k) return false;
  return !g.outfield(by.side).some((o) => o !== by && o.a.pos.x * on.dir > u - 0.5 && Math.abs(o.a.pos.z - on.a.pos.z) < 14 * k);
}
