import { describe, expect, it } from "vitest";

import { PITCH, type Slot, type Vec } from "../match3d/director";
import { A, B, DOWN, GONE, IDLE, LEFT, pack, possible, RIGHT, SPRINT, sweepTo, swipeAt, tapOn, unpack, UP, X, Y } from "./controls";
import { fidget } from "./fidget";
import { Game, type GameOptions, type Restart } from "./game";
import { LAWS } from "./laws";
import { dist } from "./maths";
import type { PlayTeam } from "./team";

/** Every button, every way a thumb can leave it, and every finger on the pitch: what the match makes of them. */
const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, rating = 74): PlayTeam => ({
  name, slots: SLOTS,
  cards: SLOTS.map((_, i) => ({ name: `${name} ${i + 1}`, overall: rating, pace: rating, shooting: rating, passing: rating, dribbling: rating, defending: rating, physicality: rating })),
});
const make = (o: Partial<GameOptions> = {}) => new Game({ home: team("Home"), away: team("Away"), seed: 1, level: "normal", half: 60, laws: { ...LAWS, offside: false }, ...o });
const inside = (g: Game) => g as unknown as { place(next: Omit<Restart, "taker">): void; phase: { kind: string } };
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

/** Puts a man somewhere, standing still. */
const put = (g: Game, i: number, x: number, z: number, facing = 0) => Object.assign(g.bodies[i].a, { pos: { x, z }, vel: { x: 0, z: 0 }, facing });
/** Man `i` has the ball at `x`, `z`; everybody else but the goalkeepers is far behind him. */
function alone(g: Game, x: number, z: number, i = 9) {
  const me = g.bodies[i], d = me.dir;
  g.start();
  inside(g).phase = { kind: "play" };
  g.camera = "broadcast";
  for (const p of g.bodies) if (!p.a.isKeeper) p.a.pos = { x: -40 * d, z: p.a.base.z };
  put(g, i, x, z, d > 0 ? 0 : Math.PI);
  Object.assign(g.ball, { owner: null, held: false, shot: false, pos: { x: x + 0.5 * d, z }, vel: { x: 0, z: 0 }, y: 0.11, vy: 0 });
  g.take(me);
  put(g, i < 11 ? 11 : 0, d * 50.8, z * 0.1, d > 0 ? Math.PI : 0);
  return me;
}
const steps = (g: Game, n: number, code = IDLE) => {
  for (let i = 0; i < n; i++) g.step(code);
};
/** A button held for `n` steps and left that way. */
function press(g: Game, key: number, flick = 0, n = 6, x = 0, z = 0) {
  steps(g, n, pack(x, z, key));
  g.step(pack(x, z, 0, flick));
}
/** What the ball does in the next moments: how high it flies, how fast, how far a shot bends away from where it started for, and where it is at the end. */
function watch(g: Game, n = 90) {
  let high = 0, fast = 0, bend = 0, from: Vec | null = null, way: Vec = { x: 1, z: 0 };
  for (let i = 0; i < n && g.state === "play"; i++) {
    g.step(IDLE);
    const { pos, vel, y, owner, shot } = g.ball, v = Math.hypot(vel.x, vel.z);
    if (owner !== null) continue;
    high = Math.max(high, y);
    fast = Math.max(fast, v);
    if (!from) [from, way] = [{ ...pos }, { x: vel.x / v, z: vel.z / v }];
    if (shot) bend = Math.max(bend, Math.abs((pos.x - from.x) * way.z - (pos.z - from.z) * way.x));
  }
  return { high, fast, bend, at: { ...g.ball.pos } };
}

describe("the number for one step", () => {
  const all = [
    pack(0.5, -0.5, A | B | X | Y | SPRINT, RIGHT),
    ...[UP, DOWN, LEFT, RIGHT].map((f) => pack(0, 0, 0, f)),
    ...[-1, 0, 21].flatMap((who) => [pack(0, 0, 0, 0, tapOn({ who, ahead: false, twice: true })), pack(1, 0, SPRINT, 0, tapOn({ who, ahead: true, twice: false }))]),
    ...[-1, 0, 1].map((aim) => pack(0, 0, 0, DOWN, swipeAt({ aim, power: 1 }))),
    ...[0, 1, 2, 3, 4, 5, 6].map((a) => pack(0, 0, 0, 0, sweepTo({ x: Math.cos(a), z: Math.sin(a) }))),
  ];

  it("says everything hands have done, and takes back what it says", () => {
    expect(unpack(all[0])).toMatchObject({ x: 0.5, z: -0.5, keys: A | B | X | Y | SPRINT, flick: RIGHT, tap: null, swipe: null, sweep: null });
    expect(unpack(pack(0, 1, 0, 0, tapOn({ who: 21, ahead: true, twice: true })))).toMatchObject({ x: 0, z: 1, tap: { who: 21, ahead: true, twice: true }, swipe: null });
    expect(unpack(pack(0, 0, 0, 0, tapOn({ who: -1, ahead: false, twice: false }))).tap).toEqual({ who: -1, ahead: false, twice: false });
    const s = unpack(pack(0, 0, 0, UP, swipeAt({ aim: -0.6, power: 0.4 })));
    expect(s.swipe!.aim).toBeCloseTo(-0.6, 1);
    expect(s.swipe!.power).toBeCloseTo(0.4, 1);
    expect(unpack(pack(0, 0, 0, 0, swipeAt({ aim: 7, power: -3 }))).swipe).toEqual({ aim: 1, power: 0 });
    expect(unpack(pack(0, 0, 0, 0, sweepTo({ x: 0, z: -1 }))).sweep).toMatchObject({ x: 0, z: -1 });
  });

  it("is taken from another computer only when hands can do that", () => {
    for (const code of [...all, IDLE]) expect(possible(code), String(code)).toBe(true);
    for (let i = 0, h = fidget(3); i < 5000; i++) expect(possible(h(i))).toBe(true);
    expect([possible(GONE), possible(GONE, true)]).toEqual([false, true]);
    const nobody = tapOn({ who: 21, ahead: false, twice: false }) + (1 << 20), twoFingers = tapOn({ who: 1, ahead: false, twice: false }) | (1 << 29);
    for (const bad of [-1, 0.5, 2 ** 30, 2 ** 40, Number.NaN, Infinity, IDLE | (5 << 15), IDLE | (1 << 20), pack(0, 0, 0, 0, nobody), pack(0, 0, 0, 0, twoFingers), 31 | (31 << 5), IDLE | (3 << 18) | (1023 << 20), IDLE | (2 << 18) | (31 << 20)]) expect(possible(bad), String(bad)).toBe(false);
  });
});

describe("with the ball", () => {
  /** One shot from `x`, `z`, left that way. */
  const shot = (seed: number, flick: number, { x = 32, z = 8, hold = 24 } = {}) => {
    const g = make({ seed }), me = alone(g, x, z);
    press(g, A, flick, hold);
    const kind = me.a.kickKind;
    return { g, me, kind, ...watch(g, 100) };
  };

  it("A is a shot; slid up it is a chip, down a finesse shot that bends, to the right a power shot", () => {
    const [plain, chip, finesse, power] = [0, UP, DOWN, RIGHT].map((flick) => {
      const all = SEEDS.slice(0, 6).map((seed) => shot(seed, flick)), mean = (what: "fast" | "high" | "bend") => all.reduce((n, s) => n + s[what], 0) / all.length;
      for (const s of all) expect(s.g.stats.home.shots, s.kind).toBe(1);
      return { kind: all[0].kind, fast: mean("fast"), high: mean("high"), bend: mean("bend") };
    });
    expect([plain, chip, finesse, power].map((s) => s.kind)).toEqual(["shot", "chip", "finesse", "power"]);
    expect(power.fast).toBeGreaterThan(plain.fast * 1.1);
    expect(chip.high).toBeGreaterThan(2.6); // over the goalkeeper
    expect(plain.high).toBeLessThan(2.4);
    expect(finesse.bend).toBeGreaterThan(plain.bend + 0.5);
  });

  it("a chip goes in over a goalkeeper who has come out; a normal shot he would have had", () => {
    let over = 0;
    for (const seed of SEEDS) {
      const g = make({ seed });
      alone(g, 30, 0);
      put(g, 11, 44, 0, Math.PI);
      press(g, A, UP, 20);
      watch(g, 200);
      over += g.score.home;
    }
    expect(over).toBeGreaterThanOrEqual(3);
  });

  it("to the left he only pretends: the ball stays with him, and a defender falls for it", () => {
    let fooled = 0;
    for (const seed of SEEDS) for (const fake of [(g: Game) => press(g, A, LEFT), (g: Game) => { steps(g, 6, pack(0, 0, A)); steps(g, 4, pack(0, 0, A | B)); }]) {
      const g = make({ seed }), me = alone(g, 30, 4);
      put(g, 13, 32.4, 4, Math.PI);
      fake(g);
      steps(g, 20);
      fooled += Number(g.bodies[13].slowTill > g.now);
      expect(g.stats.home).toMatchObject({ shots: 0, passes: 0 });
      expect(g.ball.owner).toBe(me.i);
    }
    expect(fooled).toBeGreaterThan(4);
  });

  /** On the right of midfield (`i`: who), with the right winger 16 m in front of him and their defence behind that one. */
  const midfield = (seed = 1, i = 7) => {
    const g = make({ seed }), me = alone(g, -6, 12, i), mate = g.bodies[10];
    [12, 13, 14, 15].forEach((i, n) => put(g, i, 27, -24 + 16 * n, Math.PI));
    put(g, mate.i, 10, 16);
    return { g, me, mate };
  };
  /** … and the pass to him. */
  const pass = (key: number, flick: number, seed = 1, i = 7) => {
    const all = midfield(seed, i);
    press(all.g, key, flick, 6, 1, 0.25);
    return { ...all, ...watch(all.g, 38) };
  };

  it("B is a pass to his feet; slid up it is a lob, to the right hard and low, to the left hard and high", () => {
    const [low, lob, hard, both] = [0, UP, RIGHT, LEFT].map((f) => pass(B, f));
    for (const p of [low, lob, hard, both]) {
      for (let i = 0; i < 120 && p.g.ball.owner === null; i++) p.g.step(IDLE);
      expect(p.g.ball.owner).toBe(p.mate.i);
    }
    expect(low.high).toBeLessThan(0.5);
    expect(hard.high).toBeLessThan(0.6);
    expect(hard.fast).toBeGreaterThan(low.fast * 1.15);
    expect(lob.high).toBeGreaterThan(1.8);
    expect(both.high).toBeGreaterThan(0.8);
    expect(both.fast).toBeGreaterThan(lob.fast);
  });

  it("slid down he passes and runs on", () => {
    // (A centre back, who otherwise stays where he is.)
    const runs = (flick: number) => {
      const { g, me } = pass(B, flick, 1, 3), from = me.a.pos.x;
      steps(g, 60);
      return me.a.pos.x - from;
    };
    expect(runs(DOWN)).toBeGreaterThan(runs(0) + 3);
  });

  it("Y plays the ball into the space in front of a team-mate, high when the thumb slides up", () => {
    const feet = pass(B, 0), ahead = pass(Y, 0), over = pass(Y, UP), lands = ({ g, mate }: typeof feet) => {
      for (let i = 0; i < 200 && g.ball.owner === null; i++) g.step(IDLE);
      return g.ball.owner === mate.i ? mate.a.pos.x : Number.NaN;
    };
    expect(ahead.high).toBeLessThan(0.6);
    expect(over.high).toBeGreaterThan(1.5);
    expect(lands(ahead)).toBeGreaterThan(lands(feet) + 2);
  });

  it("Y slid down keeps the ball and sends somebody forward", () => {
    const runs = (sent: boolean) => SEEDS.reduce((sum, seed) => {
      const { g, me, mate } = midfield(seed), from = mate.a.pos.x;
      if (sent) press(g, Y, DOWN, 6, 1, 0.25);
      steps(g, 80);
      expect(g.ball.owner).toBe(me.i);
      expect(g.stats.home.passes).toBe(0);
      return sum + mate.a.pos.x - from;
    }, 0) / SEEDS.length;
    expect(runs(true)).toBeGreaterThan(runs(false) + 3);
  });

  it("a finger on a team-mate passes to him, wherever the stick points; in front of him, and twice, as it says", () => {
    const tap = (ahead: boolean, twice: boolean) => {
      const { g, mate } = midfield(), finger = (two: boolean) => pack(0, -1, 0, 0, tapOn({ who: mate.i, ahead, twice: two }));
      put(g, 6, -4, -2); // this one the stick points at
      g.step(finger(false));
      g.step(pack(0, -1, 0));
      if (twice) {
        steps(g, 8, pack(0, -1, 0));
        g.step(finger(true));
      }
      const w = watch(g, 40);
      expect(g.stats.home.passes).toBe(1);
      for (let i = 0; i < 200 && g.ball.owner === null; i++) g.step(IDLE);
      expect(g.ball.owner).toBe(mate.i);
      return { ...w, x: mate.a.pos.x };
    };
    const feet = tap(false, false), ahead = tap(true, false), lob = tap(false, true);
    expect(feet.high).toBeLessThan(0.5);
    expect(ahead.x).toBeGreaterThan(feet.x + 2);
    expect(lob.high).toBeGreaterThan(1.8);
  });

  it("a finger drawn at the goal shoots there; from too far away, or drawn anywhere else, it is a long ball that way", () => {
    for (const aim of [-0.9, 0.9]) for (const seed of SEEDS) {
      const g = make({ seed });
      alone(g, 38, 0);
      g.step(pack(0, 0, 0, 0, swipeAt({ aim, power: 0.5 })));
      for (let i = 0; i < 90 && g.ball.owner === 9; i++) g.step(IDLE);
      for (let i = 0; i < 60 && g.ball.pos.x < 50 && g.ball.owner === null; i++) g.step(IDLE);
      expect(g.stats.home.shots).toBe(1);
      expect(Math.sign(g.ball.pos.z)).toBe(Math.sign(aim));
    }
    for (const finger of [swipeAt({ aim: 0, power: 1 }), sweepTo({ x: 1, z: 0 })]) {
      const g = make();
      alone(g, -20, 0);
      g.step(pack(0, 0, 0, 0, finger));
      const { high, at } = watch(g, 100);
      expect(g.stats.home.shots).toBe(0);
      expect(high).toBeGreaterThan(2);
      expect(at.x).toBeGreaterThan(0);
    }
  });

  it("a finger counts once, however long it lies there; on the grass, or drawn as a slide, it does nothing", () => {
    const g = make();
    alone(g, -4, 0);
    put(g, 8, 10, 8);
    for (const finger of [tapOn({ who: -1, ahead: false, twice: true }), tapOn({ who: 9, ahead: false, twice: false }), tapOn({ who: 15, ahead: false, twice: false })]) {
      steps(g, 30, pack(0, 0, 0, 0, finger));
      g.step(IDLE);
    }
    steps(g, 5, pack(0, 0, 0, DOWN, sweepTo({ x: 1, z: 0 })));
    steps(g, 30);
    expect(g.stats.home).toMatchObject({ passes: 0, shots: 0 });
    expect(g.ball.owner).toBe(9);
    steps(g, 200, pack(0, 0, 0, 0, tapOn({ who: 8, ahead: false, twice: false })));
    expect(g.stats.home.passes).toBe(1);
  });
});

describe("without the ball", () => {
  /** An opponent (20) has the ball at 0, 0 and waits there; the user has number 6, `gap` metres away from him on home's side. */
  const facing = (gap: number, seed = 1, o: Partial<GameOptions> = {}) => {
    const g = make({ seed, ...o }), foe = alone(g, 0, 0, 20), me = g.bodies[6];
    for (const p of g.bodies) if (!p.a.isKeeper && p !== foe) p.a.pos = { x: p.side === "home" ? -46 : 30, z: p.a.base.z * 1.1 };
    foe.thinkAt = 99;
    put(g, 6, -gap, 0);
    g.me = 6;
    return { g, foe, me };
  };
  const wins = (code: (t: number) => number, gap: number, n: number) => SEEDS.filter((seed) => {
    const { g } = facing(gap, seed);
    for (let t = 0; t < n && g.possession === "away"; t++) g.step(code(t));
    return g.possession === "home";
  }).length;

  it("SPRINT near the man on the ball goes for him and tackles by itself; further away only with the stick at rest; never when it leads away", () => {
    expect(wins(() => pack(0, 0, SPRINT), 3, 240)).toBeGreaterThanOrEqual(6);
    expect(wins(() => pack(1, 0, SPRINT), 3, 240)).toBeGreaterThanOrEqual(6);
    expect(wins(() => pack(0, 0, SPRINT), 12, 400)).toBeGreaterThanOrEqual(6);
    expect(wins(() => pack(-1, 0, SPRINT), 3, 120)).toBe(0);
    expect(wins(() => IDLE, 3, 120)).toBe(0);
  });

  it("X with the thumb drawn aside is a hard tackle: it reaches further", () => {
    const reach = (flick: number) => {
      const { g, me } = facing(2.1);
      g.step(pack(0, 0, X, flick));
      g.step(IDLE);
      return me.a.poke ?? 0;
    };
    expect(reach(RIGHT)).toBeGreaterThan(0);
    expect(reach(0)).toBe(0);
  });

  it("Y calls a second defender for as long as it is held", () => {
    const near = (key: number) => {
      const { g } = facing(8);
      put(g, 5, -16, 6);
      steps(g, 150, pack(-1, 0, key));
      return dist(g.bodies[5].a.pos, g.ball.pos);
    };
    expect(near(Y)).toBeLessThan(near(0) - 3);
  });

  it("Y slid down, or a finger on him, brings the goalkeeper out", () => {
    const out = (bring: (g: Game) => void) => {
      const g = make(), foe = alone(g, -28, 0, 20);
      for (const p of g.bodies) if (!p.a.isKeeper && p !== foe) p.a.pos = { x: 20, z: p.a.base.z };
      foe.thinkAt = 99;
      put(g, 0, -51, 0);
      g.me = 6;
      bring(g);
      steps(g, 70);
      return g.bodies[0].a.pos.x + 51;
    };
    const stays = out(() => {});
    expect(out((g) => press(g, Y, DOWN))).toBeGreaterThan(stays + 3);
    expect(out((g) => g.step(pack(0, 0, 0, 0, tapOn({ who: 0, ahead: false, twice: false }))))).toBeGreaterThan(stays + 3);
  });

  it("a finger on the man with the ball sends him after him, on a team-mate it takes that one, twice on the grass calls for help, and drawn it is a slide", () => {
    expect(wins((t) => (t === 0 ? pack(0, 0, 0, 0, tapOn({ who: 20, ahead: false, twice: false })) : t === 130 ? pack(0, 0, 0, 0, tapOn({ who: 20, ahead: false, twice: false })) : IDLE), 7, 300)).toBeGreaterThanOrEqual(5);
    const { g } = facing(8);
    g.step(pack(0, 0, 0, 0, tapOn({ who: 3, ahead: false, twice: false })));
    expect(g.me).toBe(3);
    const help = facing(8).g;
    help.step(pack(0, 0, 0, 0, tapOn({ who: -1, ahead: false, twice: true })));
    expect(help.hands.home!.urge).toBeGreaterThan(help.now + 2);
    const s = facing(8); // (near the ball he slides into it, whichever way it was drawn)
    s.g.step(pack(0, 0, 0, DOWN, sweepTo({ x: 0, z: 1 })));
    expect(s.me.a.tackle).toBeGreaterThan(0);
    steps(s.g, 10);
    expect(Math.abs(s.me.a.vel.z)).toBeGreaterThan(Math.abs(s.me.a.vel.x));
  });
});

describe("one man for the whole match", () => {
  it("calls for the ball: B to his feet, Y or a finger on the grass in front of him", () => {
    const call = (code: number) => {
      const g = make({ pro: 9 });
      alone(g, -10, 0, 6);
      put(g, 9, 4, 8);
      expect(g.me).toBe(9);
      g.step(code);
      return g.crew[0]?.call ?? g.hands.home!.call;
    };
    expect(call(pack(0, 0, B))).toMatchObject({ ahead: false });
    expect(call(pack(0, 0, Y))).toMatchObject({ ahead: true });
    expect(call(pack(0, 0, 0, 0, tapOn({ who: 6, ahead: false, twice: false })))).toMatchObject({ ahead: false });
    expect(call(pack(0, 0, 0, 0, tapOn({ who: -1, ahead: false, twice: false })))).toMatchObject({ ahead: true });
    expect(call(IDLE)).toBeNull();
  });
});

describe("restarts with a finger", () => {
  const set = (kind: Restart["kind"], spot: Vec, side: "home" | "away" = "home") => {
    const g = make({ half: 200 });
    g.start();
    inside(g).place({ kind, side, spot });
    steps(g, 60);
    expect(g.state).toBe("restart");
    return g;
  };

  it("gives the ball to the man it touches", () => {
    for (const [kind, spot] of [["kickoff", { x: 0, z: 0 }], ["throw", { x: 10, z: PITCH.halfWidth + 0.15 }], ["free", { x: -10, z: 6 }], ["goalkick", { x: -PITCH.halfLength + 5.5, z: 5.5 }]] as const) {
      const g = set(kind, spot), near = [...g.outfield("home")].filter((p) => p.i !== g.restart!.taker).sort((a, b) => dist(a.a.pos, spot) - dist(b.a.pos, spot))[2];
      g.step(pack(0, 0, 0, 0, tapOn({ who: near.i, ahead: false, twice: false })));
      for (let i = 0; i < 90 && g.receiver < 0; i++) g.step(IDLE);
      expect(g.receiver, kind).toBe(near.i);
    }
  });

  it("puts a penalty where it was drawn, and the goalkeeper dives to the side that was shown to him", () => {
    for (const aim of [-0.9, 0.9]) {
      const g = set("penalty", { x: PITCH.penaltySpot, z: 0 });
      g.step(pack(0, 0, 0, 0, swipeAt({ aim, power: 0.4 })));
      for (let i = 0; i < 200 && g.ball.pos.x < 50 && g.state !== "goal"; i++) g.step(IDLE);
      expect(Math.sign(g.ball.pos.z)).toBe(Math.sign(aim));
      const h = set("penalty", { x: -PITCH.penaltySpot, z: 0 }, "away");
      h.step(pack(0, 0, 0, 0, sweepTo({ x: aim, z: 0.1 })));
      for (let i = 0; i < 400 && h.state === "restart"; i++) h.step(IDLE);
      expect(h.guess).toBe(-Math.sign(aim));
    }
  });
});
