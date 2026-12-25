/**
 * What the user does, as the match sees it: once every tick, where the stick points and which
 * buttons are down, packed into one whole number. The list of its changes (`Tape`) is all that is
 * needed to play exactly the same match again.
 */
export const A = 1, B = 2, X = 4, SPRINT = 8;

export type Input = {
  /** The stick: x to the right of the picture, z towards the viewer (−1 … 1, in eighths). */
  x: number;
  z: number;
  /** Buttons that are down: A | B | X | SPRINT. */
  keys: number;
};

const STEPS = 8;
const notch = (v: number) => Math.max(-STEPS, Math.min(STEPS, Math.round((Number.isFinite(v) ? v : 0) * STEPS)));

export function pack(x: number, z: number, keys: number) {
  const l = Math.sqrt(x * x + z * z);
  const k = l > 1 ? 1 / l : 1; // the corners of the stick are no faster than its sides
  return (notch(x * k) + STEPS) | ((notch(z * k) + STEPS) << 5) | ((keys & 15) << 10);
}
export const unpack = (code: number): Input => ({ x: ((code & 31) - STEPS) / STEPS, z: (((code >> 5) & 31) - STEPS) / STEPS, keys: (code >> 10) & 15 });
/** Hands off. */
export const IDLE = pack(0, 0, 0);

/** Everything the user did in a match: [tick, input] at every change. */
export class Tape {
  readonly changes: [number, number][] = [];
  private last = IDLE;

  record(tick: number, code: number) {
    if (code === this.last) return;
    this.last = code;
    this.changes.push([tick, code]);
  }

  /** Reads it back tick by tick. */
  player() {
    let i = 0, now = IDLE;
    return (tick: number) => {
      while (i < this.changes.length && this.changes[i][0] <= tick) now = this.changes[i++][1];
      return now;
    };
  }
}
