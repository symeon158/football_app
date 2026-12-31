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

/** Nobody is there: the computer plays this user's man until they are back. (No stick can point like that, so it is never pressed by accident.) */
export const GONE = 0;

/** Everything the user did in a match: [tick, input] at every change, and how many ticks have been played. */
export class Tape {
  readonly changes: [number, number][] = [];
  ticks = 0;
  private last = IDLE;
  private written = "";

  /** The input of one tick; called for every tick, in order. */
  record(tick: number, code: number) {
    this.ticks = tick + 1;
    if (code === this.last) return;
    this.last = code;
    this.written += `${this.written && ","}${(tick - (this.changes.at(-1)?.[0] ?? 0)).toString(36)}.${code.toString(36)}`;
    this.changes.push([tick, code]);
  }

  /** For storing and sending: the number of ticks; then for every change the ticks since the last one and the input (base 36). */
  toString() {
    return `${this.ticks.toString(36)};${this.written}`;
  }

  /** Reads such a text back; null if it is not one, or holds something no stick and no button can do. `gone`: this user may have been away for a while. */
  static from(text: string, gone = false): Tape | null {
    const [length, list, more] = text.split(";"), ticks = parseInt(length, 36), tape = new Tape();
    let tick = 0;
    if (list === undefined || more !== undefined) return null;
    for (const change of list ? list.split(",") : []) {
      const [gap, code] = change.split(".").map((v) => parseInt(v, 36)), { x, z } = unpack(code);
      if (!(gap >= 0) || !(code >= 0 && code < 1 << 14) || !(x * x + z * z < 1.3 || (gone && code === GONE))) return null;
      tape.record((tick += gap), code);
    }
    if (!(ticks >= tape.ticks)) return null;
    tape.ticks = ticks;
    return tape;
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
