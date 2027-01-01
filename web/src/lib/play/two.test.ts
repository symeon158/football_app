import { describe, expect, it } from "vitest";

import { PITCH, type Side, type Slot } from "../match3d/director";
import { A, B, DOWN, IDLE, pack, sweepTo, swipeAt, Tape, tapOn, X } from "./controls";
import { fidget } from "./fidget";
import { Game, type GameOptions, type Restart } from "./game";
import { LAWS } from "./laws";
import { gameOf, replay, type Fixture } from "./record";
import { smaller } from "./small";
import { other, type PlayTeam } from "./team";

/** A live match: a user on each side. */
const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, rating = 74): PlayTeam => ({
  name, slots: SLOTS,
  cards: SLOTS.map((_, i) => ({ name: `${name} ${i + 1}`, overall: rating, pace: rating, shooting: rating, passing: rating, dribbling: rating, defending: rating, physicality: rating })),
});
const make = (o: Partial<GameOptions> = {}) => new Game({ home: team("Home"), away: team("Away"), seed: 1, level: "normal", half: 60, two: true, ...o });
const inside = (g: Game) => g as unknown as { place(next: Omit<Restart, "taker">): void; phase: { kind: string } };
const SIDES = ["home", "away"] as const;
/** One step in which only this side's user does something. */
const only = (g: Game, side: Side, code: number, foe = IDLE) => (side === "home" ? g.step(code, foe) : g.step(foe, code));

/** The number 10 of a side alone with the ball, `far` metres from the goal; everybody else but the goalkeepers is far behind him. */
function alone(g: Game, side: Side, far = 16) {
  g.start();
  inside(g).phase = { kind: "play" };
  const me = g.bodies[side === "home" ? 9 : 20], d = me.dir, x = d * (PITCH.halfLength - far);
  for (const p of g.bodies) if (!p.a.isKeeper) p.a.pos = { x: -34 * d, z: p.a.base.z };
  Object.assign(me.a, { pos: { x, z: 2 }, vel: { x: 0, z: 0 }, facing: d > 0 ? 0 : Math.PI });
  Object.assign(g.ball, { owner: null, held: false, shot: false, pos: { x: x + d * 0.5, z: 2 }, vel: { x: 0, z: 0 }, y: 0.11, vy: 0 });
  g.take(me);
  g.keeper(other(side)).a.pos = { x: d * 50.8, z: 0.2 };
  return me;
}
/** What happens in a match, without what only one of the two screens shows. */
const print = (g: Game) => JSON.stringify([g.tick, g.state, g.score, g.goals, g.notes, g.stats, g.ball, g.hands, g.agents.map((a) => [a.pos, a.vel, a.facing]), g.bodies.map((b) => b.did)]);

describe.each(SIDES)("the user of the %s side", (side) => {
  it("moves the man on the ball with the stick, whichever way he attacks", () => {
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const g = make(), me = alone(g, side, 45), from = { ...me.a.pos };
      expect(g.hands[side]!.me).toBe(me.i);
      for (let i = 0; i < 90; i++) only(g, side, pack(x, z, 0));
      expect((me.a.pos.x - from.x) * x + (me.a.pos.z - from.z) * z).toBeGreaterThan(5);
      expect(g.ball.owner).toBe(me.i);
    }
  });

  it("shoots at the other goal, and scores there", () => {
    let goals = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const g = make({ seed }), me = alone(g, side, 13);
      for (let i = 0; i < 18; i++) only(g, side, pack(0, -1, A)); // into the corner
      for (let i = 0; i < 200 && g.state === "play"; i++) only(g, side, IDLE);
      expect(g.stats[side].shots).toBe(1);
      expect(g.score[other(side)]).toBe(0);
      expect(me.did.shots).toBe(1);
      goals += g.score[side];
    }
    expect(goals).toBeGreaterThan(2);
  });

  it("passes to a team-mate and then has him; the other user's man stays his own", () => {
    const g = make({ laws: { ...LAWS, offside: false } }), me = alone(g, side, 45), mate = g.bodies[me.i - 1], foe = g.hands[other(side)]!;
    mate.a.pos = { x: me.a.pos.x + me.dir * 12, z: me.a.pos.z };
    const theirs = foe.me;
    for (let i = 0; i < 6; i++) only(g, side, pack(me.dir, 0, B));
    for (let i = 0; i < 80; i++) only(g, side, pack(me.dir, 0, 0));
    expect(g.hands[side]!.me).toBe(mate.i);
    expect(g.stats[side].found).toBe(1);
    expect(g.bodies[foe.me].side).toBe(other(side));
    expect(g.bodies[theirs].side).toBe(other(side));
  });

  it("says with a finger on the pitch what is to be done, and the other user's fingers say nothing about it", () => {
    const g = make({ laws: { ...LAWS, offside: false } }), me = alone(g, side, 45), mate = g.bodies[me.i - 1], foe = other(side), finger = pack(0, 0, 0, 0, tapOn({ who: mate.i, ahead: false, twice: false }));
    mate.a.pos = { x: me.a.pos.x + me.dir * 12, z: me.a.pos.z + 6 };
    only(g, foe, finger); // "go for that one"
    only(g, foe, IDLE);
    for (let i = 0; i < 20; i++) only(g, side, IDLE);
    expect(g.stats[side].passes).toBe(0);
    only(g, side, finger);
    for (let i = 0; i < 90; i++) only(g, side, IDLE);
    expect(g.ball.owner).toBe(mate.i);
    expect(g.stats[side].found).toBe(1);
    only(g, foe, pack(0, 0, 0, DOWN, sweepTo({ x: 0, z: 1 })));
    expect(g.bodies[g.hands[foe]!.me].a.tackle).toBeGreaterThan(0);
    for (const aim of [-0.9, 0.9]) {
      const s = make();
      alone(s, side, 14);
      only(s, side, pack(0, 0, 0, 0, swipeAt({ aim, power: 0.5 })));
      for (let i = 0; i < 90 && Math.abs(s.ball.pos.x) < PITCH.halfLength - 2; i++) only(s, side, IDLE);
      expect(s.stats[side].shots).toBe(1);
      expect(Math.sign(s.ball.pos.z)).toBe(Math.sign(aim)); // (along the picture, for both of them)
    }
  });

  it("switches players, tackles, and takes their own restarts", () => {
    const g = make(), foe = alone(g, other(side), 45), near = g.bodies[side === "home" ? 6 : 17], h = g.hands[side]!;
    near.a.pos = { x: foe.a.pos.x + foe.dir * 0.9, z: foe.a.pos.z };
    g.bodies[near.i + 1].a.pos = { x: foe.a.pos.x + foe.dir * 6, z: foe.a.pos.z + 3 };
    h.me = near.i;
    only(g, side, pack(0, 0, B));
    expect(h.me).not.toBe(near.i);
    h.me = near.i;
    let won = false;
    for (let i = 0; i < 400 && !won; i++) {
      only(g, side, pack(0, 0, X));
      won = g.stats[side].won > 0;
    }
    expect(won).toBe(true);

    inside(g).place({ kind: "throw", side, spot: { x: 0, z: 34 } });
    const taker = g.restart!.taker;
    expect(h.me).toBe(taker);
    for (let i = 0; i < 60; i++) g.step(IDLE, IDLE);
    expect(g.state).toBe("restart"); // it waits for its user …
    for (let i = 0; i < 5; i++) only(g, other(side), pack(0, 0, B));
    only(g, other(side), IDLE);
    expect(g.state).toBe("restart"); // … not for the other one
    for (let i = 0; i < 5; i++) only(g, side, pack(0, 0, B));
    only(g, side, IDLE);
    expect(g.state).toBe("play");
  });

  it("sends the goalkeeper to a corner when the other side has a penalty", () => {
    const spot = { x: -PITCH.penaltySpot * (side === "home" ? 1 : -1), z: 0 }, guesses = [1, 0, -1].map((x) => {
      const g = make();
      g.start();
      inside(g).place({ kind: "penalty", side: other(side), spot });
      expect(g.bodies[g.hands[side]!.me].a.isKeeper).toBe(true);
      for (let i = 0; i < 40; i++) only(g, side, pack(x, 0, 0));
      for (let i = 0; i < 200 && g.state === "restart"; i++) only(g, other(side), pack(0, 0, i < 30 ? A : 0), pack(x, 0, 0));
      return g.guess;
    });
    expect(guesses[1]).toBe(0);
    expect(guesses[0]).toBe(-guesses[2]!);
    expect(Math.abs(guesses[0]!)).toBe(1);
  });
});

describe("a match between two people", () => {
  /** Both screens play the same match; each shows its own side. */
  const both = (seed: number, half = 45) => {
    const screens = SIDES.map((viewer) => make({ seed, half, viewer })), hands = [fidget(seed, 0), fidget(seed + 50, 0)], tapes = [new Tape(), new Tape()];
    screens.forEach((g) => g.start());
    while (screens[0].state !== "over") {
      const t = screens[0].tick, codes = hands.map((h) => h(t));
      codes.forEach((c, i) => tapes[i].record(t, c));
      for (const g of screens) g.step(codes[0], codes[1]);
      if (t > 60_000) throw new Error("the match does not end");
    }
    return { screens, tapes };
  };

  it.each([1, 2, 3])("is the same on both screens, to the end (match %i)", (seed) => {
    const { screens: [a, b] } = both(seed);
    expect(print(a)).toBe(print(b));
    expect(a.viewer).toBe("home");
    expect(b.pointer === null || b.bodies[b.pointer.player].side === "away").toBe(true);
    for (const side of SIDES) expect(a.stats[side].passes).toBeGreaterThan(3);
  });

  it("can be played again from both tapes", () => {
    const f: Fixture = { play: 1, two: true, seed: 4, level: "normal", minutes: 1, home: team("Home", 70), away: team("Away", 78) };
    const g = gameOf(f), hands = [fidget(1, 0), fidget(2, 0)], tapes = [new Tape(), new Tape()];
    g.start();
    while (g.state !== "over") {
      const codes = hands.map((h) => h(g.tick));
      codes.forEach((c, i) => tapes[i].record(g.tick, c));
      g.step(codes[0], codes[1]);
    }
    const [home, away] = tapes.map((t) => Tape.from(t.toString())!);
    expect(print(replay(f, home, true, away))).toBe(print(g));
    expect(print(replay(f, home, true))).not.toBe(print(g)); // the visitors' tape matters
  });

  it("goes on after the break and after a goal only when both want to, or by itself", () => {
    const at = (press: (t: number) => [number, number]) => {
      const g = make();
      g.start();
      inside(g).phase = { kind: "half", t: 0 } as never;
      let t = 0;
      while (g.state === "half" && t < 5000) g.step(...press(t++));
      return t / 60;
    };
    const tap = (t: number, when: number) => pack(0, 0, t === when ? A : 0);
    expect(at((t) => [tap(t, 60), tap(t, 180)])).toBeCloseTo(3, 0);
    expect(at((t) => [tap(t, 60), IDLE])).toBeGreaterThan(11);
    expect(at(() => [IDLE, IDLE])).toBeLessThan(13);
  });

  it("is fair: neither side has the better hands", () => {
    // The same pair of users, once with the first at home and once with the second.
    const tally = { home: 0, away: 0 };
    for (let seed = 1; seed <= 6; seed++) for (const side of SIDES) {
      const g = both(seed * 10 + (side === "home" ? 0 : 5), 30).screens[0];
      for (const s of SIDES) tally[s] += g.stats[s].passes + g.stats[s].shots + g.stats[s].won;
    }
    expect(tally.away / tally.home).toBeGreaterThan(0.75);
    expect(tally.away / tally.home).toBeLessThan(1.33);
  });
});

describe.each(["5v5", "3v3"] as const)("a live match of %s", (format) => {
  const f = smaller({ play: 1, two: true, seed: 5, level: "normal", minutes: 1, home: team("Home"), away: team("Away") }, format);

  it("gives both users a player of their own from the first picture on, and is the same on both screens", () => {
    const home = gameOf(f, false, "home"), away = gameOf(f, false, "away"), left = fidget(3, 0), right = fidget(4, 0), tapes = [new Tape(), new Tape()];
    for (const g of [home, away]) {
      expect(g.bodies[g.me]?.side).toBe(g.viewer); // (before the match, too: the page shows who it is)
      g.start();
    }
    while (home.state !== "over") {
      const t = home.tick, codes = [left(t), right(t)] as const;
      codes.forEach((c, i) => tapes[i].record(t, c));
      for (const g of [home, away]) {
        g.step(...codes);
        if (g.bodies[g.me]?.side !== g.viewer) throw new Error(`the ${g.viewer} user has nobody of theirs`);
      }
    }
    expect(print(away)).toBe(print(home));
    expect(print(replay(f, tapes[0], true, tapes[1]))).toBe(print(home));
  });
});
