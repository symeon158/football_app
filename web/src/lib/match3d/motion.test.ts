import { describe, expect, it } from "vitest";

import { axisAngle, B, Follow, HandOver, newPose, type Pose } from "./motion";

const DT = 1 / 60;

describe("Follow", () => {
  it("gets there without overshooting, and just the same with few pictures a second", () => {
    const smooth = new Follow(0), slow = new Follow(0);
    let top = 0;
    for (let i = 0; i < 60; i++) top = Math.max(top, smooth.to(1, 8, DT));
    for (let i = 0; i < 5; i++) slow.to(1, 8, 0.2);
    expect(top).toBeLessThanOrEqual(1);
    expect(smooth.at).toBeGreaterThan(0.99);
    expect(slow.at).toBeCloseTo(smooth.at, 5);
  });

  it("keeps its momentum when the goal changes", () => {
    const f = new Follow(0);
    for (let i = 0; i < 12; i++) f.to(1, 8, DT);
    const going = f.speed, at = f.at;
    f.to(-1, 8, DT);
    expect(going).toBeGreaterThan(1);
    expect(f.at).toBeGreaterThan(at); // still moving on for a moment
  });
});

describe("HandOver", () => {
  /** Everybody at rest, but the head and the left shin turned by an angle, and the pelvis at a height. */
  const pose = (head: number, shin: number, height: number): Pose => {
    const p = newPose();
    for (let b = 0; b < p.q.length / 4; b++) p.q.set([0, 0, 0, 1], b * 4);
    p.q.set(axisAngle(1, 0, 0, head), B.head * 4);
    p.q.set(axisAngle(1, 0, 0, shin), B.calfL * 4);
    p.p.set([0, height, 0]);
    return p;
  };
  const angle = (p: Pose, b: number) => 2 * Math.atan2(p.q[b * 4], p.q[b * 4 + 3]);

  type Steady = { head: number; shin: number; height: number };
  /** From one steady movement into another (where they are at the change, and how fast): what the body does afterwards. */
  const change = (at: [Steady, Steady], speed: [Steady, Steady]) => {
    const move = (k: 0 | 1) => (t: number) => pose(at[k].head + speed[k].head * t, at[k].shin + speed[k].shin * t, at[k].height + speed[k].height * t);
    const old = move(0), next = move(1), h = new HandOver(), out = newPose();
    const row = (p: Pose) => ({ head: angle(p, B.head), shin: angle(p, B.calfL), height: p.p[1] });
    const rows = [row(old(0))];
    h.start(old(0), old(-DT), DT, next(DT), next(0), DT, 0.25);
    for (let i = 1; i <= 60; i++) {
      h.apply(next(i * DT), out, DT);
      rows.push(row(out));
    }
    const speeds = (k: keyof Steady) => rows.slice(1).map((r, i) => (r[k] - rows[i][k]) / DT);
    /** How much of the way to the new movement is left in picture `i`. */
    const left = (k: keyof Steady, i: number) => Math.abs(rows[i][k] - row(next(i * DT))[k]) / Math.abs(at[0][k] - at[1][k]);
    return { rows, speeds, left };
  };

  it("the body goes on at the speed it had, and takes up the new one little by little", () => {
    const here = { head: 0.1, shin: -0.4, height: 0.9 };
    const { speeds } = change([here, here], [{ head: 2, shin: -3, height: 0.5 }, { head: 0.4, shin: 1, height: 0 }]);
    expect(speeds("head")[0]).toBeGreaterThan(1.5);
    expect(speeds("shin")[0]).toBeLessThan(-0.5);
    expect(speeds("height")[0]).toBeGreaterThan(0.2);
    expect(speeds("head").at(-1)).toBeCloseTo(0.4, 2);
    expect(speeds("shin").at(-1)).toBeCloseTo(1, 2);
    expect(speeds("height").at(-1)).toBeCloseTo(0, 2);
  });

  it("never jumps to another pose, and ends in the new movement, the legs first", () => {
    const still = { head: 0, shin: 0, height: 0 };
    const { rows, speeds, left } = change([{ head: 0, shin: 0, height: 0.9 }, { head: -0.6, shin: -0.6, height: 0.8 }], [still, still]);
    // In one picture that would be 36 radians a second.
    expect(Math.max(...speeds("head").map(Math.abs))).toBeLessThan(5);
    expect(Math.max(...speeds("shin").map(Math.abs))).toBeLessThan(11);
    for (const k of ["head", "shin", "height"] as const) {
      const far = rows.map((_, i) => left(k, i));
      for (let i = 1; i < far.length; i++) expect(far[i], `${k}, picture ${i}: closer every time`).toBeLessThanOrEqual(far[i - 1] + 1e-6);
      expect(far.at(-1)!, k).toBeLessThan(0.01);
    }
    expect(left("shin", 8)).toBeLessThan(left("head", 8) * 0.5);
  });
});
