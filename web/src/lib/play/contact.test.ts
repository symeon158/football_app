import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { Slot } from "../match3d/director";
import { Footballer } from "../match3d/footballer";
import { B, BONE_COUNT, type Clip } from "../match3d/motion";
import { IDLE } from "./controls";
import { Game } from "./game";
import { sideFor } from "./small";
import type { PlayTeam } from "./team";

/** The real movement library that ships with the game. */
const DIR = join(__dirname, "../../../public/models/footballers");
const squad = JSON.parse(readFileSync(join(DIR, "squad.json"), "utf8")), file = readFileSync(join(DIR, "motion.bin"));
const bin = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const clips = new Map<string, Clip>(
  squad.clips.map((c: Omit<Clip, "rot" | "pos" | "feet"> & { rot: number; pos: number; feet: number }) => [
    c.name,
    { ...c, rot: new Int16Array(bin, c.rot, c.frames * BONE_COUNT * 4), pos: new Float32Array(bin, c.pos, c.frames * 3), feet: new Uint8Array(bin, c.feet, c.frames) },
  ]),
);

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string): PlayTeam => ({
  name, slots: SLOTS,
  cards: SLOTS.map((_, i) => ({ name: `${name} ${i + 1}`, overall: 74, pace: 74, shooting: 74, passing: 74, dribbling: 74, defending: 74, physicality: 74 })),
});
type Point = [number, number, number];

/** Distance of a point from the line between two others (which may go on for a bit beyond the second one). */
function away(p: Point, a: Point, b: Point, beyond = 1) {
  const d = b.map((v, i) => v - a[i]), l = d.reduce((s, v) => s + v * v, 0) || 1;
  const k = Math.max(0, Math.min(beyond, d.reduce((s, v, i) => s + v * (p[i] - a[i]), 0) / l));
  return Math.hypot(...d.map((v, i) => a[i] + v * k - p[i]));
}

describe("foot and ball", () => {
  // The user's own words: "pressing the shoot button seems to kick the air and after that the ball is moving".
  it.each([["11v11", 5, 26], ["5v5", 2, 30], ["3v3", 3, 40]] as const)("nobody kicks the air in %s: whenever the ball changes its way, a boot, a head or a body is there", (format, seed, half) => {
    const g = new Game({ home: sideFor(team("Home"), format), away: sideFor(team("Away"), format), seed, level: "normal", half, format, auto: true });
    const men = g.agents.map((a) => new Footballer(a, clips, squad.joints));
    /** From the middle of the ball to the surface of the nearest part of this player (0 = they touch). */
    const gap = (i: number, ball: Point) => {
      const { skeleton: s, root } = men[i], c = Math.cos(root.yaw), n = Math.sin(root.yaw);
      const at = ([x, y, z]: Point): Point => [root.x + x * c + z * n, y, root.z + z * c - x * n], bone = (b: number) => at(s.position(b));
      const feet = (["L", "R"] as const).map((k) => away(ball, bone(k === "L" ? B.footL : B.footR), at(s.ballOfFoot(k)), 1.35) - 0.05);
      const legs = [away(ball, bone(B.thighL), bone(B.footL)), away(ball, bone(B.thighR), bone(B.footR))].map((d) => d - 0.08);
      return Math.min(...feet, ...legs, away(ball, bone(B.pelvis), bone(B.head)) - 0.16) - 0.11;
    };
    const gaps: number[] = [];
    g.start();
    for (let i = 0; i < 60 * 240 && g.state !== "over"; i++) {
      const { ball } = g, was = { x: ball.vel.x, z: ball.vel.z, y: ball.vy, held: ball.held, cuts: g.cuts }, at: Point = [ball.pos.x, ball.y, ball.pos.z];
      const before = g.state === "play" ? men.map((_, k) => (Math.hypot(g.agents[k].pos.x - at[0], g.agents[k].pos.z - at[2]) < 2.5 ? gap(k, at) : 9)) : null;
      g.step(i % 60 === 0 && g.state === "half" ? 1 << 10 : IDLE);
      const T = g.touch;
      men.forEach((m, k) => m.step(1 / 60, { ball, onBall: ball.owner === k, arrivalIn: g.receiver === k ? g.arrivalIn : Infinity, cuts: g.cuts, scene: "play", dejected: false, touch: T?.player === k ? T : null }, true));
      if (!before || g.state !== "play" || g.cuts !== was.cuts || was.held || ball.held || Math.hypot(ball.vel.x - was.x, ball.vel.z - was.z) < 1.2) continue;
      // Off the grass it goes on the same way, only slower; and near the goal there are the posts, on a small pitch the boards all around.
      const bounced = was.y < 0 && ball.vy >= 0 && Math.abs(was.x * ball.vel.z - was.z * ball.vel.x) < 0.01;
      if (bounced || Math.abs(ball.pos.x) > g.L - 1.5 || (g.pitch.cage && Math.abs(ball.pos.z) > g.W - 0.7) || g.agents[g.last].isKeeper) continue;
      gaps.push(Math.min(before[g.last], gap(g.last, at)));
    }
    gaps.sort((a, b) => a - b);
    expect(gaps.length).toBeGreaterThan(60);
    expect(gaps[Math.floor(gaps.length / 2)]).toBeLessThan(0);
    expect(gaps[Math.floor(gaps.length * 0.9)]).toBeLessThan(0.05);
    // (Rarely a sprinting man's touch is a moment early: he covers 12 cm in every step of the match.)
    expect(gaps[Math.floor(gaps.length * 0.99)]).toBeLessThan(0.3);
    expect(gaps.at(-1)).toBeLessThan(format === "11v11" ? 0.25 : 0.4);
  }, 30_000);
});
