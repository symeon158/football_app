/**
 * Arithmetic for the match played by hand. A match must come out exactly the same wherever it is
 * run again (any browser, or the server checking a result), so it uses only operations that every
 * JavaScript engine rounds the same way: + − × ÷, √ and whole numbers. Math.sin and friends are
 * not among them, hence the versions below (accurate to about a ten-millionth).
 */
import type { Vec } from "../match3d/director";

export const PI = 3.141592653589793;
const TAU = 6.283185307179586;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const len = (x: number, z: number) => Math.sqrt(x * x + z * z);
export const dist = (a: Vec, b: Vec) => len(a.x - b.x, a.z - b.z);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const unit = (x: number, z: number): Vec => {
  const l = len(x, z);
  return l > 1e-6 ? { x: x / l, z: z / l } : { x: 1, z: 0 };
};

/** Brings an angle into −π … π. */
export const wrap = (a: number) => a - TAU * Math.floor((a + PI) / TAU);

export function sin(a: number) {
  let x = wrap(a);
  if (x > PI / 2) x = PI - x;
  else if (x < -PI / 2) x = -PI - x;
  const q = x * x;
  return x * (1 + q * (-1 / 6 + q * (1 / 120 + q * (-1 / 5040 + q * (1 / 362880 - q / 39916800)))));
}
export const cos = (a: number) => sin(a + PI / 2);

/** atan for 0 … 1. */
function atan01(t: number) {
  const far = t > 0.41421356;
  const x = far ? (t - 1) / (t + 1) : t, q = x * x;
  const s = x * (1 + q * (-1 / 3 + q * (1 / 5 + q * (-1 / 7 + q * (1 / 9 + q * (-1 / 11 + q * (1 / 13 - q / 15)))))));
  return far ? PI / 4 + s : s;
}
export function atan2(y: number, x: number) {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ax + ay < 1e-12) return 0;
  let a = ay <= ax ? atan01(ay / ax) : PI / 2 - atan01(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

/** The way a player faces is an angle about the vertical axis: 0 looks along +x, π/2 along −z. */
export const facingOf = (x: number, z: number) => atan2(-z, x);
export const ahead = (facing: number): Vec => ({ x: cos(facing), z: -sin(facing) });

/** The match's own dice: the same seed always gives the same throws. */
export class Dice {
  private a: number;
  constructor(seed: number) {
    this.a = seed >>> 0;
  }
  /** 0 … 1 */
  next() {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Around 0 with a spread of 1, never beyond 3: mostly small errors, now and then a large one. */
  error() {
    return (this.next() + this.next() + this.next() - 1.5) * 2;
  }
}
