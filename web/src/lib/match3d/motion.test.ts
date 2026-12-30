import { describe, expect, it } from "vitest";

import { axisAngle, B, BONE_COUNT, type Clip, Follow, HandOver, Mixer, newPose, type Pose, Skeleton } from "./motion";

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

describe("Mixer", () => {
  it("plays between the recorded frames without a jerk, also where a loop starts again", () => {
    // The head nods once a second, recorded with ten frames.
    const frames = 10, rot = new Int16Array(frames * BONE_COUNT * 4);
    for (let f = 0; f < frames; f++)
      for (let b = 0; b < BONE_COUNT; b++) rot.set(axisAngle(1, 0, 0, b === B.head ? 0.5 * Math.sin((f / frames) * Math.PI * 2) : 0).map((v) => Math.round(v * 32767)), (f * BONE_COUNT + b) * 4);
    const clip: Clip = { name: "nod", frames, duration: 1, loop: true, rot, pos: new Float32Array(frames * 3), feet: new Uint8Array(frames) };
    const m = new Mixer(), at: number[] = [];
    for (let i = 0; i <= 120; i++) {
      m.begin();
      m.add(clip, i / 60, 1);
      const { q } = m.end();
      at.push(2 * Math.atan2(q[B.head * 4], q[B.head * 4 + 3]));
    }
    const speed = at.slice(1).map((v, i) => (v - at[i]) * 60), jerk = speed.slice(1).map((v, i) => Math.abs(v - speed[i]));
    at.forEach((v, i) => expect(v).toBeCloseTo(0.5 * Math.sin((i / 60) * Math.PI * 2), 1));
    expect(Math.max(...jerk)).toBeLessThan(0.6); // straight lines between the frames: 1.1
  });
});

describe("Skeleton", () => {
  /** Only the left leg matters here: hip at 0.9 m, knee, ankle, ball of the foot. */
  const joints = Array.from({ length: BONE_COUNT }, () => [0, 0.9, 0]);
  joints[B.calfL] = [0, 0.49, 0.01];
  joints[B.footL] = [0, 0.09, 0];
  joints[B.toeL] = [0, 0.02, 0.13];
  const standing = () => {
    const p = newPose();
    p.p.set([0, 0.88, 0]);
    return p;
  };
  const leg = (s: Skeleton) => {
    const [h, k, f] = [B.thighL, B.calfL, B.footL].map((b) => s.position(b));
    const u = [h[0] - k[0], h[1] - k[1], h[2] - k[2]], v = [f[0] - k[0], f[1] - k[1], f[2] - k[2]];
    return Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / Math.hypot(...u) / Math.hypot(...v));
  };

  it("a leg that cannot reach far enough gets straight little by little, and never snaps", () => {
    let before = NaN, worst = 0;
    for (let z = 0; z <= 0.6; z += 0.01) {
      const s = new Skeleton(joints), p = standing();
      p.p[1] = 0.8;
      p.q.set(axisAngle(1, 0, 0, -0.5), B.thighL * 4);
      p.q.set(axisAngle(1, 0, 0, 1), B.calfL * 4);
      s.solve(p);
      s.reach(p, "L", [0, 0.09, z]);
      const now = leg(s);
      if (!Number.isNaN(before)) worst = Math.max(worst, Math.abs(now - before));
      before = now;
    }
    expect(worst).toBeLessThan(0.2);
    expect(before).toBeLessThan(Math.PI - 0.1);
  });

  it("when the body has moved on, he rolls up onto the ball of the foot, which stays where it is", () => {
    const s = new Skeleton(joints), p = standing();
    s.solve(p);
    const ankle: [number, number, number] = [0, 0.07, -0.42]; // left behind by 42 cm
    const angle = s.rollUp(p, "L", ankle, 0, 0.75);
    s.reach(p, "L", ankle);
    expect(angle).toBeGreaterThan(0.2);
    expect(angle).toBeLessThanOrEqual(0.75);
    expect(s.position(B.footL)[1]).toBeGreaterThan(0.09); // the heel is up
    expect(s.ballOfFoot("L")[1]).toBeCloseTo(0, 1);
    expect(s.ballOfFoot("L")[2]).toBeCloseTo(-0.29, 1);
    // Close enough: the foot stays flat.
    const q = standing();
    q.p[1] = 0.84;
    s.solve(q);
    expect(s.rollUp(q, "L", [0, 0.09, 0.02], 0, 0.75)).toBe(0);
  });
});
