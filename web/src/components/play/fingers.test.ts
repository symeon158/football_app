import { describe, expect, it } from "vitest";

import { PITCH, type Slot } from "@/lib/match3d/director";
import { DOWN, IDLE, pack, possible, RIGHT, unpack, UP } from "@/lib/play/controls";
import { Game, type GameOptions, type Restart } from "@/lib/play/game";
import type { PlayTeam } from "@/lib/play/team";

import { Devices } from "./devices";
import { drawn, Fingers, pointed, type Meaning, type Picture, type Spot, type Stroke } from "./fingers";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string): PlayTeam => ({ name, slots: SLOTS, cards: SLOTS.map((_, i) => ({ name: `${name} ${i + 1}`, overall: 74, pace: 74, shooting: 74, passing: 74, dribbling: 74, defending: 74, physicality: 74 })) });

/** A picture from the side and from above: 7 pixels for a metre along the pitch, 4 across it, 6 upwards. */
const VIEW: Picture = {
  size: { x: 800, y: 400 },
  spot: (x, y, z) => ({ x: 400 + 7 * x, y: 200 + 4 * z - 6 * y }),
  grass: (x, y) => ({ x: (x - 400) / 7, z: (y - 200) / 4 }),
};
/** From behind the man who takes a penalty to the right. */
const BEHIND: Picture = {
  size: { x: 800, y: 400 },
  spot: (x, y, z) => ({ x: 400 + 40 * z, y: 300 - 40 * y - 4 * (x - 40) }),
  grass: () => null,
};
const at = (x: number, z: number, y = 0): Spot => VIEW.spot(x, y, z)!;
/** A line through these places, drawn in so many milliseconds. */
const line = (ms: number, ...points: Spot[]): Stroke =>
  Array.from({ length: 13 }, (_, i) => {
    const k = (i / 12) * (points.length - 1), n = Math.min(points.length - 2, Math.floor(k)), [a, b] = [points[n], points[n + 1]];
    return { x: a.x + (b.x - a.x) * (k - n), y: a.y + (b.y - a.y) * (k - n), t: (ms * i) / 12 };
  });
const input = (m: Meaning | null) => {
  const code = pack(0, 0, 0, m!.flick, m!.finger);
  expect(possible(code)).toBe(true);
  return unpack(code);
};

type Insides = { place(next: Omit<Restart, "taker">): void; phase: { kind: string } };
/** Everybody far behind him; then man `i` gets the ball at `x`, `z`. */
function scene(i: number, x: number, z: number, o: Partial<GameOptions> = {}) {
  const g = new Game({ home: team("Home"), away: team("Away"), seed: 1, level: "normal", half: 60, ...o });
  g.start();
  (g as unknown as Insides).phase = { kind: "play" };
  const me = g.bodies[i];
  for (const p of g.bodies) if (!p.a.isKeeper) p.a.pos = { x: me.dir * ((p.i % 11) - 45), z: p.a.base.z };
  me.a.pos = { x, z };
  Object.assign(g.ball, { owner: null, held: false, pos: { x: x + 0.5 * me.dir, z }, vel: { x: 0, z: 0 }, y: 0.11, vy: 0 });
  g.take(me);
  return g;
}
const put = (g: Game, i: number, x: number, z: number) => void (g.bodies[i].a.pos = { x, z });
const mine = (x: number, z: number) => {
  const g = scene(9, x, z);
  expect(g.me).toBe(9);
  expect(g.attacking).toBe(true);
  return g;
};

describe("a finger on the picture, with the ball", () => {
  it("on a team-mate is a pass to him, in front of him into his run, and a second time over their heads", () => {
    const g = mine(0, 0);
    put(g, 8, 12, -10);
    put(g, 7, 14, 12);
    expect(input(pointed(g, VIEW, at(12, -10, 1), false)).tap).toEqual({ who: 8, ahead: false, twice: false });
    expect(input(pointed(g, VIEW, { x: at(14, 12).x - 14, y: at(14, 12).y + 10 }, false)).tap).toEqual({ who: 7, ahead: false, twice: false }); // (nobody hits him exactly)
    expect(input(pointed(g, VIEW, at(21, -10), false)).tap).toEqual({ who: 8, ahead: true, twice: false });
    expect(input(pointed(g, VIEW, at(12, -10, 1), true)).tap).toEqual({ who: 8, ahead: false, twice: true });
    expect(input(pointed(g, VIEW, at(-10, 30), false)).tap!.who).toBe(-1); // nobody there
    expect(pointed(g, VIEW, at(12, -10), false).at).toEqual(at(12, -10, 0.9)); // the ring shows who was meant
  });

  it("on the goal is a chip, near enough to it", () => {
    const g = mine(32, 4), { tap, swipe, flick } = input(pointed(g, VIEW, at(52.5, 2, 1.5), false));
    expect([tap, flick]).toEqual([null, UP]);
    expect(swipe!.aim).toBeGreaterThan(0);
    expect(input(pointed(mine(0, 0), VIEW, at(52.5, 2, 1.5), false)).swipe).toBeNull();
  });

  it("drawn at the goal is a shot: to where it points, as hard as it was quick, and curved or back and forth another kind of shot", () => {
    const g = mine(36, 2), ball = at(36.5, 2), goal = (z: number) => at(PITCH.halfLength, z);
    const left = input(drawn(g, VIEW, line(200, ball, goal(-3)))), right = input(drawn(g, VIEW, line(200, ball, goal(3))));
    expect([left.flick, right.flick]).toEqual([0, 0]);
    expect(left.swipe!.aim).toBeLessThan(-0.7);
    expect(right.swipe!.aim).toBeGreaterThan(0.7);
    // Short of the goal it still says where to.
    const half = { x: (ball.x + goal(3).x) / 2, y: (ball.y + goal(3).y) / 2 };
    expect(input(drawn(g, VIEW, line(200, ball, half))).swipe!.aim).toBeCloseTo(right.swipe!.aim, 0);
    const power = (ms: number) => input(drawn(g, VIEW, line(ms, ball, goal(0)))).swipe!.power;
    expect(power(80)).toBeGreaterThan(power(700) + 0.2);
    const bow = { x: (ball.x + goal(0).x) / 2, y: ball.y - 30 };
    expect(input(drawn(g, VIEW, line(300, ball, bow, goal(0)))).flick).toBe(DOWN);
    expect(input(drawn(g, VIEW, line(300, ball, { x: ball.x - 50, y: ball.y }, goal(0)))).flick).toBe(RIGHT);
  });

  it("drawn anywhere else, or from too far away, is a ball that way; a short scratch is nothing", () => {
    const g = mine(36, 2), back = input(drawn(g, VIEW, line(200, at(36, 2), at(10, 2))));
    expect(back).toMatchObject({ swipe: null, flick: 0 });
    expect(back.sweep!.x).toBeLessThan(-0.9);
    const far = input(drawn(mine(-20, 0), VIEW, line(200, at(-20, 0), at(20, 20))));
    expect(far.sweep!.x).toBeGreaterThan(0.8); // as it lies on the grass: 40 m along, 20 m across
    expect(far.sweep!.z).toBeCloseTo(0.44, 0);
    expect(drawn(g, VIEW, line(200, at(0, 0), at(3, 0)))).toBeNull();
  });
});

describe("a finger on the picture, without the ball", () => {
  it("says whom to go for, whom to play, where to slide, and brings the goalkeeper out", () => {
    const g = scene(20, 0, 0);
    expect(g.attacking).toBe(false);
    g.me = 6;
    put(g, 5, -9, 6);
    put(g, 0, -50, 0);
    expect(input(pointed(g, VIEW, at(1, 0, 1), false)).tap!.who).toBe(20);
    expect(input(pointed(g, VIEW, at(-9, 6, 1), false)).tap!.who).toBe(5);
    expect(input(pointed(g, VIEW, at(-50, 0, 1), false)).tap!.who).toBe(0);
    expect(input(pointed(g, VIEW, at(30, 20), true)).tap).toEqual({ who: -1, ahead: false, twice: true });
    const slide = input(drawn(g, VIEW, line(150, at(-9, 6), at(0, 6))));
    expect(slide.flick).toBe(DOWN);
    expect(slide.sweep!.x).toBeGreaterThan(0.9);
  });

  it("calls for the ball when the user plays one man: on the one who has it to his feet, on the grass in front of him", () => {
    const g = scene(6, 0, 0, { pro: 9 });
    put(g, 9, 14, 8);
    expect([g.me, g.pro, g.onBall]).toEqual([9, true, false]);
    expect(input(pointed(g, VIEW, at(0, 0, 1), false)).tap!.who).toBe(6);
    expect(input(pointed(g, VIEW, at(20, 8), false)).tap!.who).toBe(-1);
    expect(drawn(g, VIEW, line(150, at(0, 0), at(20, 0)))).toBeNull();
  });
});

describe("a finger on the picture at a restart", () => {
  const penalty = (side: "home" | "away") => {
    const g = scene(9, 0, 0);
    (g as unknown as Insides).place({ kind: "penalty", side, spot: { x: side === "home" ? PITCH.penaltySpot : -PITCH.penaltySpot, z: 0 } });
    return g;
  };

  it("puts a penalty into the corner it touches, or that a line ends in, low or high", () => {
    const g = penalty("home"), corner = (z: number, y: number) => BEHIND.spot(PITCH.halfLength, y, z)!;
    expect(input(pointed(g, BEHIND, corner(-3, 0.3), false)).swipe!.aim).toBeLessThan(-0.8);
    const high = input(drawn(g, BEHIND, line(200, { x: 400, y: 380 }, corner(2.8, 2.2)))).swipe!, low = input(drawn(g, BEHIND, line(200, { x: 400, y: 380 }, corner(2.8, 0.2)))).swipe!;
    expect(high.aim).toBeGreaterThan(0.8);
    expect(high.power).toBeGreaterThan(low.power + 0.3);
  });

  it("shows the goalkeeper where to dive", () => {
    const m = input(drawn(penalty("away"), BEHIND, line(150, { x: 400, y: 300 }, { x: 250, y: 290 })));
    expect(m.flick).toBe(0);
    expect(m.sweep!.x).toBeLessThan(-0.9);
  });

  it("and after a goal any touch goes on", () => {
    const g = mine(0, 0);
    (g as unknown as Insides).phase = { kind: "goal" };
    expect(input(pointed(g, VIEW, at(0, 0), false)).tap!.who).toBe(-1);
    expect(input(drawn(g, VIEW, line(200, at(0, 0), at(30, 0)))).tap!.who).toBe(-1);
  });
});

describe("a live match, for the user who plays to the left", () => {
  it("has the goal on the other side", () => {
    const g = scene(20, -36, 2, { two: true, viewer: "away" });
    expect([g.me, g.attacking]).toEqual([20, true]);
    const shot = input(drawn(g, VIEW, line(200, at(-36.5, 2), at(-PITCH.halfLength, 3))));
    expect(shot.swipe!.aim).toBeGreaterThan(0.7);
    expect(input(drawn(g, VIEW, line(200, at(-36.5, 2), at(0, 2)))).sweep!.x).toBeGreaterThan(0.9);
    put(g, 19, -30, -12);
    expect(input(pointed(g, VIEW, at(-38, -12), false)).tap).toEqual({ who: 19, ahead: true, twice: false });
  });
});

describe("the fingers of a user", () => {
  const user = () => {
    const g = mine(0, 0), devices = new Devices("touch"), f = new Fingers(g, devices), drawing: (number | null)[] = [], rings: Spot[] = [];
    put(g, 8, 12, -10);
    devices.serve(true, { pause: () => {}, confirm: () => {} });
    f.look(VIEW);
    // (The picture lies 100 pixels from the left of the page, and 50 from its top.)
    f.serve({ area: () => ({ left: 100, top: 50, width: 800, height: 400 }), draw: (s) => void drawing.push(s && s.length), mean: (p) => void rings.push(p) });
    const seen = () => Array.from({ length: 6 }, () => unpack(devices.read())).filter((s) => s.tap || s.swipe || s.sweep);
    return { f, seen, drawing, rings, mate: { x: at(12, -10, 1).x + 100, y: at(12, -10, 1).y + 50 } };
  };

  it("tap, tap twice, and do nothing when they only rest there", () => {
    const { f, seen, mate: { x, y }, rings } = user();
    f.down(1, x, y, 0);
    f.up(1, x + 4, y - 3, 90);
    expect(seen().map((s) => s.tap)).toEqual([{ who: 8, ahead: false, twice: false }]);
    f.down(1, x, y, 200);
    f.up(1, x, y, 280);
    expect(seen().map((s) => s.tap!.twice)).toEqual([true]);
    f.down(1, x, y, 1000);
    f.up(1, x, y, 1900);
    expect(seen()).toEqual([]);
    expect(rings).toHaveLength(2);
    f.touched(x, y, 3000); // the thumb of the stick, over the picture …
    f.touched(x, 900, 5000); // … and under it
    expect(seen()).toHaveLength(1);
  });

  it("draw a line that is shown, two of them at the same time without getting mixed up", () => {
    const { f, seen, drawing, mate } = user();
    f.down(1, 500, 250, 0);
    f.down(2, mate.x, mate.y, 20);
    f.move(1, 540, 250, 40);
    f.up(2, mate.x, mate.y, 80);
    f.move(1, 600, 252, 80);
    f.up(1, 640, 252, 120);
    const [tap, sweep] = seen();
    expect(tap.tap!.who).toBe(8);
    expect(sweep.sweep!.x).toBeGreaterThan(0.9);
    expect(drawing.at(-1)).toBeNull();
    expect(drawing).toContain(3);
    f.down(3, 500, 250, 500);
    f.cancel(3);
    f.up(3, 700, 250, 600);
    expect(seen()).toEqual([]);
    f.look(null); // no picture, no meaning
    f.down(4, mate.x, mate.y, 900);
    f.up(4, mate.x, mate.y, 950);
    expect(seen()).toEqual([]);
    expect(new Devices("touch").read()).toBe(IDLE);
  });
});
