import { describe, expect, it } from "vitest";

import { A, B, IDLE, pack, SPRINT, Tape } from "@/lib/play/controls";
import type { Game } from "@/lib/play/game";
import type { Ground } from "@/lib/match3d/ground";
import { gameOf, isFixture, replay, reportOf, type Fixture } from "@/lib/play/record";
import type { PlayTeam } from "@/lib/play/team";
import { DEFAULT_RULES, type LeagueRules } from "@/lib/validation/league";

import { rulesOf, withRules } from "./league";

const SLOTS = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, r: number): PlayTeam => ({
  name, slots: SLOTS,
  cards: SLOTS.map((_, i) => ({ id: `${name}-${i}`, position: i ? "CM" : "GK", name: `${name} ${i + 1}`, overall: r, pace: r, shooting: r, passing: r, dribbling: r, defending: r, physicality: r })),
});
/** A match as it was stored before there were leagues. */
const old = (minutes = 2): Fixture => ({ play: 1, seed: 11, level: "normal", minutes, home: team("Home", 80), away: team("Away", 68) });
const stored = <T,>(x: T) => JSON.parse(JSON.stringify(x)) as T; // as the database gives it back

function play(f: Fixture) {
  const g = gameOf(f, true), tape = new Tape();
  g.start();
  while (g.state !== "over") {
    const t = g.tick, code = t % 60 < 2 ? pack(0, 0, A) : t % 90 < 3 ? pack(1, 0.3, B) : t % 200 < 120 ? pack(1, Math.floor(t / 200) % 2 ? 0.4 : -0.4, SPRINT) : IDLE;
    tape.record(t, code);
    g.step(code);
  }
  return { g, tape };
}
const print = (g: Game, f: Fixture) => JSON.stringify([g.tick, g.score, g.goals, g.notes, g.stats, g.bodies.map((b) => [b.did, b.energy, b.a.pos, b.a.vel]), g.ball.pos, reportOf(g, f)]);

describe("the league's rules in a match", () => {
  const rules: LeagueRules = { ...DEFAULT_RULES, halfMinutes: 1, homePitch: "street" };

  it("are copied in at kick-off, with the length they ask for", () => {
    const f = withRules(old(6), rules);
    expect(f).toEqual({ ...old(6), minutes: 2, laws: { offside: true, golden: false, first: 0 }, rules });
    expect(withRules(old(), { ...rules, offside: false, goldenGoal: true, firstTo: 3 }).laws).toEqual({ offside: false, golden: true, first: 3 });
    expect(isFixture(stored(f))).toBe(true);
    expect(rulesOf(stored(f))).toEqual(rules);
    for (let halfMinutes = 1; halfMinutes <= 10; halfMinutes++) expect(withRules(old(), { ...rules, halfMinutes }).minutes).toBe(2 * halfMinutes);
  });

  it("stay what they were when the league's rules change afterwards", () => {
    const league = { ...rules }, f = withRules(old(), league);
    Object.assign(league, { halfMinutes: 9, homePitch: "grass" });
    expect(f).toMatchObject({ minutes: 2, rules });
  });

  it("say what the host's pitch looks like, and leave the rest of the ground alone", () => {
    const ground = (pitch: number): Ground => ({ design: "bowl", levels: { seating: 3, lighting: 2, pitch, facilities: 1 }, name: "Home Park", area: "Kypseli" });
    const on = (homePitch: "grass" | "street", pitch: number) => withRules({ ...old(), ground: ground(pitch) }, { ...rules, homePitch }).ground;
    for (const own of [1, 3, 5]) expect(on("street", own)).toEqual(ground(1));
    expect(on("grass", 1)).toEqual(ground(4));
    expect(on("grass", 5)).toEqual(ground(5));
    // The match before the rules is not touched, and one without a ground does not get one.
    const f = { ...old(), ground: ground(3) };
    withRules(f, rules);
    expect(f.ground).toEqual(ground(3));
    expect(withRules(old(), rules)).not.toHaveProperty("ground");
  });

  it("are missing in matches without a league", () => {
    expect(rulesOf(stored(old()))).toBeNull();
    expect(rulesOf(null)).toBeNull();
  });
});

describe("an existing match", { timeout: 60_000 }, () => {
  it("is replayed identically, with or without the new field in it", () => {
    const f = old(), { g, tape } = play(f), text = tape.toString(), before = print(g, f);
    expect(g.score.home + g.score.away + g.stats.home.shots).toBeGreaterThan(0); // something happened
    // Exactly as it was stored: nothing about leagues.
    expect(print(replay(stored(f), Tape.from(text)!, true), f)).toBe(before);
    // Nor does it matter where it is played.
    const elsewhere: Fixture = { ...f, ground: { design: "fortress", levels: { seating: 2, lighting: 1, pitch: 1, facilities: 4 }, name: "The Docks", area: null } };
    expect(print(replay(stored(elsewhere), Tape.from(text)!, true), elsewhere)).toBe(before);
    // The same match with rules in it. None of them reaches the match, not even the pitch.
    for (const homePitch of ["grass", "street"] as const) {
      const more = stored(withRules(f, { ...DEFAULT_RULES, halfMinutes: 1, homePitch }));
      expect(print(replay(more, Tape.from(text)!, true), more), homePitch).toBe(before);
    }
  });
});
