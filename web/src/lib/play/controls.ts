/**
 * What the user does, as the match sees it: once every tick, where the stick points, which buttons
 * are down, how the thumb left one of them, and what a finger did on the pitch itself, packed into
 * one whole number. The list of its changes (`Tape`) is all that is needed to play exactly the same
 * match again.
 *
 *            with the ball          without it
 *   A        shoot                  slide
 *   B        pass                   switch to another player
 *   Y        through ball           a second defender goes in, too
 *   X        skill move             tackle
 *   SPRINT   sprint                 sprint, and go for the man on the ball when he is near
 */
import type { Vec } from "../match3d/director";

export const A = 1, B = 2, X = 4, SPRINT = 8, Y = 16;
const BUTTONS = 31;

/** The way a thumb leaves a button (or what is held with it on a keyboard): another kind of the same kick. */
export const UP = 1, DOWN = 2, LEFT = 3, RIGHT = 4;

/** A finger on a player (`who`: his index, −1 = on the grass), or on the grass in front of him; for the second time in a row. */
export type Tap = { who: number; ahead: boolean; twice: boolean };
/** A finger drawn towards the goal: where between the posts (−1 … 1 along z), and how fast (0 … 1). */
export type Swipe = { aim: number; power: number };

export type Input = {
  /** The stick: x to the right of the picture, z towards the viewer (−1 … 1, in eighths). */
  x: number;
  z: number;
  /** Buttons that are down: A | B | X | Y | SPRINT. */
  keys: number;
  /** UP, DOWN, LEFT, RIGHT, or 0. */
  flick: number;
  tap: Tap | null;
  swipe: Swipe | null;
  /** A finger drawn anywhere else: which way. */
  sweep: Vec | null;
};

/** Where things are in the number: ten bits for the stick, five buttons, the flick, and what a finger did (two bits for the kind, ten for the rest). */
const KEYS = 10, FLICK = 15, KIND = 18, REST = 20, ALL = 30;
const TAP = 1, SWIPE = 2, SWEEP = 3;
const STEPS = 8, FINE = 15, NOBODY = 31;
const notch = (v: number) => Math.max(-STEPS, Math.min(STEPS, Math.round((Number.isFinite(v) ? v : 0) * STEPS)));
const way = (x: number, z: number) => {
  const l = Math.sqrt(x * x + z * z), k = l > 1 ? 1 / l : 1; // the corners of the stick are no faster than its sides
  return (notch(x * k) + STEPS) | ((notch(z * k) + STEPS) << 5);
};
const wayOf = (bits: number): Vec => ({ x: ((bits & 31) - STEPS) / STEPS, z: (((bits >> 5) & 31) - STEPS) / STEPS });

/** `finger`: one of the three below. */
export const pack = (x: number, z: number, keys: number, flick = 0, finger = 0) => way(x, z) | ((keys & BUTTONS) << KEYS) | (flick << FLICK) | finger;
export const tapOn = ({ who, ahead, twice }: Tap) => (TAP << KIND) | (((who < 0 ? NOBODY : who) | (Number(ahead) << 5) | (Number(twice) << 6)) << REST);
export const swipeAt = ({ aim, power }: Swipe) => (SWIPE << KIND) | (((Math.round(Math.max(-1, Math.min(1, aim)) * FINE) + FINE) | (Math.round(Math.max(0, Math.min(1, power)) * FINE) << 5)) << REST);
export const sweepTo = ({ x, z }: Vec) => (SWEEP << KIND) | (way(x, z) << REST);

export function unpack(code: number): Input {
  const kind = (code >> KIND) & 3, rest = (code >> REST) & 1023, who = rest & 31;
  return {
    ...wayOf(code), keys: (code >> KEYS) & BUTTONS, flick: (code >> FLICK) & 7,
    tap: kind === TAP ? { who: who === NOBODY ? -1 : who, ahead: (rest & 32) !== 0, twice: (rest & 64) !== 0 } : null,
    swipe: kind === SWIPE ? { aim: (who - FINE) / FINE, power: ((rest >> 5) & 15) / FINE } : null,
    sweep: kind === SWEEP ? wayOf(rest) : null,
  };
}
/** Hands off. */
export const IDLE = pack(0, 0, 0);

/** Nobody is there: the computer plays this user's man until they are back. (No stick can point like that, so it is never pressed by accident.) */
export const GONE = 0;

/** Whether hands can do that at all (it may come from another computer). `gone`: or there are none. */
export function possible(code: number, gone = false): boolean {
  if (!(code >= 0 && code < 2 ** ALL && Number.isInteger(code))) return false;
  if (code === GONE) return gone;
  const { x, z, flick, tap, swipe, sweep } = unpack(code), rest = code >> REST;
  return x * x + z * z < 1.3 && flick <= RIGHT && (tap ? tap.who < 22 && rest < 128 : swipe ? swipe.aim <= 1 && rest < 512 : sweep ? sweep.x * sweep.x + sweep.z * sweep.z < 1.3 : rest === 0);
}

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

  /** Reads such a text back; null if it is not one, or holds something no hands can do. `gone`: this user may have been away for a while. */
  static from(text: string, gone = false): Tape | null {
    const [length, list, more] = text.split(";"), ticks = parseInt(length, 36), tape = new Tape();
    let tick = 0;
    if (list === undefined || more !== undefined) return null;
    for (const change of list ? list.split(",") : []) {
      const [gap, code] = change.split(".").map((v) => parseInt(v, 36));
      if (!(gap >= 0) || !possible(code, gone)) return null;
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
