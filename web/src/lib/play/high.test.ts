import { describe, expect, it } from "vitest";

import { PITCH, type Side, type Slot, type Vec } from "../match3d/director";
import { A, B, IDLE, pack, UP } from "./controls";
import { Game, type Restart } from "./game";
import type { Body, PlayTeam } from "./team";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, r = 74): PlayTeam => ({
  name, slots: SLOTS,
  cards: SLOTS.map((_, i) => ({ id: `${name}-${i}`, position: i ? "CM" : "GK", name: `${name} ${i + 1}`, overall: r, pace: r, shooting: r, passing: r, dribbling: r, defending: r, physicality: r })),
});
const { halfLength: L, halfWidth: W } = PITCH;

/** The insides, for setting up situations. */
type Insides = { phase: { kind: string }; meetAt: number; place(next: Omit<Restart, "taker">): void };
const inside = (g: Game) => g as unknown as Insides;
const make = (seed: number) => {
  const g = new Game({ home: team("Home"), away: team("Away"), seed, level: "normal", half: 60 });
  g.start();
  inside(g).phase = { kind: "play" };
  g.camera = "broadcast";
  return g;
};

/** A corner up to the moment the ball is in the air: taken by the user (home) or by the computer (away). */
function corner(side: Side, seed: number) {
  const g = make(seed), dir = side === "home" ? 1 : -1;
  inside(g).place({ kind: "corner", side, spot: { x: dir * (L - 0.35), z: (seed % 2 ? 1 : -1) * (W - 0.35) } });
  for (let i = 0; i < 40; i++) g.step(IDLE);
  for (let i = 0; side === "home" && i < 9; i++) g.step(pack(0, 0, A));
  for (let i = 0; i < 300 && !g.aerial; i++) g.step(IDLE);
  expect(g.aerial, `corner ${seed}`).toBe(true);
  expect(g.crossing && g.onBall, `the user has the man it is meant for (${seed})`).toBe(side === "home"); // (then the button says "Header")
  return g;
}

/** What becomes of a high ball for `side`: the side that is first to it, whether it is a goal, and how things stood when it came down. */
function comesDown(g: Game, side: Side, hand: (left: number) => number) {
  const other: Side = side === "home" ? "away" : "home", dir = side === "home" ? 1 : -1, near = (p: Body) => p.a.pos.x * dir > L - 20 && Math.abs(p.a.pos.z) < 18;
  let first: Side | null = null, last = { attack: 0, defence: 0, keeper: 0, marker: Infinity };
  for (let i = 0; i < 420 && g.score[side] === 0 && g.state === "play"; i++) {
    if (g.crossing) {
      last = {
        attack: g.outfield(side).filter(near).length, defence: g.outfield(other).filter(near).length, keeper: g.keeper(other).a.pos.z,
        marker: Math.min(...g.outfield(other).map(({ a: { pos } }) => Math.hypot(pos.x - g.meeting.x, pos.z - g.meeting.z))),
      };
    }
    g.step(g.aerial ? hand(inside(g).meetAt - g.now) : IDLE);
    if (!g.aerial) first ??= g.bodies[g.ball.owner ?? g.last].side;
    if (g.ball.owner !== null && g.bodies[g.ball.owner].side === other) break; // cleared, or caught
  }
  return { first, goal: g.score[side] > 0, ...last };
}

describe("a high ball into the box", () => {
  const N = 60, seeds = Array.from({ length: N }, (_, i) => i * 7 + 3), shoots = () => pack(0, 0, A);
  const share = <T>(list: T[], is: (t: T) => boolean) => list.filter(is).length / list.length;

  it("is fought for at a corner, and only now and then it is a goal", () => {
    for (const side of ["home", "away"] as const) {
      const all = seeds.map((seed) => comesDown(corner(side, seed), side, shoots));
      // Both sides win their share of the headers.
      expect(share(all, (r) => r.first === side), side).toBeGreaterThan(0.3);
      expect(share(all, (r) => r.first === side), side).toBeLessThan(0.8);
      expect(share(all, (r) => r.goal), side).toBeLessThan(0.28);
      expect(share(all, (r) => r.goal), side).toBeGreaterThan(0.01);
      // A defender goes up with the man it is meant for, and the goalkeeper has come across to the middle of his goal.
      expect(share(all, (r) => r.marker < 1), side).toBeGreaterThan(0.9);
      expect(share(all, (r) => Math.abs(r.keeper) < 1.5), side).toBeGreaterThan(0.85);
      // Nobody leaves while it is in the air.
      expect(share(all, (r) => r.attack >= 4 && r.defence >= 4), side).toBeGreaterThan(0.9);
    }
  });

  it("is headed where the stick points, and the stick does not lead him away from it", () => {
    const first = (hand: (left: number) => number) => share(seeds.map((seed) => comesDown(corner("home", seed), "home", hand)), (r) => r.first === "home");
    const straight = first(shoots);
    for (const way of [-1, 1]) expect(first((left) => pack(0, left < 0.5 ? way : 0, A))).toBeCloseTo(straight, 1);

    /** Where it crosses the goal line, on average. */
    const where = (way: number) => {
      let sum = 0, n = 0;
      for (const seed of seeds) {
        const g = corner("home", seed);
        for (let i = 0; i < 200 && g.aerial; i++) g.step(pack(0, inside(g).meetAt - g.now < 0.5 ? way : 0, A));
        const { pos, vel } = g.ball;
        if (!g.shot || g.bodies[g.shot.by].side !== "home") continue;
        sum += pos.z + (vel.z * (L - pos.x)) / vel.x;
        n++;
      }
      return sum / n;
    };
    const [up, down] = [where(-1), where(1)];
    expect(up).toBeLessThan(-1);
    expect(down).toBeGreaterThan(1);
  });

  it("comes from the wing with the pass button and a flick up, at the height of a head", () => {
    for (const seed of seeds.slice(0, 20)) {
      const g = make(seed), z = seed % 2 ? 1 : -1, by = g.bodies[z > 0 ? 10 : 8], to = g.bodies[9];
      for (const p of g.bodies) if (!p.a.isKeeper) p.a.pos = { x: p.side === "home" ? 5 : 30, z: p.a.base.z };
      const at = (p: Body, pos: Vec) => Object.assign(p.a, { pos, vel: { x: 0, z: 0 }, facing: 0 });
      at(by, { x: 38, z: z * 24 });
      at(to, { x: 42, z: -2 * z });
      at(g.outfield("away")[1], { x: 46, z: 0 });
      Object.assign(g.ball, { owner: null, held: false, pos: { x: 38.5, z: z * 24 }, vel: { x: 0, z: 0 } });
      g.take(by);
      for (let i = 0; i < 6; i++) g.step(pack(1, 0, B));
      g.step(pack(1, 0, 0, UP));
      for (let i = 0; i < 60 && !g.aerial; i++) g.step(IDLE);
      expect(g.aerial, `cross ${seed}`).toBe(true);
      expect(Math.abs(g.meeting.z)).toBeLessThan(9);
      for (let i = 0; i < 120 && inside(g).meetAt - g.now > 0.02 && g.aerial; i++) g.step(IDLE);
      if (!g.aerial) continue; // (the goalkeeper has come out for it)
      expect(g.ball.y).toBeGreaterThan(1.5);
      expect(g.ball.y).toBeLessThan(2.3);
      expect(Math.hypot(g.ball.pos.x - g.meeting.x, g.ball.pos.z - g.meeting.z)).toBeLessThan(1);
    }
  });
});
