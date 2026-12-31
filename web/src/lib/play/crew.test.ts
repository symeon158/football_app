import { describe, expect, it } from "vitest";

import { POSITIONS, type CareerPosition } from "../game/career";
import type { Slot } from "../match3d/director";
import { FORMATS } from "../match3d/pitch";
import { TICK } from "./ball";
import { mostFriends, withFriends, type Star } from "./career";
import { A, B, GONE, IDLE, pack, SPRINT, Tape, X } from "./controls";
import type { Game } from "./game";
import { gameOf, replayCrew, reportOf, type Fixture } from "./record";
import type { PlayTeam } from "./team";

const SLOTS: [string, number, number][] = [["GK", 50, 6], ["LB", 15, 28], ["CB", 37, 24], ["CB", 63, 24], ["RB", 85, 28], ["CM", 30, 50], ["CM", 50, 46], ["CM", 70, 50], ["LW", 18, 76], ["ST", 50, 84], ["RW", 82, 76]];
const slots: Slot[] = SLOTS.map(([, x, y]) => ({ x, y }));
const team = (name: string, r = 72): PlayTeam => ({
  name, slots, cards: SLOTS.map(([position], i) => ({ id: `${name}${i}`, position, name: `${name} ${i + 1}`, overall: r, pace: r, shooting: r, passing: r, dribbling: r, defending: r, physicality: r })),
});
const star = (name: string, position: CareerPosition, o: Partial<Star> = {}): Star => ({ name, number: 10, position, foot: "left", look: { head: 2, height: 172, build: 1, boots: 3 }, pace: 70, shooting: 70, passing: 70, dribbling: 70, defending: 70, physicality: 70, ...o });
const fixture = (o: Partial<Fixture> = {}): Fixture => ({ play: 1, seed: 11, level: "normal", minutes: 1.5, home: team("Home"), away: team("Away"), ...o });
const NAMES = ["Ana", "Bo", "Cleo", "Dan"], USUAL: CareerPosition[] = ["ST", "CM", "CB", "LW"];
const crew = (n: number, format: Fixture["format"] = "11v11", o: Partial<Fixture> = {}) => withFriends(fixture(o), format!, USUAL.slice(0, n).map((p, i) => star(NAMES[i], p, { shooting: 60 + 5 * i })));

/** Somebody who presses this and that, and now and then is away for a while. */
function fidget(seed: number) {
  let a = seed * 7919, code = IDLE, away = 0;
  const dice = () => (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return (tick: number) => {
    if (tick % 14 === 0) {
      code = pack(dice() * 2 - 0.4, dice() * 2 - 1, [0, 0, SPRINT, A, B, B, X, X | SPRINT][Math.floor(dice() * 8)]);
      if (away-- <= 0 && dice() < 0.01) away = 30;
    }
    return away > 0 ? GONE : code;
  };
}
type Inside = { sendOff(b: unknown): void; place(r: { kind: string; side: string; spot: { x: number; z: number } }): void };
const inside = (g: Game) => g as unknown as Inside;
function until(g: Game, codes: (t: number) => number[], when: (g: Game) => boolean, seconds = 30) {
  for (let t = 0; t < seconds / TICK; t++) {
    if (when(g)) return true;
    g.step(codes(t));
  }
  return false;
}

describe("friends joining one team", () => {
  it("gives everybody a place and a number of their own, in every format", () => {
    expect(FORMATS.map(mostFriends)).toEqual(FORMATS.map((f) => ({ "3v3": 2, "5v5": 4, "11v11": 4 })[f]));
    for (const format of FORMATS) for (const { id } of POSITIONS) for (const number of [1, 3, 10, 99]) {
      // All of them want the same place and the same shirt.
      const f = withFriends(fixture(), format, NAMES.map((name) => star(name, id, { number }))), n = mostFriends(format), g = gameOf(f, true);
      expect(new Set(f.crew).size, `${format} ${id}`).toBe(n);
      expect(f.crew).not.toContain(0); // the goalkeeper stays
      expect(f.crew!.map((i) => g.agents[i].name)).toEqual(NAMES.slice(0, n));
      const numbers = g.agents.filter((a) => a.side === "home").map((a) => a.number);
      expect(new Set(numbers).size, `${format} ${id} ${number}: ${numbers}`).toBe(numbers.length);
      expect(g.agents[f.crew![0]].number).toBe(number);
    }
  });
});

describe("friends in one team", { timeout: 30_000 }, () => {
  it.each([["11v11", 4], ["5v5", 3], ["3v3", 2]] as const)("play a match that comes out the same from their tapes (%s, %i of them)", (format, n) => {
    const f = crew(n, format), g = gameOf(f, false, "home", 1), hands = NAMES.slice(0, n).map((_, i) => fidget(i + 3)), tapes = hands.map(() => new Tape());
    g.start();
    expect(g.me).toBe(f.crew![1]);
    while (g.state !== "over") {
      const codes = hands.map((h) => h(g.tick));
      codes.forEach((c, i) => tapes[i].record(g.tick, c));
      g.step(codes);
    }
    expect(tapes.some((t) => t.changes.some(([, c]) => c === GONE))).toBe(true);
    const read = tapes.map((t) => Tape.from(t.toString(), true)!), again = replayCrew(JSON.parse(JSON.stringify(f)) as Fixture, read, true);
    expect(again.state).toBe("over");
    expect([again.score, again.tick, again.ball.pos, again.bodies.map((b) => b.did)]).toEqual([g.score, g.tick, g.ball.pos, g.bodies.map((b) => b.did)]);
    expect(f.crew!.map((i) => reportOf(again, f).ratings[i].name)).toEqual(NAMES.slice(0, n));
    // They have had something to do (perhaps not every single one in such a short match).
    const busy = f.crew!.filter((i) => g.bodies[i].did.passes + g.bodies[i].did.won + g.bodies[i].did.shots > 0);
    expect(busy.length).toBeGreaterThanOrEqual(n - 1);
  });

  it("only takes such a tape from friends", () => {
    const t = new Tape();
    t.record(0, GONE);
    expect(Tape.from(t.toString())).toBeNull();
    expect(Tape.from(t.toString(), true)?.changes).toEqual([[0, GONE]]);
  });

  it("each steer only their own man, and the computer has the one whose user is away", () => {
    const f = crew(2), g = gameOf(f, true), [a, b] = f.crew!.map((i) => g.bodies[i]);
    g.start();
    expect(until(g, () => [pack(0, 0, B), IDLE], (x) => x.state === "play" && x.ball.owner !== a.i && x.ball.owner !== b.i && !x.busy)).toBe(true);
    a.a.pos = { x: 0, z: -20 };
    b.a.pos = { x: 0, z: 20 };
    for (let t = 0; t < 1 / TICK && g.state === "play"; t++) g.step([pack(-1, 0, 0), pack(1, 0, 0)]);
    expect(a.a.pos.x).toBeLessThan(-2);
    expect(b.a.pos.x).toBeGreaterThan(2);
    expect(g.handOf(a)?.me).toBe(a.i);
    g.step([IDLE, GONE]);
    expect(g.handOf(b)).toBeNull();
    expect(g.pros("home")).toHaveLength(1);
    g.step([IDLE, IDLE]);
    expect(g.handOf(b)).not.toBeNull();
  });

  it("the best shot of those who are there takes the penalty", () => {
    for (const [codes, taker] of [[[IDLE, IDLE, IDLE], 2], [[IDLE, IDLE, GONE], 1]] as const) {
      const f = crew(3), g = gameOf(f, true);
      g.start();
      until(g, () => [...codes], (x) => x.state === "play");
      g.step([...codes]);
      inside(g).place({ kind: "penalty", side: "home", spot: { x: g.pitch.penaltySpot, z: 0 } });
      expect(g.restart).toMatchObject({ kind: "penalty", taker: f.crew![taker] });
    }
  });

  it("a celebration is skipped only when everybody wants that, or by itself", () => {
    const cup = () => {
      const g = gameOf(crew(2), true);
      g.start();
      until(g, () => [IDLE, IDLE], (x) => x.state === "play");
      const me = g.bodies[g.me];
      Object.assign(g.ball, { owner: null, held: false, pos: { x: g.L - 0.4, z: 0 }, vel: { x: 30, z: 0 }, y: 0.4, vy: 0 });
      g.last = me.i;
      expect(until(g, () => [IDLE, IDLE], (x) => x.score.home === 1, 2)).toBe(true);
      return g;
    };
    const time = (g: Game, codes: (t: number) => number[]) => {
      const from = g.tick;
      expect(until(g, codes, (x) => x.restart?.kind === "kickoff" || x.state === "play", 40)).toBe(true);
      return g.tick - from;
    };
    const tap = (t: number) => (t % 60 < 5 ? pack(0, 0, A) : IDLE);
    const alone = time(cup(), (t) => [tap(t), IDLE]), both = time(cup(), (t) => [tap(t), tap(t + 20)]), rest = time(cup(), (t) => [tap(t), GONE]);
    expect(both).toBeLessThan(alone * 0.7);
    expect(rest).toBeLessThan(alone * 0.7); // (who is away does not hold the others up)
  });

  it("who is sent off gets somebody else, and watches when there is nobody left", () => {
    const f = crew(2), g = gameOf(f, true);
    g.start();
    until(g, () => [IDLE, IDLE], (x) => x.state === "play");
    const he = f.crew![0];
    inside(g).sendOff(g.bodies[he]);
    expect(g.me).not.toBe(he);
    expect(g.me).not.toBe(f.crew![1]);
    expect(g.bodies[g.me].a.isKeeper || g.bodies[g.me].out).toBe(false);
    expect(g.pro).toBe(true);
    // 3 v 3: both men in front of the goalkeeper are played by friends.
    const small = crew(2, "3v3"), h = gameOf(small, true);
    h.start();
    until(h, () => [IDLE, IDLE], (x) => x.state === "play");
    inside(h).sendOff(h.bodies[small.crew![0]]);
    expect(h.pointer).toBeNull();
    expect(until(h, (t) => [t % 50 < 5 ? pack(1, 0, B) : IDLE, IDLE], (x) => x.state === "over", 400)).toBe(true);
  });
});
