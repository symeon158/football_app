/**
 * Motion library for the 3D footballers: plays, blends and mirrors motion-capture clips on the
 * game's 22-bone skeleton, and corrects poses with inverse kinematics (feet that stay planted, a
 * foot that really meets the ball, a head that follows it). No rendering here, so it is unit-tested.
 *
 * Model space: x = the player's left, y = up, z = forward, metres. In the rest pose every bone's
 * axes match the model's, so a rotation always means "turned this much from standing".
 */

export const BONES = [
  "pelvis", "spine", "spine1", "chest", "neck", "head",
  "clavL", "armL", "foreL", "handL",
  "clavR", "armR", "foreR", "handR",
  "thighL", "calfL", "footL", "toeL",
  "thighR", "calfR", "footR", "toeR",
] as const;
export type BoneName = (typeof BONES)[number];
export const BONE_COUNT = BONES.length;
export const PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20];
export const B = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;
/** The same bone on the other side of the body. */
const OPPOSITE = BONES.map((b) => B[(/L$/.test(b) ? b.replace(/L$/, "R") : /R$/.test(b) ? b.replace(/R$/, "L") : b) as BoneName]);

export type Clip = {
  name: string;
  frames: number;
  duration: number;
  loop: boolean;
  /** Rotations: frames × bones × 4, as 16-bit fractions. */
  rot: Int16Array;
  /** Pelvis position per frame (metres). */
  pos: Float32Array;
  /** Which feet carry weight in each frame: 1 = left, 2 = right, 3 = both. */
  feet: Uint8Array;
  /** Walking and running loops (they start as the left foot lands): */
  speed?: number;
  /** Ground covered in one full stride (left + right step). */
  stride?: number;
  cycles?: number;
  /** Direction of travel, radians from straight ahead (+ = to the left). */
  heading?: number;
  /** Kicks, headers, saves: the second the ball is met. */
  contact?: number;
};

/** A pose: one rotation per bone (relative to its parent) and the pelvis position. */
export type Pose = { q: Float32Array; p: Float32Array };
export const newPose = (): Pose => {
  const p = { q: new Float32Array(BONE_COUNT * 4), p: new Float32Array(3) };
  for (let i = 0; i < BONE_COUNT; i++) p.q[i * 4 + 3] = 1;
  return p;
};
export function copyPose(from: Pose, to: Pose) {
  to.q.set(from.q);
  to.p.set(from.p);
}

/** Which feet are planted at a time in a clip (1 = left, 2 = right; mirrored clips swap them). */
export function feetIn(clip: Clip, t: number, mirror = false) {
  const f = t / clip.duration;
  const i = clip.loop ? Math.floor((f - Math.floor(f)) * clip.frames) % clip.frames : Math.round(Math.max(0, Math.min(1, f)) * (clip.frames - 1));
  const b = clip.feet[i];
  return mirror ? ((b & 1) << 1) | (b >> 1) : b;
}

/** Mixes any number of weighted clips: `begin`, `add` each, `end`. */
export class Mixer {
  private total = 0;
  constructor(readonly out: Pose = newPose()) {}

  begin() {
    this.out.q.fill(0);
    this.out.p.fill(0);
    this.total = 0;
  }

  /** Adds a clip at time `t` (seconds; loops wrap, others hold their ends) with weight `w`. */
  add(clip: Clip, t: number, w: number, mirror = false) {
    if (w <= 1e-4) return;
    const n = clip.frames;
    let f = t / clip.duration;
    let a: number, b: number;
    if (clip.loop) {
      f = (f - Math.floor(f)) * n;
      a = Math.min(n - 1, Math.floor(f));
      b = (a + 1) % n;
    } else {
      f = Math.max(0, Math.min(1, f)) * (n - 1);
      a = Math.min(n - 1, Math.floor(f));
      b = Math.min(n - 1, a + 1);
    }
    f -= Math.floor(f);
    const { q, p } = this.out;
    const r = clip.rot;
    const wa = ((1 - f) * w) / 32767, wb = (f * w) / 32767;
    for (let k = 0; k < BONE_COUNT; k++) {
      const s = mirror ? OPPOSITE[k] : k;
      const i = (a * BONE_COUNT + s) * 4, j = (b * BONE_COUNT + s) * 4;
      const x = r[i] * wa + r[j] * wb;
      let y = r[i + 1] * wa + r[j + 1] * wb, z = r[i + 2] * wa + r[j + 2] * wb;
      const v = r[i + 3] * wa + r[j + 3] * wb;
      if (mirror) {
        y = -y;
        z = -z;
      }
      const o = k * 4;
      const sign = q[o] * x + q[o + 1] * y + q[o + 2] * z + q[o + 3] * v < 0 ? -1 : 1;
      q[o] += x * sign;
      q[o + 1] += y * sign;
      q[o + 2] += z * sign;
      q[o + 3] += v * sign;
    }
    const px = clip.pos[a * 3] * (1 - f) + clip.pos[b * 3] * f;
    p[0] += (mirror ? -px : px) * w;
    p[1] += (clip.pos[a * 3 + 1] * (1 - f) + clip.pos[b * 3 + 1] * f) * w;
    p[2] += (clip.pos[a * 3 + 2] * (1 - f) + clip.pos[b * 3 + 2] * f) * w;
    this.total += w;
  }

  end(): Pose {
    normalise(this.out);
    if (this.total > 0) for (let k = 0; k < 3; k++) this.out.p[k] /= this.total;
    return this.out;
  }
}

export function normalise(pose: Pose) {
  const { q } = pose;
  for (let o = 0; o < q.length; o += 4) {
    const l = Math.hypot(q[o], q[o + 1], q[o + 2], q[o + 3]);
    if (l < 1e-6) {
      q[o] = q[o + 1] = q[o + 2] = 0;
      q[o + 3] = 1;
    } else for (let k = 0; k < 4; k++) q[o + k] /= l;
  }
}

/** out = a → b by `t` (0…1), bone by bone; `mask` scales it per bone. */
export function blendPose(a: Pose, b: Pose, t: number, out: Pose, mask?: Float32Array) {
  for (let k = 0; k < BONE_COUNT; k++) {
    const w = mask ? t * mask[k] : t;
    const o = k * 4;
    const s = a.q[o] * b.q[o] + a.q[o + 1] * b.q[o + 1] + a.q[o + 2] * b.q[o + 2] + a.q[o + 3] * b.q[o + 3] < 0 ? -1 : 1;
    for (let j = 0; j < 4; j++) out.q[o + j] = a.q[o + j] * (1 - w) + b.q[o + j] * w * s;
  }
  const w = mask ? t * mask[0] : t;
  for (let k = 0; k < 3; k++) out.p[k] = a.p[k] * (1 - w) + b.p[k] * w;
  normalise(out);
}

/* ------------------------------------------------------------ rotations */

type Quat = [number, number, number, number];
type Vec3 = [number, number, number];

export function mul(a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number, out: { [i: number]: number }, oo: number) {
  const ax = a[ao], ay = a[ao + 1], az = a[ao + 2], aw = a[ao + 3], bx = b[bo], by = b[bo + 1], bz = b[bo + 2], bw = b[bo + 3];
  out[oo] = aw * bx + ax * bw + ay * bz - az * by;
  out[oo + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[oo + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[oo + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
export function rotate(q: ArrayLike<number>, o: number, v: ArrayLike<number>, vo: number, out: { [i: number]: number }, oo: number) {
  const x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3], vx = v[vo], vy = v[vo + 1], vz = v[vo + 2];
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  out[oo] = vx + w * tx + y * tz - z * ty;
  out[oo + 1] = vy + w * ty + z * tx - x * tz;
  out[oo + 2] = vz + w * tz + x * ty - y * tx;
}
export const axisAngle = (x: number, y: number, z: number, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};
/** Shortest turn from one direction to another (unit vectors). */
function fromTo(a: Vec3, b: Vec3): Quat {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (d < -0.99999) return [0, 1, 0, 0];
  const q: Quat = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + d];
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/* ------------------------------------------------------------- skeleton */

/** The skeleton's joints, and the pose worked out to positions ("forward kinematics"). */
export class Skeleton {
  /** Joint offsets from their parents. */
  readonly offset = new Float32Array(BONE_COUNT * 3);
  /** Rotation and position of every bone in model space, after `solve`. */
  readonly wq = new Float32Array(BONE_COUNT * 4);
  readonly wp = new Float32Array(BONE_COUNT * 3);
  readonly ankle: number;

  constructor(readonly joints: number[][]) {
    joints.forEach((j, i) => {
      for (let k = 0; k < 3; k++) this.offset[i * 3 + k] = PARENT[i] < 0 ? j[k] : j[k] - joints[PARENT[i]][k];
    });
    this.ankle = joints[B.footL][1];
  }

  solve(pose: Pose, from = 0) {
    const { wq, wp, offset } = this;
    for (let i = from; i < BONE_COUNT; i++) {
      const k = PARENT[i];
      if (k < 0) {
        wq.set(pose.q.subarray(0, 4), 0);
        wp.set(pose.p, 0);
        continue;
      }
      mul(wq, k * 4, pose.q, i * 4, wq, i * 4);
      rotate(wq, k * 4, offset, i * 3, wp, i * 3);
      for (let j = 0; j < 3; j++) wp[i * 3 + j] += wp[k * 3 + j];
    }
  }

  position(bone: number): Vec3 {
    return [this.wp[bone * 3], this.wp[bone * 3 + 1], this.wp[bone * 3 + 2]];
  }

  /** The ball of the foot (where a foot carries its weight, and what kicks the ball). */
  ballOfFoot(side: "L" | "R"): Vec3 {
    return this.position(side === "L" ? B.toeL : B.toeR);
  }

  /** Turns a bone by a rotation given in model space (children follow). Call `solve` afterwards. */
  turn(pose: Pose, bone: number, by: Quat) {
    // local' = parent⁻¹ · by · parent · local
    const k = PARENT[bone];
    const o = bone * 4;
    if (k < 0) {
      const r = [0, 0, 0, 1];
      mul(by, 0, pose.q, o, r, 0);
      pose.q.set(r, o);
      return;
    }
    const inv = [-this.wq[k * 4], -this.wq[k * 4 + 1], -this.wq[k * 4 + 2], this.wq[k * 4 + 3]];
    const t = [0, 0, 0, 1], u = [0, 0, 0, 1];
    mul(inv, 0, by, 0, t, 0);
    mul(t, 0, this.wq, k * 4, u, 0);
    mul(u, 0, pose.q, o, t, 0);
    pose.q.set(t, o);
  }

  /**
   * Bends a leg so that the ankle reaches `target` (as far as the leg allows). The foot keeps the
   * direction it was pointing in. `pose` must be solved; it is solved again afterwards.
   */
  reach(pose: Pose, side: "L" | "R", target: Vec3) {
    this.bend(pose, side === "L" ? B.thighL : B.thighR, target);
  }

  /** The same for a hand: the arm bends (or stretches) until the wrist is there. */
  grasp(pose: Pose, side: "L" | "R", target: Vec3) {
    this.bend(pose, side === "L" ? B.armL : B.armR, target);
  }

  private bend(pose: Pose, hip: number, target: Vec3) {
    const knee = hip + 1, foot = hip + 2;
    const A = this.position(hip), K = this.position(knee), F = this.position(foot);
    const keep: Quat = [this.wq[foot * 4], this.wq[foot * 4 + 1], this.wq[foot * 4 + 2], this.wq[foot * 4 + 3]];
    const a = Math.hypot(K[0] - A[0], K[1] - A[1], K[2] - A[2]), b = Math.hypot(F[0] - K[0], F[1] - K[1], F[2] - K[2]);
    const want = Math.hypot(target[0] - A[0], target[1] - A[1], target[2] - A[2]);
    const d = Math.max(Math.abs(a - b) + 0.02, Math.min((a + b) * 0.998, want));
    // Knee: open or close it until the hip–ankle distance is right.
    const u = unit([A[0] - K[0], A[1] - K[1], A[2] - K[2]]), v = unit([F[0] - K[0], F[1] - K[1], F[2] - K[2]]);
    let axis: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...axis) < 1e-3) {
      const side3 = [0, 0, 0];
      rotate(this.wq, hip * 4, [-1, 0, 0], 0, side3, 0); // a straight leg bends about its own side axis
      axis = side3 as Vec3;
    }
    axis = unit(axis);
    const now = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])));
    const need = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b))));
    this.turn(pose, knee, axisAngle(axis[0], axis[1], axis[2], need - now));
    this.solve(pose, hip);
    // Hip: aim the leg at the target.
    const F2 = this.position(foot);
    const from = unit([F2[0] - A[0], F2[1] - A[1], F2[2] - A[2]]), to = unit([target[0] - A[0], target[1] - A[1], target[2] - A[2]]);
    this.turn(pose, hip, fromTo(from, to));
    this.solve(pose, hip);
    // Foot: pointing where it was.
    const c = knee * 4, r = [0, 0, 0, 1];
    mul([-this.wq[c], -this.wq[c + 1], -this.wq[c + 2], this.wq[c + 3]], 0, keep, 0, r, 0);
    pose.q.set(r, foot * 4);
    this.solve(pose, hip);
  }
}
