import { describe, expect, it } from "vitest";

import { POSITIONS, type CareerPosition } from "../game/career";
import type { Slot } from "../match3d/director";
import { joined, withStar, type Star } from "./career";
import { A, B, IDLE, pack, SPRINT, Tape, X } from "./controls";
import { TICK } from "./ball";
import type { Game } from "./game";
import { dist } from "./maths";
import { gameOf, replay, reportOf, type Fixture } from "./record";
import type { PlayTeam } from "./team";

const SLOTS: [string, number, number][] = [["GK", 50, 6], ["LB", 15, 28], ["CB", 37, 24], ["CB", 63, 24], ["RB", 85, 28], ["CM", 30, 50], ["CM", 50, 46], ["CM", 70, 50], ["LW", 18, 76], ["ST", 50, 84], ["RW", 82, 76]];
const slots: Slot[] = SLOTS.map(([, x, y]) => ({ x, y }));
const team = (name: string, r = 72): PlayTeam => ({
  name, slots, cards: SLOTS.map(([position], i) => ({ id: `${name}${i}`, position, name: `${name} ${i + 1}`, overall: r - (i === 6 ? 4 : 0), pace: r, shooting: r, passing: r, dribbling: r, defending: r, physicality: r })),
});
const star = (position: CareerPosition, o: Partial<Star> = {}): Star => ({ name: "Ana", number: 10, position, foot: "left", look: { head: 2, height: 172, build: 1, boots: 3 }, pace: 70, shooting: 70, passing: 70, dribbling: 70, defending: 70, physicality: 70, ...o });
const fixture = (o: Partial<Fixture> = {}): Fixture => ({ play: 1, seed: 11, level: "normal", minutes: 1.5, home: team("Home"), away: team("Away"), ...o });
const career = (position: CareerPosition = "ST", o: Partial<Fixture> = {}, format: Fixture["format"] = "11v11") => withStar(fixture(o), format, star(position));

/** Plays until `until` says so (or half a minute of the match is over). */
function run(g: Game, code: (t: number) => number, until: (g: Game) => boolean) {
  for (let t = 0; t < 30 / TICK; t++) {
    if (until(g)) return true;
    g.step(code(t));
  }
  return false;
}
/** A career match in which the ball is at the feet of a team-mate. */
function withMate(position: CareerPosition = "CM") {
  const g = gameOf(career(position), true);
  g.start();
  const mates = (x: Game) => x.state === "play" && x.ball.owner !== null && !x.ball.held && !x.busy && x.bodies[x.ball.owner].side === "home" && x.ball.owner !== x.me && !x.agents[x.ball.owner].isKeeper;
  for (let n = 0; n < 20 && !mates(g); n++) run(g, (t) => (g.restart?.taker === g.me && t % 40 < 10 ? pack(0, 0, B) : IDLE), mates);
  expect(mates(g)).toBe(true);
  return g;
}

describe("joining the team", () => {
  it("takes the place of the weakest man in his position", () => {
    const { team: t, places } = joined(team("Home"), [star("CM")]);
    expect(places).toEqual([6]);
    expect(t.cards[6]).toMatchObject({ name: "Ana", number: 10, overall: 70, id: null });
    expect(t.cards).toHaveLength(11);
  });
  it("finds a place on every pitch and in every position, and nobody else wears his number", () => {
    for (const format of ["11v11", "5v5", "3v3"] as const) for (const { id } of POSITIONS) for (const number of [1, 2, 3, 10, 99]) {
      const f = withStar(fixture(), format, star(id, { number })), g = gameOf(f, true), numbers = g.agents.filter((a) => a.side === "home").map((a) => a.number);
      expect(f.pro, `${format} ${id}`).toBeGreaterThan(0);
      expect(g.agents[f.pro!]).toMatchObject({ name: "Ana", number, look: { head: 2 } });
      expect(new Set(numbers).size, `${format} ${id} ${number}`).toBe(numbers.length);
      expect(g.me).toBe(f.pro);
    }
    expect(withStar(fixture(), "3v3", star("ST")).pro).toBe(2); // up front
    expect(withStar(fixture(), "3v3", star("CB")).pro).toBe(1); // at the back
    expect(withStar(fixture(), "5v5", star("RW")).pro).toBeGreaterThan(2);
  });
});

describe("one man for the whole match", { timeout: 30_000 }, () => {
  it("stays the user's, whoever has the ball, and the others play by themselves", () => {
    const f = career("CM"), g = gameOf(f, true), tape = new Tape();
    let passes = 0, others = 0;
    g.start();
    while (g.state !== "over") {
      const t = g.tick, code = t % 90 < 6 ? pack(0, 0, B) : t % 240 < 60 ? pack(1, Math.sin(t), SPRINT) : t % 400 === 399 ? pack(0, 0, X) : IDLE;
      tape.record(t, code);
      g.step(code);
      expect(g.me).toBe(f.pro);
      if (g.ball.owner !== null && g.bodies[g.ball.owner].side === "home" && g.ball.owner !== f.pro) others++;
    }
    passes = g.stats.home.passes - g.bodies[f.pro!].did.passes;
    expect(others).toBeGreaterThan(300);
    expect(passes).toBeGreaterThan(5);
    // The server sees the same match, and who it was about.
    const again = replay(JSON.parse(JSON.stringify(f)) as Fixture, Tape.from(tape.toString())!, true);
    expect([again.score, again.ball.pos, again.bodies.map((b) => b.did)]).toEqual([g.score, g.ball.pos, g.bodies.map((b) => b.did)]);
    expect(reportOf(again, f).ratings[f.pro!]).toMatchObject({ side: "home", name: "Ana" });
  });

  it("gets the ball when he calls for it", () => {
    let got = 0;
    for (const position of ["CM", "LB", "CB", "RW"] as const) {
      const g = withMate(position);
      g.step(pack(0, 0, B));
      expect(g.calling).toBe(true);
      if (run(g, () => IDLE, () => g.onBall || !g.calling) && g.onBall) got++;
    }
    expect(got).toBeGreaterThanOrEqual(3); // (sometimes there is an opponent in the way)
  });

  it("hears that there is no way to him, and that he stands offside", () => {
    const g = withMate("CM");
    // Everybody stands around him.
    const me = g.bodies[g.me], foes = g.bodies.filter((b) => b.side === "away" && !b.a.isKeeper);
    g.step(pack(0, 0, B));
    for (let t = 0; t < 1.7 / TICK && !g.onBall; t++) {
      foes.forEach((b, i) => (b.a.pos = { x: me.a.pos.x + Math.cos(i * 0.63) * 1.2, z: me.a.pos.z + Math.sin(i * 0.63) * 1.2 }));
      g.step(IDLE);
    }
    expect(g.covered).toBe(true);
    const h = withMate("ST"), he = h.bodies[h.me];
    he.a.pos = { x: h.L - 4, z: 0 };
    expect(h.stranded).toBe(true);
    he.a.pos = { x: -10, z: 0 };
    expect(h.stranded).toBe(false);
  });

  it("goes where the stick says, and finds his place when it is let go", () => {
    const g = withMate("CB"), me = g.bodies[g.me], from = { ...me.a.pos };
    for (let t = 0; t < 1.5 / TICK; t++) g.step(pack(-1, 0, 0));
    expect(me.a.pos.x).toBeLessThan(from.x - 4);
    // He stands for a moment, and then he goes back to where the plan wants him.
    me.a.pos = { x: g.L - 8, z: 25 };
    const far = dist(me.a.pos, me.a.base);
    for (let t = 0; t < 5 / TICK && g.state === "play"; t++) g.step(IDLE);
    expect(dist(me.a.pos, me.a.base)).toBeLessThan(far - 5);
  });

  it("takes his side's penalties", () => {
    for (let seed = 1; seed < 4; seed++) {
      const g = gameOf(career("CB", { seed }), true);
      g.start();
      run(g, () => IDLE, () => g.state === "play");
      // (As the referee would give it.)
      (g as unknown as { place(r: { kind: string; side: string; spot: { x: number; z: number } }): void }).place({ kind: "penalty", side: "home", spot: { x: g.pitch.penaltySpot, z: 0 } });
      expect(g.restart).toMatchObject({ kind: "penalty", taker: g.me });
      for (let t = 0; t < 40; t++) g.step(pack(0.8, 0, A));
      expect(run(g, () => IDLE, () => g.bodies[g.me].did.shots === 1)).toBe(true);
    }
  });

  it("is over with a red card: from then on the user plays the team", () => {
    const g = withMate("CM"), he = g.me;
    (g as unknown as { sendOff(b: unknown): void }).sendOff(g.bodies[he]);
    expect(g.pro).toBe(false);
    const free = (x: Game) => x.me !== he && !x.bodies[x.me].out;
    expect(run(g, (t) => (t % 50 < 5 ? pack(0, 0, B) : IDLE), free)).toBe(true);
  });
});
