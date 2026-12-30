import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { Director, KICK_TIME, type Slot } from "./director";
import { Footballer, type Surroundings } from "./footballer";
import { B, BONE_COUNT, BONES, type Clip } from "./motion";

/** The real movement library that ships with the game. */
const DIR = join(__dirname, "../../../public/models/footballers");
let clips: Map<string, Clip>;
let joints: number[][];

beforeAll(() => {
  const m = JSON.parse(readFileSync(join(DIR, "squad.json"), "utf8"));
  const f = readFileSync(join(DIR, "motion.bin"));
  const bin = f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
  joints = m.joints;
  expect(m.bones).toEqual([...BONES]);
  clips = new Map(
    m.clips.map((c: Omit<Clip, "rot" | "pos" | "feet"> & { rot: number; pos: number; feet: number }) => [
      c.name,
      { ...c, rot: new Int16Array(bin, c.rot, c.frames * BONE_COUNT * 4), pos: new Float32Array(bin, c.pos, c.frames * 3), feet: new Uint8Array(bin, c.feet, c.frames) },
    ]),
  );
});

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const names = (p: string) => SLOTS.map((_, i) => `${p} ${i}`);
const DT = 1 / 60;
type Spot = ReturnType<Footballer["standingOn"]>;

/** A match with everybody's body, stepped together the way the screen does it: one picture every `every` steps. */
function match(every = 1) {
  const d = new Director(SLOTS, SLOTS, names("Home"), names("Away"));
  const men = d.agents.map((a) => new Footballer(a, clips, joints));
  const move = (dt: number, shown: boolean) =>
    men.forEach((m, i) => {
      const s: Surroundings = { ball: d.ball, onBall: d.ball.owner === i, arrivalIn: d.receiver === i ? d.arrivalIn : Infinity, cuts: d.cuts, scene: "play", dejected: false };
      m.step(dt, s, shown);
    });
  let n = 0;
  const step = (side: "home" | "away" = "home") => {
    d.step(DT, side);
    move(DT * d.timeScale, ++n % every === 0);
  };
  /** Draws this very moment. */
  const picture = () => move(0, true);
  return { d, men, step, picture };
}

describe("footballers' movement", () => {
  it("has every movement the game asks for", () => {
    for (const n of ["walk", "jog", "run", "sprint", "back", "strafe", "diag", "ready", "pass1", "shot", "penalty", "head1", "tackle", "dive", "catch", "scoop", "keeperHold", "clap", "armsUp"]) expect(clips.has(n), n).toBe(true);
    for (const n of ["pass1", "pass2", "pass3", "chip", "shot", "penalty", "head1", "head2", "head3", "tackle", "dive", "catch", "place"]) expect(clips.get(n)!.contact, n).toBeGreaterThan(0);
  });

  it("feet stay where they are planted, nobody sinks into the grass, joints never snap", () => {
    const { d, men, step } = match();
    const slides: number[] = [];
    let lowest = 0, snaps = 0, samples = 0, broken = 0;
    const last = men.map(() => ({ L: null as Spot, R: null as Spot, q: new Float32Array(BONE_COUNT * 4), cuts: -1 }));
    for (let i = 0; i < 60 * 20; i++) {
      step(Math.floor(i / 400) % 2 ? "away" : "home");
      men.forEach((m, k) => {
        const was = last[k];
        const cut = was.cuts !== d.cuts;
        was.cuts = d.cuts;
        for (const S of ["L", "R"] as const) {
          const p = m.standingOn(S), q = was[S];
          if (p && q && p.toe === q.toe && !cut) slides.push(Math.hypot(p.x - q.x, p.z - q.z) / DT);
          was[S] = p;
        }
        if (!["dive", "tackle", "fall"].includes(m.doing)) lowest = Math.min(lowest, m.skeleton.position(B.toeL)[1], m.skeleton.position(B.toeR)[1]);
        const q = m.pose.q;
        for (let b = 0; b < BONE_COUNT; b++) {
          const o = b * 4, dot = Math.abs(q[o] * was.q[o] + q[o + 1] * was.q[o + 1] + q[o + 2] * was.q[o + 2] + q[o + 3] * was.q[o + 3]);
          if (!Number.isFinite(q[o])) broken++;
          if (i > 0 && !cut) {
            samples++;
            if (2 * Math.acos(Math.min(1, dot)) / DT > 40) snaps++; // faster than a sprinter's shin
          }
        }
        was.q.set(q);
      });
    }
    slides.sort((a, b) => a - b);
    const mean = slides.reduce((s, x) => s + x, 0) / slides.length;
    const p95 = slides[Math.floor(slides.length * 0.95)];
    console.log(`planted feet: ${slides.length} samples, mean ${mean.toFixed(3)} m/s, 95% under ${p95.toFixed(3)} m/s; lowest toe ${lowest.toFixed(3)} m; snaps ${snaps}/${samples}`);
    expect(broken).toBe(0);
    expect(mean).toBeLessThan(0.15);
    expect(p95).toBeLessThan(0.7);
    expect(lowest).toBeGreaterThan(-0.01);
    expect(snaps / samples).toBeLessThan(0.00005);
  }, 60_000);

  it("a match leaves its marks: sweat from running, and shirts that swing but stay on the body", () => {
    const { d, men, step } = match();
    let swing = 0;
    for (let i = 0; i < 60 * 10; i++) {
      step(Math.floor(i / 400) % 2 ? "away" : "home");
      for (const m of men) swing = Math.max(swing, Math.hypot(...m.wear.sway));
    }
    const sweat = d.agents.map((a, i) => (a.isKeeper ? 0 : men[i].wear.sweat));
    expect(Math.max(...sweat)).toBeGreaterThan(0.005);
    expect(Math.max(...sweat)).toBeLessThan(0.2); // ten seconds are not a match
    expect(swing).toBeGreaterThan(0.01);
    expect(swing).toBeLessThanOrEqual(0.0601);
  });

  it("the teams stand at ease in the line-up from the first moment, arms at their sides, not all alike", () => {
    const { d, men } = match();
    d.lineUp();
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 12; i++) {
      men.forEach((m) => {
        m.update(DT, { ball: d.ball, onBall: false, arrivalIn: Infinity, cuts: d.cuts, scene: "line-up", dejected: false });
        expect(m.doing).not.toBe("ready");
        if (i % 60 === 0) seen.add(m.doing);
        if (!/^idle/.test(m.doing)) return;
        for (const hand of [B.handL, B.handR]) expect(Math.abs(m.skeleton.position(hand)[0]), `${m.doing}: hands by the body`).toBeLessThan(0.42);
      });
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });

  // Sixty pictures a second, and a computer without a graphics card that manages five.
  it.each([1, 12])("the foot (or the head) is at the ball when it is struck, with a picture every %i steps", (every) => {
    const { d, men, step, picture } = match(every);
    const gaps: Record<string, number[]> = {};
    let shot = false;
    for (let i = 0; i < 60 * 60; i++) {
      if (i % 900 === 450 && !d.busy) d.play({ kind: (["goal", "save", "miss"] as const)[Math.floor(i / 900) % 3], side: "home", scorer: `Home ${1 + (Math.floor(i / 900) * 3) % 10}`, penalty: i % 1800 === 1350 });
      if (d.agents.some((a) => a.kick > KICK_TIME && a.kick < KICK_TIME + 1.5 * DT)) picture(); // struck in the next step
      const before = { x: d.ball.pos.x, y: d.ball.y, z: d.ball.pos.z, vx: d.ball.vel.x, vy: d.ball.vy, vz: d.ball.vel.z }, touches = d.touches;
      const poses = men.map((m) => ({ L: m.skeleton.ballOfFoot("L"), R: m.skeleton.ballOfFoot("R"), h: m.skeleton.position(B.head), root: { ...m.root } }));
      step("home");
      if (d.touches === touches || Math.hypot(d.ball.vel.x, d.ball.vel.z) < 8 || d.ball.owner !== null) continue;
      const k = d.agents.findIndex((a, n) => a.kick > 0 && Math.hypot(a.pos.x - before.x, a.pos.z - before.z) < 1.5 && men[n].doing === "kick");
      if (k < 0) continue;
      const kind = d.agents[k].kickKind, { root, h, L, R } = poses[k];
      const c = Math.cos(root.yaw), n = Math.sin(root.yaw);
      // The closest the ball came during this frame (a cross moves 30 cm in one).
      const at = (p: ArrayLike<number>) =>
        Math.min(...[0, 0.25, 0.5, 0.75, 1].map((f) => Math.hypot(root.x + p[0] * c + p[2] * n - before.x - before.vx * f * DT, p[1] - before.y - before.vy * f * DT, root.z + p[2] * c - p[0] * n - before.z - before.vz * f * DT)));
      (gaps[kind] ??= []).push(kind === "header" ? at(h) : Math.min(at(L), at(R)));
      if (kind === "shot") shot = true;
    }
    for (const [k, v] of Object.entries(gaps)) console.log(`every ${every}, ${k}: ${v.length} strikes, mean gap ${(v.reduce((s, x) => s + x, 0) / v.length).toFixed(2)} m, worst ${Math.max(...v).toFixed(2)} m`);
    expect(shot).toBe(true);
    // From the middle of the head to the middle of the ball is about 25 cm when they touch.
    for (const [k, v] of Object.entries(gaps)) expect(v.reduce((s, x) => s + x, 0) / v.length, k).toBeLessThan(k === "header" ? 0.6 : 0.45);
  }, 60_000);
});
