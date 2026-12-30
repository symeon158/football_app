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

  /**
   * Adds a clip at time `t` (seconds; loops wrap, others hold their ends) with weight `w`. Between
   * two recorded frames it follows a curve through its neighbours: with straight lines every joint
   * would change its speed with a tiny jerk, thirty times a second.
   */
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
    const before = a > 0 ? a - 1 : clip.loop ? n - 1 : 0, after = b < n - 1 ? b + 1 : clip.loop ? 0 : n - 1;
    const f2 = f * f, f3 = f2 * f;
    const c0 = (-f3 + 2 * f2 - f) / 2, c1 = (3 * f3 - 5 * f2 + 2) / 2, c2 = (-3 * f3 + 4 * f2 + f) / 2, c3 = (f3 - f2) / 2;
    const { q, p } = this.out;
    const r = clip.rot, u = w / 32767;
    const w0 = c0 * u, wa = c1 * u, wb = c2 * u, w3 = c3 * u;
    for (let k = 0; k < BONE_COUNT; k++) {
      const s = mirror ? OPPOSITE[k] : k;
      const h = (before * BONE_COUNT + s) * 4, i = (a * BONE_COUNT + s) * 4, j = (b * BONE_COUNT + s) * 4, l = (after * BONE_COUNT + s) * 4;
      const x = r[h] * w0 + r[i] * wa + r[j] * wb + r[l] * w3;
      let y = r[h + 1] * w0 + r[i + 1] * wa + r[j + 1] * wb + r[l + 1] * w3, z = r[h + 2] * w0 + r[i + 2] * wa + r[j + 2] * wb + r[l + 2] * w3;
      const v = r[h + 3] * w0 + r[i + 3] * wa + r[j + 3] * wb + r[l + 3] * w3;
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
    for (let k = 0; k < 3; k++) {
      const at = clip.pos[before * 3 + k] * c0 + clip.pos[a * 3 + k] * c1 + clip.pos[b * 3 + k] * c2 + clip.pos[after * 3 + k] * c3;
      p[k] += (k === 0 && mirror ? -at : at) * w;
    }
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

/** The turn a rotation stands for: its axis times its angle (radians), the short way round. */
function turnOf(x: number, y: number, z: number, w: number, k: number, out: Float32Array, o: number) {
  const l = Math.hypot(x, y, z), f = l < 1e-7 ? 2 * k : (2 * Math.atan2(w < 0 ? -l : l, Math.abs(w)) * k) / l;
  out[o] = x * f;
  out[o + 1] = y * f;
  out[o + 2] = z * f;
}

/* ------------------------------------------------------------- momentum */

/** A value that follows another one the way a body does: it takes a moment to get going, and comes to rest without a jolt. */
export class Follow {
  speed = 0;
  constructor(public at = 0) {}
  /** `rate`: how briskly (about 4 / rate seconds to get there). */
  to(goal: number, rate: number, dt: number) {
    const off = this.at - goal, pull = this.speed + off * rate, e = Math.exp(-rate * dt);
    this.at = goal + (off + pull * dt) * e;
    this.speed = (this.speed - pull * rate * dt) * e;
    return this.at;
  }
  set(at: number) {
    this.at = at;
    this.speed = 0;
  }
}

/**
 * From one movement to the next without losing momentum. At the change it notes how far every joint
 * is from where the new movement has it and how much faster it is turning; both then die away like
 * a well-damped spring. So no arm or leg stops dead, and none jumps. The legs settle first: they
 * have to be under the body again.
 */
export class HandOver {
  private readonly off = new Float32Array(BONE_COUNT * 3 + 3); // the last three: the pelvis (metres)
  private readonly speed = new Float32Array(BONE_COUNT * 3 + 3);
  private rate = 1;
  private on = false;

  /**
   * `now` and `before`: the last two poses on the screen, `gap` seconds apart. `to` and `was`: the
   * new movement in this picture and `dt` seconds earlier. It settles within about `seconds`.
   */
  start(now: Pose, before: Pose, gap: number, to: Pose, was: Pose, dt: number, seconds: number) {
    const { off, speed } = this, a = [0, 0, 0, 1], v = SPARE;
    const between = (p: Pose, q: Pose, o: number, k: number, out: Float32Array, at: number) => {
      INVERSE[0] = -q.q[o]; INVERSE[1] = -q.q[o + 1]; INVERSE[2] = -q.q[o + 2]; INVERSE[3] = q.q[o + 3];
      mul(p.q, o, INVERSE, 0, a, 0);
      turnOf(a[0], a[1], a[2], a[3], k, out, at);
    };
    const own = gap > 1e-4 ? 1 / gap : 0, next = dt > 1e-4 ? 1 / dt : 0;
    for (let b = 0; b < BONE_COUNT; b++) {
      const o = b * 4, i = b * 3;
      between(now, was, o, 1, off, i);
      between(now, before, o, own, speed, i);
      between(to, was, o, next, v, 0);
      for (let k = 0; k < 3; k++) speed[i + k] -= v[k];
      limit(speed, i, 9);
    }
    const i = BONE_COUNT * 3;
    for (let k = 0; k < 3; k++) {
      off[i + k] = now.p[k] - was.p[k];
      speed[i + k] = (now.p[k] - before.p[k]) * own - (to.p[k] - was.p[k]) * next;
    }
    limit(speed, i, 1.6);
    this.rate = 4.4 / Math.max(0.04, seconds);
    this.on = true;
  }

  stop() {
    this.on = false;
  }

  /** `dt` seconds pass; `out` = the new movement with what is left of the old one on top. */
  apply(to: Pose, out: Pose, dt: number) {
    copyPose(to, out);
    if (!this.on) return;
    const { off, speed } = this, slow = Math.exp(-this.rate * dt), fast = Math.exp(-this.rate * LEGS * dt);
    let left = 0;
    for (let i = 0; i < off.length; i++) {
      const leg = i >= B.thighL * 3, rate = leg ? this.rate * LEGS : this.rate, e = leg ? fast : slow; // (the pelvis goes with the legs)
      const pull = speed[i] + off[i] * rate;
      off[i] = (off[i] + pull * dt) * e;
      speed[i] = (speed[i] - pull * rate * dt) * e;
      left = Math.max(left, Math.abs(off[i]), Math.abs(speed[i]) * 0.1);
    }
    if (left < 2e-3) this.on = false;
    const t = [0, 0, 0, 1];
    for (let b = 0; b < BONE_COUNT; b++) {
      const x = off[b * 3], y = off[b * 3 + 1], z = off[b * 3 + 2], angle = Math.hypot(x, y, z);
      if (angle < 1e-5) continue;
      const s = Math.sin(angle / 2) / angle;
      t[0] = x * s; t[1] = y * s; t[2] = z * s; t[3] = Math.cos(angle / 2);
      mul(t, 0, to.q, b * 4, out.q, b * 4);
    }
    for (let k = 0; k < 3; k++) out.p[k] += off[BONE_COUNT * 3 + k];
  }
}
/** How much sooner than the upper body. */
const LEGS = 2.2;
const SPARE = new Float32Array(3), INVERSE = new Float32Array(4);
function limit(v: Float32Array, o: number, most: number) {
  const l = Math.hypot(v[o], v[o + 1], v[o + 2]);
  if (l > most) for (let k = 0; k < 3; k++) v[o + k] *= most / l;
}

/* ------------------------------------------------------------- skeleton */

/**
 * How much longer a leg gets when it should get longer by `more` and has `room` until it is nearly
 * straight. The last bit comes slower and slower: close to straight, a centimetre at the foot is
 * many degrees at the knee, and the leg would snap.
 */
function stretched(more: number, room: number) {
  if (room < 1e-4) return 0;
  const k = more / room;
  return more / Math.cbrt(1 + k * k * k);
}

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

  /** Works out the bones from number `from` on. (`mul` and `rotate` written out in full: this is done for thousands of bones a picture.) */
  solve(pose: Pose, from = 0) {
    const { wq, wp, offset } = this, { q, p } = pose;
    if (from === 0) {
      for (let k = 0; k < 4; k++) wq[k] = q[k];
      for (let k = 0; k < 3; k++) wp[k] = p[k];
    }
    for (let i = Math.max(1, from); i < BONE_COUNT; i++) {
      const k = PARENT[i] * 4, o = i * 4, m = PARENT[i] * 3, n = i * 3;
      const ax = wq[k], ay = wq[k + 1], az = wq[k + 2], aw = wq[k + 3], bx = q[o], by = q[o + 1], bz = q[o + 2], bw = q[o + 3];
      wq[o] = aw * bx + ax * bw + ay * bz - az * by;
      wq[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
      wq[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
      wq[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
      const x = offset[n], y = offset[n + 1], z = offset[n + 2];
      const tx = 2 * (ay * z - az * y), ty = 2 * (az * x - ax * z), tz = 2 * (ax * y - ay * x);
      wp[n] = wp[m] + x + aw * tx + ay * tz - az * ty;
      wp[n + 1] = wp[m + 1] + y + aw * ty + az * tx - ax * tz;
      wp[n + 2] = wp[m + 2] + z + aw * tz + ax * ty - ay * tx;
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

  /**
   * The body has moved on and the leg is getting too short for a foot that still stands: he rolls up
   * onto the ball of the foot, which stays where it is. Changes `ankle` to where it is then, and
   * returns how far he is up (radians): at least `least`, and `most` if the leg needs it.
   */
  rollUp(pose: Pose, side: "L" | "R", ankle: Vec3, least: number, most: number) {
    const hip = side === "L" ? B.thighL : B.thighR, foot = hip + 2, h = this.position(hip), a = this.position(foot), t = this.position(foot + 1);
    const o = this.offset, k = (hip + 1) * 3, m = foot * 3;
    const reach = 0.97 * (Math.hypot(o[k], o[k + 1], o[k + 2]) + Math.hypot(o[m], o[m + 1], o[m + 2]));
    // From the ball of the foot to the ankle; the axis runs through the ball, across the foot.
    let y = a[1] - t[1], back = Math.hypot(a[0] - t[0], a[2] - t[2]);
    if (back < 0.03) return 0;
    const fx = (t[0] - a[0]) / back, fz = (t[2] - a[2]) / back;
    const bx = ankle[0] + fx * back, by = ankle[1] - y, bz = ankle[2] + fz * back; // the ball, once the foot is in place
    let angle = least;
    if (least > 0) {
      const c = Math.cos(least), s = Math.sin(least), was = back;
      back = was * c - y * s;
      y = y * c + was * s;
    }
    for (let i = 0; most > least && i < 3; i++) {
      const ux = h[0] - (bx - fx * back), uy = h[1] - (by + y), uz = h[2] - (bz - fz * back), far = Math.hypot(ux, uy, uz);
      if (far <= reach && i === 0) break;
      // Turning on: the ankle goes up by `back` and forward by `y` for every radian.
      const gain = (back * uy + y * (fx * ux + fz * uz)) / far;
      if (gain < 0.02) break;
      const more = Math.max(least - angle, Math.min(most - angle, (far - reach) / gain)), c = Math.cos(more), s = Math.sin(more), was = back;
      angle += more;
      back = was * c - y * s;
      y = y * c + was * s;
    }
    if (angle < 1e-3) return 0;
    this.turn(pose, foot, axisAngle(fz, 0, -fx, angle));
    this.solve(pose, foot);
    this.turn(pose, foot + 1, axisAngle(fz, 0, -fx, -angle)); // the toes stay flat on the grass
    this.solve(pose, foot);
    ankle[0] = bx - fx * back;
    ankle[1] = by + y;
    ankle[2] = bz - fz * back;
    return angle;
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
    const has = Math.hypot(F[0] - A[0], F[1] - A[1], F[2] - A[2]);
    const d = Math.max(Math.abs(a - b) + 0.02, want > has ? has + stretched(want - has, (a + b) * 0.985 - has) : want);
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
