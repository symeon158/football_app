import { describe, expect, it } from "vitest";

import { PITCH, type Slot, type Vec } from "../match3d/director";
import { A, B, IDLE, pack, SPRINT, Tape, unpack, X } from "./controls";
import { Game, type GameOptions, type Restart, type RestartKind } from "./game";
import type { PlayTeam } from "./team";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, rating = 74): PlayTeam => ({
  name, slots: SLOTS,
  cards: SLOTS.map((_, i) => ({ name: `${name} ${i + 1}`, overall: rating, pace: rating, shooting: rating, passing: rating, dribbling: rating, defending: rating, physicality: rating })),
});
const make = (o: Partial<GameOptions> = {}) => new Game({ home: team("Home"), away: team("Away"), seed: 1, level: "normal", half: 60, ...o });

/** The insides, for setting up situations. */
type Insides = { place(next: Omit<Restart, "taker">): void; phase: { kind: string } };
const inside = (g: Game) => g as unknown as Insides;

/** Home's number 10 alone with the ball at `x`, `z`; everybody else (but the goalkeepers) is far away. */
function alone(g: Game, x: number, z: number, i = 9) {
  g.start();
  inside(g).phase = { kind: "play" };
  g.camera = "broadcast";
  for (const p of g.bodies) if (!p.a.isKeeper) p.a.pos = { x: -34, z: p.a.base.z };
  const me = g.bodies[i];
  Object.assign(me.a, { pos: { x, z }, vel: { x: 0, z: 0 }, facing: 0 });
  Object.assign(g.ball, { owner: null, held: false, shot: false, pos: { x: x + 0.5, z }, vel: { x: 0, z: 0 }, y: 0.11, vy: 0 });
  g.take(me);
  const k = g.keeper("away");
  k.a.pos = { x: 50.8, z: z * 0.1 };
  return me;
}
const play = (g: Game, seconds: number, code = IDLE) => {
  for (let i = 0; i < seconds * 60; i++) g.step(code);
};
/** Somebody who presses this and that, always the same for the same seed. */
function fidget(seed: number) {
  let a = seed * 7919, code = IDLE;
  const dice = () => (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return (tick: number) => {
    if (tick % 14 === 0) code = pack(dice() * 2 - 0.6, dice() * 2 - 1, [0, 0, SPRINT, A, B, B, X][Math.floor(dice() * 7)]);
    return code;
  };
}
const print = (g: Game) => JSON.stringify([g.tick, g.score, g.goals, g.stats, g.ball, g.agents.map((a) => [a.pos, a.vel, a.facing])]);

describe("controls", () => {
  it("packs the stick and the buttons into one number and back", () => {
    expect(unpack(pack(1, 0, A | SPRINT))).toEqual({ x: 1, z: 0, keys: A | SPRINT });
    expect(unpack(IDLE)).toEqual({ x: 0, z: 0, keys: 0 });
    const corner = unpack(pack(1, -1, 0));
    expect(corner.x).toBeCloseTo(-corner.z);
    expect(Math.hypot(corner.x, corner.z)).toBeLessThan(1.1); // no faster than straight on
    expect(unpack(pack(Number.NaN, 0, 0)).x).toBe(0);
  });
});

describe("the tactic", () => {
  it("moves the whole team up the pitch, or back", { timeout: 20_000 }, () => {
    // (Measured against the ball: where that is depends on much more than the tactic.)
    const height = (tactic: "attacking" | "defensive") => {
      const g = make({ home: { ...team("Home"), tactic }, half: 60, auto: true });
      g.start();
      let sum = 0, n = 0;
      while (g.state !== "half") {
        g.step(IDLE);
        if (g.state === "play" && g.tick % 30 === 0) for (const b of g.outfield("home")) [sum, n] = [sum + b.a.pos.x - 0.75 * g.ball.pos.x, n + 1];
      }
      return sum / n;
    };
    expect(height("attacking")).toBeGreaterThan(height("defensive") + 2);
  });
});

describe("a match played by hand", () => {
  // (Time limit: a whole match takes a slow or busy computer several seconds.)
  it.each([1, 2, 3])("is played to the end, and only a ball between the posts and under the bar changes the score (match %i)", (seed) => {
    const g = make({ seed, auto: true, half: 45 });
    g.start();
    let goals = 0, lost = 0;
    for (let i = 0; i < 60 * 400 && g.state !== "over"; i++) {
      const was = g.score.home + g.score.away;
      g.step(IDLE);
      if (g.state === "half") g.secondHalf();
      const { pos, y } = g.ball;
      if (g.score.home + g.score.away > was) {
        goals++;
        expect(g.state).toBe("goal");
        expect(Math.abs(pos.x)).toBeGreaterThan(PITCH.halfLength);
        expect(Math.abs(pos.z)).toBeLessThan(PITCH.goalHalf);
        expect(y).toBeLessThan(PITCH.goalHeight);
        expect(g.goals.at(-1)!.side).toBe(pos.x > 0 ? "home" : "away");
      }
      const onPitch = (x: number, z: number) => Math.abs(x) < PITCH.halfLength + 3 && Math.abs(z) < PITCH.halfWidth + 3; // (false for NaN too)
      if (!g.agents.every((a) => onPitch(a.pos.x, a.pos.z) && Number.isFinite(a.vel.x + a.vel.z + a.facing)) || !Number.isFinite(pos.x + pos.z + y)) lost++;
    }
    expect(lost).toBe(0);
    expect(g.state).toBe("over");
    expect(g.minute).toBe(90);
    expect(g.goals).toHaveLength(goals);
    expect(g.stats.home.passes + g.stats.away.passes).toBeGreaterThan(15); // it is football
  }, 30_000);

  it("is the same match again for the same seed and the same buttons", () => {
    const tape = new Tape(), hands = fidget(5), first = make({ seed: 9, half: 25 });
    first.start();
    for (let i = 0; i < 60 * 45; i++) {
      const code = hands(first.tick);
      tape.record(first.tick, code);
      first.step(code);
      if (i % 3 === 0) first.blend(0.4); // drawing it changes nothing
    }
    const read = tape.player(), second = make({ seed: 9, half: 25 });
    second.start();
    for (let i = 0; i < 60 * 45; i++) second.step(read(second.tick));
    first.step(IDLE);
    second.step(IDLE);
    expect(print(second)).toBe(print(first));
    expect(tape.changes.length).toBeLessThan(60 * 45 / 10);
  });

  it("starts afresh with 'play again', for the same view", () => {
    const hands = () => {
      const h = fidget(8);
      return (g: Game) => {
        g.start();
        for (let i = 0; i < 60 * 20; i++) g.step(h(g.tick));
        return print(g);
      };
    };
    const fresh = hands()(make({ seed: 4, level: "hard" }));
    const g = make({ seed: 77, level: "easy" }), ball = g.ball, man = g.agents[5];
    hands()(g);
    g.again({ seed: 4, level: "hard" });
    expect(g.state).toBe("line-up");
    expect(g.score).toEqual({ home: 0, away: 0 });
    expect(hands()(g)).toBe(fresh);
    expect(g.ball).toBe(ball); // the 3D view holds on to these
    expect(g.agents[5]).toBe(man);
  });

  it("waits at half-time until the user goes on; then the visitors kick off", () => {
    const g = make({ half: 6, auto: true });
    g.start();
    for (let i = 0; i < 60 * 60 && g.state !== "half"; i++) g.step(IDLE);
    play(g, 5);
    expect(g.state).toBe("half");
    g.secondHalf();
    expect(g.restart).toMatchObject({ kind: "kickoff", side: "away" });
    expect(g.minute).toBe(45);
  });
});

describe("the user's player", () => {
  it("follows the stick at once, keeps the ball, and stops when it is let go", () => {
    const g = make(), me = alone(g, -10, 0);
    play(g, 0.6, pack(1, 0, 0));
    expect(me.a.vel.x).toBeGreaterThan(4.5);
    play(g, 0.35, pack(0, -1, 0)); // up the screen
    expect(me.a.vel.z).toBeLessThan(-4);
    expect(Math.abs(me.a.vel.x)).toBeLessThan(1.5);
    play(g, 1.5, pack(1, 0, SPRINT));
    expect(me.a.vel.x).toBeGreaterThan(7.2);
    expect(g.ball.owner).toBe(me.i);
    play(g, 0.6);
    expect(Math.hypot(me.a.vel.x, me.a.vel.z)).toBeLessThan(0.5);
    expect(g.ball.owner).toBe(me.i);
  });

  it("passes to the team-mate the stick points at, and the user takes him over", () => {
    const g = make(), me = alone(g, -10, 0), right = g.bodies[7], left = g.bodies[5];
    right.a.pos = { x: 0, z: 9 };
    left.a.pos = { x: 0, z: -9 };
    play(g, 0.1, pack(0.7, 0.7, 0));
    expect(g.mate).toBe(right.i);
    play(g, 0.06, pack(0.7, 0.7, B));
    play(g, 1.6);
    expect(g.stats.home.passes).toBe(1);
    expect(g.me).toBe(right.i);
    expect(g.ball.owner).toBe(right.i);
    expect(me.i).not.toBe(right.i);
  });

  /** An opponent has the ball at `x`, `z`; the user has the defender `i`, who stands at `at`. */
  const defending = (i: number, at: Vec, x: number, z: number) => {
    const g = make({ level: "easy" }), foe = g.bodies[17], me = g.bodies[i];
    alone(g, -30, 20);
    Object.assign(foe.a, { pos: { x, z }, vel: { x: 0, z: 0 }, facing: Math.PI });
    me.a.pos = { ...at };
    Object.assign(g.ball, { owner: null, pos: { x: x - 0.5, z }, vel: { x: 0, z: 0 } });
    g.me = i;
    g.take(foe);
    return { g, me };
  };
  it("stays the same man while he is steered near the ball, and stands still when the stick is let go", () => {
    const { g, me } = defending(6, { x: -8, z: 6 }, 0, 0);
    const seen = new Set<number>();
    for (let i = 0; i < 90 && g.state === "play" && g.possession === "away"; i++) {
      g.step(pack(-1, 0, 0));
      seen.add(g.me);
    }
    expect([...seen]).toEqual([me.i]);
    if (g.possession === "away") {
      play(g, 0.6);
      expect(g.me).toBe(me.i);
      expect(Math.hypot(me.a.vel.x, me.a.vel.z)).toBeLessThan(0.5);
    }
  });

  it("is in for it when he does not defend: the opponents go for goal at every level", () => {
    for (const level of ["easy", "normal", "hard"] as const) {
      let shots = 0;
      for (const seed of [1, 2, 3]) {
        const g = make({ level, seed, half: 60 });
        g.start();
        while (g.state !== "half") g.step(IDLE);
        shots += g.stats.away.shots;
      }
      expect(shots, level).toBeGreaterThanOrEqual(3);
    }
  }, 30_000);

  /** Goals out of 40 shots into the corner. */
  const scored = (x: number, power: number) => {
    let n = 0;
    for (let seed = 0; seed < 40; seed++) {
      const g = make({ seed: seed * 13 + 1 });
      g.shoot(alone(g, x, 0), power, 0.85);
      for (let i = 0; i < 150 && g.state === "play" && !g.ball.held; i++) g.step(IDLE);
      n += g.score.home;
    }
    return n;
  };
  it("scores from close by, seldom from far out", () => {
    expect(scored(43, 0.5)).toBeGreaterThan(24);
    expect(scored(36, 0.5)).toBeLessThan(scored(43, 0.5));
    expect(scored(24, 1)).toBeLessThan(8);
  });

  it("does not shoot from his own half: it becomes a long ball", () => {
    const g = make();
    alone(g, -20, 0);
    g.bodies[10].a.pos = { x: 10, z: 8 };
    play(g, 0.4, pack(1, 0, A));
    play(g, 1);
    expect(g.stats.home.shots).toBe(0);
    expect(g.stats.home.passes).toBe(1);
  });

  it("goes where the stick points, with the ball too: straight on, round corners and back again", () => {
    /** Share of the time in which he really runs that way (within a quarter of a right angle). */
    const obeys = (input: (tick: number) => number) => {
      const g = make({ half: 200 }), me = alone(g, -5, 0);
      for (const p of g.bodies) if (p !== me && !p.a.isKeeper) p.a.pos.x = -50;
      let right = 0, n = 0;
      for (let i = 0; i < 60 * 4; i++) {
        const code = input(i), want = unpack(code);
        g.step(code);
        expect(g.ball.owner).toBe(me.i);
        const v = Math.hypot(me.a.vel.x, me.a.vel.z), l = Math.hypot(want.x, want.z);
        n++;
        if (v > 1 && (want.x * me.a.vel.x + want.z * me.a.vel.z) / l / v > 0.92) right++;
      }
      return right / n;
    };
    const ways = [pack(1, 0, 0), pack(0, 1, 0), pack(-1, 0, 0), pack(0, -1, 0)];
    expect(obeys(() => pack(1, 0, SPRINT))).toBeGreaterThan(0.95);
    expect(obeys((i) => ways[Math.floor(i / 60) % 4])).toBeGreaterThan(0.72); // a new way every second
    expect(obeys((i) => ways[Math.floor(i / 60) % 4] | (SPRINT << 10))).toBeGreaterThan(0.66);
  });

  it("has five skill moves: the stick chooses which one X does, and the ball stays with him", () => {
    const run = (before: number, then: number, seconds = 1.6) => {
      const g = make({ half: 200 }), me = alone(g, -10, 0);
      for (const p of g.bodies) if (p !== me && !p.a.isKeeper) p.a.pos.x = -50;
      play(g, 1, before);
      const from = me.a.vel.x, at = me.a.pos.x;
      g.step(then);
      const move = me.a.move;
      let far = 0, top = 0, turned = 99;
      for (let i = 0; i < seconds * 60; i++) {
        g.step(then & ~(X << 10));
        far = Math.max(far, Math.hypot(g.ball.pos.x - me.a.pos.x, g.ball.pos.z - me.a.pos.z));
        top = Math.max(top, Math.hypot(me.a.vel.x, me.a.vel.z));
        if (me.a.vel.x < -2) turned = Math.min(turned, i);
      }
      return { move, far, top, turned, mine: g.ball.owner === me.i, z: me.a.pos.z, from, on: me.a.pos.x - at };
    };
    const right = pack(1, 0, 0), fast = pack(1, 0, SPRINT);
    expect(run(right, pack(1, 0, X))).toMatchObject({ move: "spin", mine: true });
    expect(run(right, pack(0, 0, X))).toMatchObject({ move: "step", mine: true });
    const cut = run(right, pack(0, 1, X));
    expect(cut).toMatchObject({ move: "cut", mine: true });
    expect(cut.z).toBeGreaterThan(4);
    // Pulled back he is round sooner than without the move.
    const drag = run(fast, pack(-1, 0, X)), plain = run(fast, pack(-1, 0, 0));
    expect(drag).toMatchObject({ move: "drag", mine: true });
    expect(drag.turned).toBeLessThan(plain.turned);
    // Played past: further from the foot than usual, and faster.
    const knock = run(fast, pack(1, 0, SPRINT | X)), usual = run(fast, fast);
    expect(knock).toMatchObject({ move: "knock", mine: true });
    expect(knock.far).toBeGreaterThan(usual.far + 0.3);
    expect(knock.top).toBeGreaterThan(usual.top + 0.3);
  });

  it("leaves a pass alone when the stick leads him away from it, and meets it when it does not", () => {
    const pass = (code: number) => {
      const g = make(), from = alone(g, -20, 0, 6), to = g.bodies[9];
      to.a.pos = { x: 0, z: 0 };
      play(g, 0.05, pack(1, 0, B));
      for (let i = 0; i < 60 && g.ball.owner !== null; i++) g.step(IDLE);
      expect([g.me, g.receiver]).toEqual([to.i, to.i]);
      play(g, 0.5, code);
      return { g, to, from };
    };
    const helped = pass(IDLE), alone1 = pass(pack(0.1, 1, 0));
    expect(Math.abs(helped.to.a.pos.z)).toBeLessThan(0.6);
    expect(alone1.to.a.pos.z).toBeGreaterThan(1.5);
    play(helped.g, 1.5);
    expect(helped.g.ball.owner).toBe(helped.to.i);
  });

  it("tackles with B: the leg goes in at once, and often enough the ball is his", () => {
    const won = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => {
      const g = make({ seed }), foe = g.bodies[20], me = g.bodies[2];
      alone(g, -30, 20);
      Object.assign(foe.a, { pos: { x: 3, z: 0 }, vel: { x: -5, z: 0 }, facing: Math.PI });
      Object.assign(g.ball, { owner: null, pos: { x: 2.5, z: 0 }, vel: { x: -5, z: 0 } });
      g.take(foe);
      foe.thinkAt = 99;
      Object.assign(me.a, { pos: { x: 0.2, z: 0 }, vel: { x: 0, z: 0 }, facing: 0 });
      g.me = me.i;
      let leg = false;
      for (let i = 0; i < 30; i++) {
        g.step(pack(0, 0, B));
        leg ||= me.a.poke! > 0;
      }
      expect(leg).toBe(true);
      return g.possession === "home";
    });
    expect(won.filter(Boolean).length).toBeGreaterThanOrEqual(3);
  });

  /** An opponent runs at home's goal with the ball; the user's defender slides in from `x`, `z` (as seen from him). */
  const slide = (x: number, z: number, seed: number) => {
    const g = make({ seed }), foe = g.bodies[20], me = g.bodies[2];
    alone(g, -30, 20);
    Object.assign(foe.a, { pos: { x: 0, z: 0 }, vel: { x: -6, z: 0 }, facing: Math.PI });
    Object.assign(g.ball, { owner: null, pos: { x: -0.5, z: 0 }, vel: { x: -6, z: 0 } });
    g.take(foe);
    Object.assign(me.a, { pos: { x, z }, vel: { x: 0, z: 0 } });
    g.me = me.i;
    g.step(pack(0, 0, A));
    expect(me.a.tackle).toBeGreaterThan(0);
    play(g, 0.8);
    return g;
  };
  it("wins the ball with a slide from the front, and concedes a free kick when he takes the man from behind", () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const seed of seeds) expect(slide(-2.6, 0.6, seed).stats.home).toMatchObject({ won: 1, fouls: 0 });
    const fouls = seeds.map((seed) => slide(1.1, 0, seed)).filter((g) => g.stats.home.fouls === 1);
    expect(fouls.length).toBeGreaterThanOrEqual(3);
    play(fouls[0], 1);
    expect(fouls[0].restart).toMatchObject({ kind: "free", side: "away" });
  });
});

describe("restarts", () => {
  const L = PITCH.halfLength, W = PITCH.halfWidth;
  const cases: [RestartKind, Vec][] = [
    ["kickoff", { x: 0, z: 0 }], ["throw", { x: 10, z: W + 0.15 }], ["corner", { x: L - 0.35, z: -W + 0.35 }],
    ["goalkick", { x: -L + 5.5, z: 5.5 }], ["free", { x: 30, z: 6 }], ["penalty", { x: PITCH.penaltySpot, z: 0 }],
  ];
  it.each(cases)("%s: the user takes it with a button, the computer on its own, and nobody waits for ever", (kind, spot) => {
    const set = (side: "home" | "away") => {
      const g = make({ half: 200 });
      g.start();
      inside(g).place({ kind, side, spot: side === "home" ? spot : { x: -spot.x, z: spot.z } });
      expect(g.restart).toMatchObject({ kind, side });
      expect(g.ball.owner).toBe(g.restart!.taker);
      return g;
    };
    /** Seconds until the ball is in play again without anybody touching a button. */
    const waits = (g: Game) => {
      let n = 0;
      while (g.state === "restart" && n < 60 * 20) {
        g.step(IDLE);
        n++;
      }
      return n / 60;
    };
    const g = set("home");
    play(g, 1);
    expect(g.state).toBe("restart");
    play(g, 0.1, pack(0, 0, kind === "penalty" ? A : B));
    expect(waits(g)).toBeLessThan(kind === "penalty" ? 0.9 : 0.6);
    expect(waits(set("home"))).toBeGreaterThan(8);
    expect(waits(set("home"))).toBeLessThan(10);
    expect(waits(set("away"))).toBeLessThan(4);
  });

  it("kicks off at the first touch of a button; anywhere else a button pressed too early does nothing", () => {
    const early = (kind: RestartKind, spot: Vec) => {
      const g = make({ half: 200 });
      g.start();
      inside(g).place({ kind, side: "home", spot });
      play(g, 0.05, pack(0, 0, B));
      play(g, 1);
      return g.state;
    };
    expect(early("kickoff", { x: 0, z: 0 })).toBe("play");
    expect(early("throw", { x: 10, z: W + 0.15 })).toBe("restart");
  });

  it("keeps the opponents at a distance and puts a wall in the way of a free kick", () => {
    const g = make({ half: 200 }), spot = { x: 32, z: 4 };
    g.start();
    inside(g).place({ kind: "free", side: "home", spot });
    const far = g.outfield("away").map((p) => Math.hypot(p.a.pos.x - spot.x, p.a.pos.z - spot.z));
    expect(Math.min(...far)).toBeGreaterThan(9);
    expect(far.filter((d) => d < 9.6).length).toBeGreaterThanOrEqual(3);
  });
});
