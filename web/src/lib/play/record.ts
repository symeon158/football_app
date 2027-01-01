/**
 * A match played by hand that counts. The browser never sends a score, only what the user pressed
 * (`Tape`). The server plays the match again from its fixture and that tape, and what comes out is
 * the result. The match uses arithmetic that is the same everywhere (`maths.ts`), so both see the
 * same match, down to the last bounce.
 */
import type { MatchEvent, MatchResult } from "../engine/types";
import type { Side } from "../match3d/director";
import type { Ground } from "../match3d/ground";
import { PITCHES, type Format } from "../match3d/pitch";
import { TICK } from "./ball";
import { Tape } from "./controls";
import { Game, PACE } from "./game";
import { LAWS, MOST_GOALS, type Laws } from "./laws";
import { clamp } from "./maths";
import { other, type Body, type Level, type PlayTeam } from "./team";

/**
 * Which way of playing the game this is: a tape means something only to the version it was played
 * with. The number is a fingerprint of how the match behaves; `record.test.ts` works it out and says
 * so when it has to be changed here.
 */
export const PLAY_VERSION = "play-544e40eb";

/** A match that has been arranged. Together with a tape (two in a live match, `two`) it is all there is to know about it. */
export type Fixture = { play: 1; two?: true; seed: number; level: Level; minutes: number; home: PlayTeam; away: PlayTeam; laws?: Laws; /** Left out: 11 v 11. */ format?: Format; /** Career: the one man of the home side whom the user plays (his place in `cards`). */ pro?: number; /** Friends in one team: the men they play, one each. */ crew?: number[]; /** Where it is played: what is seen around the pitch, nothing else. */ ground?: Ground };

export const isFixture = (s: unknown): s is Fixture => typeof s === "object" && s !== null && (s as Fixture).play === 1;

export const gameOf = (f: Fixture, unseen = false, viewer: Side = "home", seat = 0) =>
  new Game({ home: f.home, away: f.away, seed: f.seed, level: f.level, half: f.minutes * 30 * PACE, laws: f.laws ?? LAWS, format: f.format, pro: f.pro, crew: f.crew, seat, two: f.two, unseen, viewer });

/** Nobody needs longer than this for it: goals, restarts and somebody who takes their time included (ticks). */
export const longest = (f: Fixture) => Math.round((f.minutes * (f.laws?.golden ? 5.4 : 4) + 4) * 60 * PACE / TICK);
/** The time a tape took at least (seconds): nobody can play faster than the clock on the wall. */
export const secondsOf = (tape: Tape) => (tape.ticks * TICK) / PACE;

/** Plays the match again as the tape says (and the visitors' tape, in a live match), as far as it goes. */
export function replay(f: Fixture, tape: Tape, unseen = false, visitors = new Tape()): Game {
  const g = gameOf(f, unseen), input = tape.player(), theirs = visitors.player();
  g.start();
  while (g.tick < tape.ticks && g.state !== "over") g.step(input(g.tick), theirs(g.tick));
  return g;
}

/** The same for friends in one team: a tape for each of them. */
export function replayCrew(f: Fixture, tapes: readonly Tape[], unseen = false): Game {
  const g = gameOf(f, unseen), inputs = tapes.map((t) => t.player()), ticks = Math.min(...tapes.map((t) => t.ticks));
  g.start();
  while (g.tick < ticks && g.state !== "over") g.step(inputs.map((input) => input(g.tick)));
  return g;
}

/* ------------------------------------------------------------ the report */

export type PlayedStats = { possession: number; shots: number; shotsOnTarget: number; saves: number; passes: number; passesFound: number; won: number; corners: number; fouls: number; offsides: number; yellowCards: number; redCards: number };
export type PlayedRating = { side: Side; id: string | null; name: string; position: string; rating: number; goals: number; assists: number };
export type Report = {
  score: Record<Side, number>;
  events: MatchEvent[];
  stats: Record<Side, PlayedStats>;
  ratings: PlayedRating[];
  manOfTheMatch: PlayedRating;
};

/** The finished match for the record books: result, timeline, numbers, and a mark for every player. */
export function reportOf(g: Game, f: Fixture): Report {
  const { men } = PITCHES[f.format ?? "11v11"], cards = [...f.home.cards.slice(0, men), ...f.away.cards.slice(0, men)], n = { home: 0, away: 0 };
  const goals = g.goals.filter((x) => ++n[x.side] <= MOST_GOALS), score = { home: Math.min(MOST_GOALS, n.home), away: Math.min(MOST_GOALS, n.away) };
  const man = (i: number) => (i < 0 ? { id: null, name: null } : { id: cards[i].id ?? null, name: cards[i].name });
  const event = (minute: number, type: MatchEvent["type"], side: Side | null, by: number, mate: number, detail: string | null): MatchEvent => {
    const a = man(by), b = man(mate);
    return { minute, type, side, playerId: a.id, playerName: a.name, assistId: b.id, assistName: b.name, detail };
  };
  const after = (some: typeof goals) => `${some.filter((x) => x.side === "home").length}–${some.filter((x) => x.side === "away").length}`;
  const played = [
    ...g.notes.slice(0, 200).map((x) => event(x.minute, x.kind, g.bodies[x.by].side, x.by, -1, x.kind === "save" || x.kind === "yellow_card" ? null : x.text)),
    ...goals.map((x, i) => event(x.minute, "goal", x.side, x.by, x.mate, after(goals.slice(0, i + 1)) + (x.own ? " (own goal)" : x.penalty ? " (pen)" : ""))),
  ].sort((a, b) => a.minute - b.minute);
  // (A match that was decided early may never have got to the break.)
  const first = g.half === 1 ? 90 : 45;
  const events = [
    event(0, "kickoff", null, -1, -1, `${f.home.name} vs ${f.away.name}`),
    ...played.filter((e) => e.minute <= first),
    ...(g.half === 1 ? [] : [event(45, "half_time", null, -1, -1, after(goals.filter((x) => x.minute <= 45)))]),
    ...played.filter((e) => e.minute > first),
    event(Math.max(g.minute, played.at(-1)?.minute ?? 0), "full_time", null, -1, -1, after(goals)),
  ];

  const total = g.stats.home.ball + g.stats.away.ball || 1, share = Math.round((100 * g.stats.home.ball) / total);
  const stats = (side: Side): PlayedStats => {
    const s = g.stats[side];
    return { possession: side === "home" ? share : 100 - share, shots: s.shots, shotsOnTarget: s.onTarget, saves: s.saves, passes: s.passes, passesFound: s.found, won: s.won, corners: s.corners, fouls: s.fouls, offsides: s.offsides, yellowCards: s.yellow, redCards: s.red };
  };
  const ratings = g.bodies.map((b): PlayedRating => ({
    side: b.side, id: cards[b.i].id ?? null, name: cards[b.i].name, position: cards[b.i].position ?? "", rating: markOf(b, g),
    goals: goals.filter((x) => x.by === b.i && !x.own).length, assists: goals.filter((x) => x.mate === b.i).length,
  }));
  return { score, events, stats: { home: stats("home"), away: stats("away") }, ratings, manOfTheMatch: ratings.reduce((a, b) => (b.rating > a.rating ? b : a)) };
}

/** What one man of the home side did, for the career of whoever played him. `place`: on the team sheet. */
export function deedsOf(r: Report, place: number) {
  const { rating, goals, assists } = r.ratings[place];
  return { rating, goals: Math.min(goals, 20), assists: Math.min(assists, 20), motm: r.ratings[place] === r.manOfTheMatch };
}

/** The same match as the visitors tell it: in their own records they are the ones at home. */
export function mirrored(r: Report, f: Fixture): Report {
  const turn = <T extends { side: Side | null }>(x: T): T => ({ ...x, side: x.side && other(x.side) });
  return {
    score: { home: r.score.away, away: r.score.home },
    events: r.events.map((e) => turn({ ...e, detail: e.type === "kickoff" ? `${f.away.name} vs ${f.home.name}` : (e.detail?.replace(/^(\d+)–(\d+)/, "$2–$1") ?? null) })),
    stats: { home: r.stats.away, away: r.stats.home },
    ratings: r.ratings.map(turn),
    manOfTheMatch: turn(r.manOfTheMatch),
  };
}

/** A result as the database takes it (finish_match, finish_live_match). */
export function resultPayload(result: Pick<MatchResult, "score" | "events" | "stats" | "ratings" | "manOfTheMatch"> | Report, baseStats: Record<string, unknown>) {
  return {
    home_score: result.score.home,
    away_score: result.score.away,
    stats: {
      ...baseStats,
      home: result.stats.home,
      away: result.stats.away,
      ratings: result.ratings,
      manOfTheMatch: result.manOfTheMatch,
    },
    events: result.events.map((e) => ({
      minute: e.minute,
      type: e.type,
      side: e.side,
      player_name: e.playerName,
      assist_player_name: e.assistName,
      ownership_id: e.playerId,
      assist_ownership_id: e.assistId,
      detail: e.detail,
    })),
  };
}

/** A mark from 4 to 10 for what he did: goals and assists most of all, then saves, balls won and passes that arrived. */
function markOf(b: Body, g: Game) {
  const { did } = b, goals = g.goals.filter((x) => x.by === b.i && !x.own).length;
  const against = g.score[other(b.side)], lead = g.score[b.side] - against;
  // The fewer play, the more everybody has to do, and the less each of it says.
  const much = [1, 0.7, 0.5][g.pitch.men > 7 ? 0 : g.pitch.men > 3 ? 1 : 2];
  let r = 6.3 + much * (goals + 0.7 * g.goals.filter((x) => x.mate === b.i).length) - 0.8 * g.goals.filter((x) => x.by === b.i && x.own).length;
  r += much * (0.15 * Math.max(0, did.onTarget - goals) + 0.1 * did.won + 0.4 * did.saves);
  if (did.passes > 0) r += clamp((did.found / did.passes - 0.7) * 1.5, -0.5, 0.5) * Math.min(1, did.passes / 5);
  if (b.card) r -= b.card === "red" ? 1.5 : 0.3;
  // The back row answers for what went in.
  if (b.a.isKeeper) r += against === 0 ? 0.7 : -0.25 * much * against;
  else if (b.line < 0.3) r += against === 0 ? 0.4 : -0.12 * much * against;
  r += Math.sign(lead) * 0.25;
  return Math.round(clamp(r, 4, 10) * 10) / 10;
}
