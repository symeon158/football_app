import { describe, expect, it } from "vitest";

import { BALL_PHYSICS, restingBall, stepBall, type Slot } from "../match3d/director";
import { PITCHES, type Format } from "../match3d/pitch";
import { A, IDLE, pack } from "./controls";
import { Game } from "./game";
import { gameOf, reportOf, type Fixture } from "./record";
import { sideFor, smaller } from "./small";
import type { PlayCard, PlayTeam } from "./team";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const card = (name: string, r: number, o: Partial<PlayCard> = {}): PlayCard => ({ id: name, position: "CM", name, overall: r, pace: r, shooting: r, passing: r, dribbling: r, defending: r, physicality: r, ...o });
const team = (name: string, r = 74, change: Record<number, Partial<PlayCard>> = {}): PlayTeam => ({ name, slots: SLOTS, cards: SLOTS.map((_, i) => card(`${name}-${i}`, r, change[i])) });
const fixture = (o: Partial<Fixture> = {}): Fixture => ({ play: 1, seed: 4, level: "normal", minutes: 3, home: team("Home"), away: team("Away"), ...o });
const SMALL = ["5v5", "3v3"] as const;

describe("who plays in a small side", () => {
  const eleven = team("Home", 70, { 2: { defending: 90 }, 6: { passing: 88 }, 9: { shooting: 92 }, 5: { dribbling: 85 }, 0: { overall: 40 } });

  it("the goalkeeper stays, and the best man for each place joins him", () => {
    const five = sideFor(eleven, "5v5"), three = sideFor(eleven, "3v3");
    expect(five.cards.map((c) => c.name)).toEqual(expect.arrayContaining(["Home-0", "Home-2", "Home-5", "Home-6", "Home-9"]));
    expect(five.cards).toHaveLength(5);
    expect(three.cards.map((c) => c.name)).toEqual(["Home-0", "Home-2", "Home-9"]);
    for (const side of [five, three]) {
      expect(side.cards[0]).toBe(eleven.cards[0]);
      expect(new Set(side.cards).size).toBe(side.cards.length);
      expect(side.slots).toHaveLength(side.cards.length);
      expect(side.slots.map((s) => s.y)).toEqual(side.slots.map((s) => s.y).sort((a, b) => a - b)); // from the back to the front
    }
  });

  it("nobody is left out of eleven, and a small side stays as it is", () => {
    expect(sideFor(eleven, "11v11")).toBe(eleven);
    const five = sideFor(eleven, "5v5");
    expect(sideFor(five, "5v5")).toBe(five);
    expect(smaller(fixture(), "11v11")).toEqual(fixture());
  });

  it("offside is off on a small pitch, and the other laws stay", () => {
    const f = smaller(fixture({ laws: { offside: true, golden: true, first: 5 } }), "5v5");
    expect(f).toMatchObject({ format: "5v5", laws: { offside: false, golden: true, first: 5 } });
    expect(f.home.cards).toHaveLength(5);
  });
});

describe("the boards of a small pitch", () => {
  const { halfLength: L, halfWidth: W, goalHalf: G } = PITCHES["5v5"];
  const send = (x: number, z: number, vx: number, vz: number, y = 0.11) => {
    const b = { ...restingBall({ x, z }), vel: { x: vx, z: vz }, y };
    let off = false;
    for (let i = 0; i < 60; i++) off = stepBall(b, 1 / 60, PITCHES["5v5"]) || off;
    return { b, off };
  };

  it("send the ball back, slower than it came", () => {
    const side = send(0, W - 3, 4, 12);
    expect(side.off).toBe(true);
    expect(side.b.vel.z).toBeLessThan(0);
    expect(-side.b.vel.z).toBeLessThan(12 * BALL_PHYSICS.wall);
    expect(side.b.vel.x).toBeGreaterThan(0); // along the boards it goes on
    const end = send(L - 3, G + 2, 14, 0);
    expect(end.off).toBe(true);
    expect(end.b.pos.x).toBeLessThan(L);
    // The fence above them is softer.
    const high = send(0, W - 3, 0, 12, 3.2);
    expect(high.off).toBe(true);
    expect(-high.b.vel.z).toBeLessThan(-side.b.vel.z);
  });

  it("are open where the goal is", () => {
    const { b, off } = send(L - 3, 0, 14, 0);
    expect(off).toBe(false);
    expect(b.netted).toBe(true);
    expect(b.pos.x).toBeGreaterThan(L);
    expect(b.pos.x).toBeLessThanOrEqual(L + PITCHES["5v5"].goalDepth + 0.01);
  });

  it("do not exist on the full pitch", () => {
    const b = { ...restingBall({ x: 0, z: 32 }), vel: { x: 0, z: 12 } };
    for (let i = 0; i < 30; i++) expect(stepBall(b, 1 / 60)).toBe(false);
    expect(b.pos.z).toBeGreaterThan(34);
  });
});

describe.each(SMALL)("a match of %s", { timeout: 40_000 }, (format: Format) => {
  const { men, halfLength: L, halfWidth: W } = PITCHES[format], f = smaller(fixture(), format);

  it("is played from kick-off to full time without the ball ever going out", () => {
    const seen = new Set<string>();
    let goals = 0, saves = 0, still = 0, longest = 0;
    for (const seed of [1, 2, 3]) {
      const g = new Game({ home: f.home, away: f.away, seed, level: "normal", half: 90, format, laws: f.laws, auto: true, unseen: true });
      expect(g.bodies).toHaveLength(2 * men);
      expect([g.keeper("home"), g.keeper("away")].map((k) => k.a.isKeeper)).toEqual([true, true]);
      g.start();
      while (g.state !== "over") {
        // (In the break the match waits for a button.)
        g.step(g.state === "half" && g.tick % 2 ? pack(0, 0, A) : IDLE);
        if (g.restart) seen.add(g.restart.kind);
        const { x, z } = g.ball.pos;
        if (g.state === "play") {
          expect(Math.abs(z)).toBeLessThanOrEqual(W);
          expect(Math.abs(x) <= L || g.ball.netted || Math.abs(z) < 3).toBe(true);
          for (const b of g.bodies) if (!b.out) expect(Math.abs(b.a.pos.x) <= L && Math.abs(b.a.pos.z) <= W).toBe(true);
          // Nobody leaves the ball lying about.
          still = g.ball.owner === null && !g.ball.held && Math.hypot(g.ball.vel.x, g.ball.vel.z) < 0.3 ? still + 1 : 0;
          longest = Math.max(longest, still);
        }
        if (g.tick > 200_000) throw new Error("this match never ends");
      }
      goals += g.score.home + g.score.away;
      saves += g.stats.home.saves + g.stats.away.saves;
      expect(Math.max(g.stats.home.red, g.stats.away.red)).toBeLessThanOrEqual(PITCHES[format].mostRed);
    }
    expect([...seen].filter((k) => !["kickoff", "free", "penalty"].includes(k))).toEqual([]);
    expect(goals).toBeGreaterThan(6);
    expect(goals).toBeLessThan(60);
    expect(saves).toBeGreaterThan(6);
    expect(longest).toBeLessThan(150);
  });

  it("is reported with a mark for everybody who played", () => {
    const g = gameOf(f, true);
    g.start();
    for (let i = 0; i < 4000; i++) g.step(IDLE);
    const r = reportOf(g, f);
    expect(r.ratings).toHaveLength(2 * men);
    expect(r.ratings[0].id).toBe("Home-0");
    expect(r.ratings[men].id).toBe("Away-0");
    expect(new Set(r.ratings.map((m) => m.id)).size).toBe(2 * men);
  });
});
