/**
 * How the ball travels: the hardness of a pass, the arc of a cross, where a loose ball will be, and
 * the posts and the bar. The physics itself (`stepBall`) is shared with the matches that are shown.
 */
import { BALL_PHYSICS, stepBall, type Ball, type Vec } from "../match3d/director";
import type { Pitch } from "../match3d/pitch";
import { len } from "./maths";

/** One step of the match (seconds). Always the same, so that a match can be repeated exactly. */
export const TICK = 1 / 60;

/** A ball struck along the grass at 34 m/s, tick by tick until it stops: its speed and the metres covered. */
const SPEED: number[] = [], WAY: number[] = [];
for (let v = 34, s = 0; v > 0.05; ) {
  SPEED.push(v);
  WAY.push(s);
  v = Math.max(0, v - (BALL_PHYSICS.rollFriction + BALL_PHYSICS.rollDrag * v) * TICK);
  s += v * TICK;
}

/** The kick that sends the ball `d` metres along the grass so that it still rolls at `arrive` m/s there. */
export function rolling(d: number, arrive: number): { speed: number; time: number } {
  // Every rolling ball slows down in the same way: a slower kick is simply a later part of the list.
  let end = 0;
  while (end < SPEED.length - 1 && SPEED[end] > arrive) end++;
  const from = WAY[end] - d;
  if (from <= 0) return { speed: SPEED[0], time: end * TICK };
  let lo = 0, hi = end;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (WAY[mid] <= from) lo = mid;
    else hi = mid - 1;
  }
  return { speed: SPEED[lo], time: (end - lo) * TICK };
}

/** How fast a pass along the grass should still be when it arrives: short ones soft, long ones firm. */
export const arrival = (d: number) => (d < 6 ? 5 : d > 16 ? 8.5 : 5 + (d - 6) * 0.35);

/** The kick that sends the ball through the air from where it is to a point `t` seconds away. */
export function flight(b: Ball, to: Vec, y: number, t: number): { vel: Vec; vy: number } {
  const c = 1 + BALL_PHYSICS.airDrag * t * 0.5;
  return {
    vel: { x: ((to.x - b.pos.x) / t) * c, z: ((to.z - b.pos.z) / t) * c },
    vy: ((y - b.y + 0.5 * BALL_PHYSICS.gravity * t * t) / t) * c,
  };
}

/** The same kick, corrected until the ball really is at that height and place then: `flight` is a little high over long distances, and knows nothing of a ball that bends (`curl`). */
export function flightTo(b: Ball, to: Vec, y: number, t: number, pitch: Pitch, curl = 0): { vel: Vec; vy: number } {
  const f = flight(b, to, y, t), n = Math.round(t / TICK);
  for (let i = 0; i < (curl ? 4 : 2); i++) {
    const q: Ball = { ...b, pos: { ...b.pos }, vel: { ...f.vel }, vy: f.vy, owner: null, held: false, shot: curl !== 0, curl };
    for (let k = 0; k < n; k++) stepBall(q, TICK, pitch);
    f.vel = { x: f.vel.x + (to.x - q.pos.x) / t, z: f.vel.z + (to.z - q.pos.z) / t };
    f.vy += (y - q.y) / t;
  }
  return f;
}

/** Where the ball will be a moment (`t` seconds, well under one) from now. */
export function soon(b: Ball, t: number): Vec {
  const v = len(b.vel.x, b.vel.z), slow = b.y > 0.2 || b.held ? 0 : BALL_PHYSICS.rollFriction + BALL_PHYSICS.rollDrag * v;
  const k = v < 1e-3 ? 0 : slow * t < v ? t - (slow * t * t) / (2 * v) : v / (2 * slow);
  return { x: b.pos.x + b.vel.x * k, z: b.pos.z + b.vel.z * k };
}

export type Point = { t: number; x: number; z: number; y: number; v: number };

/** Where the ball will be over the next seconds if nobody touches it. */
export function predict(ball: Ball, seconds: number, pitch: Pitch): Point[] {
  const b: Ball = { ...ball, pos: { ...ball.pos }, vel: { ...ball.vel }, owner: null, held: false };
  const path: Point[] = [];
  for (let i = 0, n = Math.ceil(seconds * 30); i <= n; i++) {
    path.push({ t: i / 30, x: b.pos.x, z: b.pos.z, y: b.y, v: len(b.vel.x, b.vel.z) });
    stepBall(b, 1 / 30, pitch);
  }
  return path;
}

/** Radius of the posts and the bar plus the ball's own: how near its centre can come. */
const WOOD = 0.06 + 0.11;

/** Moves the ball on by one tick. Says when it hit a post or the bar, or came off the boards. */
export function roll(b: Ball, pitch: Pitch): "wood" | "wall" | null {
  const x0 = b.pos.x, z0 = b.pos.z, y0 = b.y, wasIn = b.netted, L = pitch.halfLength, G = pitch.goalHalf, H = pitch.goalHeight;
  const wall = stepBall(b, TICK, pitch) ? "wall" : null;
  if (b.held || wasIn || Math.abs(b.pos.x) < L - 0.6 || Math.abs(x0) > L + 0.4 || Math.abs(b.pos.z) > G + 1.2) return wall;
  const gx = b.pos.x > 0 ? L : -L;
  // A few points along this tick's way: fast balls cover half a metre.
  for (let i = 1; i <= 4; i++) {
    const k = i / 4, x = x0 + (b.pos.x - x0) * k, z = z0 + (b.pos.z - z0) * k, y = y0 + (b.y - y0) * k;
    const pz = z > 0 ? G + 0.06 : -G - 0.06;
    let nx = x - gx, nz = z - pz, ny = 0, d = len(nx, nz);
    if (!(d < WOOD && y < H + 0.17)) {
      // The bar.
      nz = 0;
      ny = y - (H + 0.06);
      d = len(nx, ny);
      if (!(d < WOOD && Math.abs(z) < G + 0.12)) continue;
    }
    d = d || 1e-6;
    nx /= d;
    ny /= d;
    nz /= d;
    const into = b.vel.x * nx + b.vy * ny + b.vel.z * nz;
    if (into >= 0) continue; // already on its way out
    const back = 1.62 * into; // it comes back with 62 % of that speed
    b.vel.x -= back * nx;
    b.vel.z -= back * nz;
    b.vy -= back * ny;
    b.pos.x = x + nx * 0.03;
    b.pos.z = z + nz * 0.03;
    b.y = Math.max(0.11, y + ny * 0.03);
    b.netted = false;
    return "wood";
  }
  return wall;
}
