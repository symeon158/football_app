import { describe, expect, it } from "vitest";

import type { Slot } from "../match3d/director";
import { A, B, GONE, IDLE, pack, SPRINT, Tape, unpack, X } from "./controls";
import type { Game } from "./game";
import { gameOf, isFixture, mirrored, longest, PLAY_VERSION, replay, replayCrew, reportOf, type Fixture } from "./record";
import { smaller } from "./small";
import type { PlayTeam } from "./team";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, rating: number): PlayTeam => ({
  name, slots: SLOTS,
  cards: SLOTS.map((_, i) => ({ id: `${name}-${i}`, position: i ? "CM" : "GK", name: `${name} ${i + 1}`, overall: rating, pace: rating, shooting: rating, passing: rating, dribbling: rating, defending: rating, physicality: rating })),
});
const fixture = (o: Partial<Fixture> = {}): Fixture => ({ play: 1, seed: 3, level: "normal", minutes: 1.5, home: team("Home", 78), away: team("Away", 70), ...o });

/** Somebody who presses this and that, always the same for the same seed. */
function fidget(seed: number) {
  let a = seed * 7919, code = IDLE;
  const dice = () => (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return (tick: number) => {
    if (tick % 14 === 0) code = pack(dice() * 2 - 0.4, dice() * 2 - 1, [0, 0, SPRINT, A, B, B, X, X | SPRINT][Math.floor(dice() * 8)]);
    return code;
  };
}
/** A match as the browser plays it: every input goes on the tape. */
function play(f: Fixture, seed: number) {
  const g = gameOf(f), tape = new Tape(), hands = fidget(seed);
  g.start();
  while (g.state !== "over") {
    const code = hands(g.tick);
    tape.record(g.tick, code);
    g.step(code);
  }
  return { g, tape };
}
/** Friends in one team; the last of them is away for a while. */
function together(f: Fixture) {
  const tapes = f.crew!.map(() => new Tape()), hands = f.crew!.map((_, i) => fidget(i + 20)), n = f.crew!.length;
  for (let t = 0; t < longest(f); t++) tapes.forEach((tape, i) => tape.record(t, i === n - 1 && t % 3000 > 2000 ? GONE : hands[i](t)));
  return replayCrew(f, tapes, true);
}
/** One match, played once for all the tests that only look at it. */
let played: ReturnType<typeof play> | undefined;
const aMatch = () => (played ??= play(fixture(), 8));
const print = (g: Game) => JSON.stringify([g.tick, g.score, g.goals, g.notes, g.stats, g.bodies.map((b) => [b.did, b.energy, b.a.pos, b.a.vel]), g.ball.pos]);

describe("the tape", () => {
  it("survives being written down and read back", () => {
    const { tape } = play(fixture({ minutes: 0.4 }), 1), again = Tape.from(tape.toString())!;
    expect(again.changes).toEqual(tape.changes);
    expect(again.ticks).toBe(tape.ticks);
    expect(again.toString()).toBe(tape.toString());
    expect(Tape.from(new Tape().toString())!.ticks).toBe(0);
  });

  it("accepts everything a stick can do, and nothing else", () => {
    for (let a = 0; a < 6.3; a += 0.05) for (const l of [0.3, 1, 5]) {
      const t = new Tape();
      t.record(0, pack(Math.cos(a) * l, Math.sin(a) * l, SPRINT | A));
      expect(Tape.from(t.toString())?.changes).toEqual(t.changes);
    }
    const superhuman = 31 | (31 << 5); // the stick far beyond its edge
    expect(Math.abs(unpack(superhuman).x)).toBeGreaterThan(2);
    for (const bad of ["", "x", "a;b", `5;0.${superhuman.toString(36)}`, "5;0.zzzz", "5;-1.88", "1;9.88", "{\"home\":9}"]) expect(Tape.from(bad), bad).toBeNull();
  });
});

describe("a match that counts", { timeout: 20_000 }, () => {
  it("comes out the same when it is played again from the tape, seen or unseen", () => {
    const f = JSON.parse(JSON.stringify(fixture())) as Fixture; // as the database gives it back
    const { g, tape } = aMatch();
    expect(g.score.home + g.score.away).toBeGreaterThan(0); // (goals are shown again in between)
    for (const unseen of [true, false]) {
      const again = replay(f, Tape.from(tape.toString())!, unseen);
      expect(again.state).toBe("over");
      expect(print(again)).toBe(print(g));
    }
    expect(tape.ticks).toBeLessThan(longest(f));
  });

  it.each(["5v5", "3v3"] as const)("comes out the same with fewer players (%s), too", (format) => {
    const f = smaller(fixture(), format), { g, tape } = play(f, 7), again = replay(JSON.parse(JSON.stringify(f)) as Fixture, Tape.from(tape.toString())!, true);
    expect(again.state).toBe("over");
    expect(print(again)).toBe(print(g));
    expect(reportOf(again, f)).toEqual(reportOf(g, f));
  });

  it("can be interrupted anywhere and goes on where it stopped", () => {
    const { g, tape } = play(fixture(), 2), part = new Tape(), input = tape.player();
    const stop = Math.floor(tape.ticks * 0.6);
    for (let t = 0; t < stop; t++) part.record(t, input(t));
    const later = replay(fixture(), Tape.from(part.toString())!);
    expect(later.tick).toBe(stop);
    expect(later.state).not.toBe("over"); // no result yet
    while (later.state !== "over") later.step(input(later.tick));
    expect(print(later)).toBe(print(g));
  });

  it("is reported with its goals, its numbers and a mark for every player", () => {
    const f = fixture(), { g } = aMatch(), r = reportOf(g, f);
    expect(r.score).toEqual(g.score);
    for (const side of ["home", "away"] as const) expect(r.events.filter((e) => e.type === "goal" && e.side === side)).toHaveLength(r.score[side]);
    expect(r.events[0].type).toBe("kickoff");
    expect(r.events.at(-1)).toMatchObject({ type: "full_time", minute: 90, detail: `${g.score.home}–${g.score.away}` });
    expect(r.events.filter((e) => e.type === "half_time")).toHaveLength(1);
    expect(r.events.map((e) => e.minute)).toEqual(r.events.map((e) => e.minute).sort((a, b) => a - b));
    expect(r.stats.home.possession + r.stats.away.possession).toBe(100);
    expect(r.ratings).toHaveLength(22);
    for (const m of r.ratings) expect(m.rating >= 4 && m.rating <= 10, m.name).toBe(true);
    expect(r.ratings.reduce((n, m) => n + m.goals, 0)).toBe(g.goals.filter((x) => !x.own).length);
    expect(r.ratings[3].id).toBe("Home-3");
    expect(isFixture(f)).toBe(true);
    expect(isFixture({ seed: 1, home: {} })).toBe(false);
  });

  it("has a version that changes whenever the match behaves differently", () => {
    let h = 0x811c9dc5;
    const all = [aMatch().g, play(fixture({ seed: 9, level: "hard", home: { ...team("Home", 74), tactic: "attacking" } }), 4).g, play(smaller(fixture(), "5v5"), 5).g, play(smaller(fixture({ seed: 6 }), "3v3"), 6).g,
      play(fixture({ seed: 12, pro: 9 }), 7).g, play({ ...smaller(fixture({ seed: 13 }), "5v5"), pro: 2 }, 8).g, together(fixture({ seed: 14, crew: [9, 6, 2] })), together({ ...smaller(fixture({ seed: 15 }), "5v5"), crew: [4, 1] })].map(print).join();
    for (let i = 0; i < all.length; i++) h = Math.imul(h ^ all.charCodeAt(i), 0x01000193) >>> 0;
    // Changed the match on purpose? Then write the new version into record.ts: tapes of the old one mean nothing any more.
    expect(PLAY_VERSION).toBe(`play-${h.toString(16).padStart(8, "0")}`);
  });
});

describe("a live match in the records of the visitors", () => {
  it("is the same match with their team at home", () => {
    const f = fixture(), { g } = aMatch(), r = reportOf(g, f), m = mirrored(r, f);
    expect(m.score).toEqual({ home: r.score.away, away: r.score.home });
    expect(m.stats).toEqual({ home: r.stats.away, away: r.stats.home });
    expect(m.events.map((e) => e.minute)).toEqual(r.events.map((e) => e.minute));
    for (const side of ["home", "away"] as const) expect(m.events.filter((e) => e.type === "goal" && e.side === side)).toHaveLength(m.score[side]);
    expect(m.events[0].detail).toBe(`${f.away.name} vs ${f.home.name}`);
    expect(m.events.at(-1)!.detail).toBe(`${m.score.home}–${m.score.away}`);
    expect(mirrored(m, { ...f, home: f.away, away: f.home })).toEqual(r);
  });
});
