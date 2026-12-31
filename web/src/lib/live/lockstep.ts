/**
 * Keeps two devices in the same match. Neither sends the other where anybody is: both play the
 * match themselves (it comes out the same everywhere) and exchange only what their users press.
 * A step is played when the input of both sides for it is known.
 *
 * What a user presses now is meant for a step a little later (`delay`), so that it usually has
 * arrived on the other side by the time it is needed. If it has not, the match waits for it. The
 * delay follows the connection: longer when the other side had to wait, shorter when there is
 * room to spare.
 *
 * Packets may get lost, overtake each other or arrive twice: every packet repeats all input the
 * other side has not confirmed yet. Pure TypeScript, no network: whoever uses it sends `packet()`
 * and hands what arrives to `receive()`.
 */
import type { Side } from "../match3d/director";
import { TICK } from "../play/ball";
import { IDLE, Tape, unpack } from "../play/controls";
import { PACE, type Game } from "../play/game";

/** Steps per real second, and what one of them takes (milliseconds). */
const RATE = PACE / TICK, STEP = 1000 / RATE;
/** The delay in steps: never less (two devices next to each other), never more (a third of a second: then the match rather waits). */
const LEAST = 2, MOST = 22;
/** How early the input comes is judged by its worst moment in this time (milliseconds). */
const WHILE = 700;
/** Without a picture for so long a device hangs (it loads something): no delay can hide that, so it says nothing about the line. */
const HANG = 120;
/** This often both compare what their match looks like (steps). */
const COMPARE = 60;
/** More unconfirmed input than this and something is badly wrong: no longer worth a packet. */
const BACKLOG = 1200;

/** The delay to begin with when a message takes this long there and back (milliseconds). */
export const delayFor = (trip: number) => Math.max(LEAST + 1, Math.min(MOST, Math.ceil(trip / 2 / STEP) + 3));

export type LiveState = {
  /** From a press to the step it counts for, and there and back over the network (milliseconds). */
  delay: number;
  trip: number;
  /** The match has been waiting for the other side for so long (milliseconds; 0 = it runs). */
  waiting: number;
  /** The two matches are no longer the same. This must never happen; the match can't go on. */
  apart: boolean;
};

export class Lockstep {
  /** The next step to be played. */
  turn = 0;
  /** The match at full time, as this device saw it. (Taken right after the last step: what is on the screen stands between two steps.) */
  print = 0;
  private delay: number;
  private readonly mine: number[] = [];
  private readonly theirs: number[] = [];
  /** So many of my inputs the other side has. */
  private confirmed = 0;
  /** Fingerprints of my match by turn, and those of the other side that I could not compare yet. */
  private readonly prints = new Map<number, number>();
  private readonly foreign = new Map<number, number>();
  private latest = 0;
  private apart = false;

  /** Clock of the other side: their last stamp, and when it came. */
  private heard: { stamp: number; at: number } | null = null;
  private trip = 0;
  /** How many steps ahead of the other side I am (smoothed): then I play a little slower until it has caught up. */
  private ahead = 0;
  /** The least number of steps their input was early in the last while; and what they say about mine. */
  private spare = Infinity;
  private spareNow = Infinity;
  private since = 0;
  /** When the delay was last changed; and how long there must be room before it gets shorter (every wait makes that longer). */
  private settled = 0;
  private patience = WHILE;
  private stuck = 0;
  /** When I was last asked for a step, and when I last began again after a hang (or for the first time). */
  private asked = -Infinity;
  private woke = 0;
  private lastPacket = -1;

  constructor(readonly side: Side, delay = 6) {
    this.delay = delay;
    // Nobody can have pressed anything for the first steps.
    for (let i = 0; i < delay; i++) this.mine.push(IDLE);
  }

  /** Goes on with a match of which everything pressed so far is known (this device had lost it). */
  static resume(side: Side, delay: number, home: number[], away: number[]) {
    const s = new Lockstep(side, 0), [mine, theirs] = side === "home" ? [home, away] : [away, home];
    s.delay = delay;
    for (const code of mine) s.mine.push(code);
    for (const code of theirs) s.theirs.push(code);
    s.turn = Math.min(mine.length, theirs.length);
    s.confirmed = mine.length;
    return s;
  }
  /** What both pressed (home, away) in a step that has been played. */
  past(turn: number): [number, number] {
    return this.side === "home" ? [this.mine[turn], this.theirs[turn]] : [this.theirs[turn], this.mine[turn]];
  }
  /** What my user has pressed in the steps played so far, for the server. */
  tape(): string {
    return write(this.mine.slice(0, this.turn));
  }
  /** Everything both have pressed, for a device that has to begin anew. */
  history(): { home: string; away: string } {
    const mine = write(this.mine), theirs = write(this.theirs);
    return this.side === "home" ? { home: mine, away: theirs } : { home: theirs, away: mine };
  }
  /** The other side is on a new page, with a new clock. */
  renew(now: number) {
    this.lastPacket = -1;
    this.heard = null;
    this.ahead = 0;
    this.foreign.clear();
    this.woke = now;
  }

  /** How fast to play right now (1 = normal). */
  get pace() {
    return this.ahead > 0.75 ? Math.max(0.9, 1 - 0.02 * this.ahead) : 1;
  }
  state(now: number): LiveState {
    return { delay: this.delay * STEP, trip: this.trip, waiting: this.stuck ? now - this.stuck : 0, apart: this.apart };
  }

  /**
   * The input of both sides for the next step (home, away), or null while theirs is not here yet.
   * `read` is asked for what my user presses; it is called once per input that is needed.
   */
  next(read: () => number, now: number): [number, number] | null {
    while (this.mine.length <= this.turn + this.delay) this.mine.push(read());
    if (now - this.asked > HANG) this.woke = now;
    this.asked = now;
    const early = this.theirs.length - this.turn;
    // (Right after a hang their packets may still be waiting to be read.)
    if (now - this.woke > HANG) this.spareNow = Math.min(this.spareNow, early);
    if (early <= 0) {
      this.stuck ||= now;
      return null;
    }
    this.stuck = 0;
    if (now - this.since > WHILE) {
      this.since = now;
      this.spare = this.spareNow;
      this.spareNow = Infinity;
    }
    const mine = this.mine[this.turn], theirs = this.theirs[this.turn];
    this.turn++;
    return this.side === "home" ? [mine, theirs] : [theirs, mine];
  }

  /** After every step: now and then the match is compared with the other side's. */
  compare(game: Game) {
    if (game.state === "over") this.print = fingerprint(game);
    if (this.turn % COMPARE) return;
    const print = fingerprint(game);
    this.latest = this.turn;
    this.prints.set(this.turn, print);
    this.prints.delete(this.turn - COMPARE * 20);
    this.check(this.turn);
  }
  private check(turn: number) {
    const a = this.prints.get(turn), b = this.foreign.get(turn);
    if (a === undefined || b === undefined) return;
    this.foreign.delete(turn);
    if (a !== b) this.apart = true;
  }

  /** Everything the other side needs to know. Sent with every picture, whether anything has changed or not: the sooner it is there, the shorter the delay. */
  packet(now: number): string {
    const list: string[] = [], until = Math.min(this.mine.length, this.confirmed + BACKLOG);
    for (let i = this.confirmed; i < until; ) {
      let n = 1;
      while (i + n < until && this.mine[i + n] === this.mine[i]) n++;
      list.push(`${this.mine[i].toString(36)}${n > 1 ? `*${n.toString(36)}` : ""}`);
      i += n;
    }
    // (Their stamp goes back to them with the time it has spent here.)
    const back = this.heard ? this.heard.stamp + (now - this.heard.at) : -1;
    const spare = Math.min(this.spare, this.spareNow);
    return [
      Math.round(now), Math.round(back), this.turn, this.theirs.length, Number.isFinite(spare) ? spare : 99,
      this.latest, this.prints.get(this.latest) ?? 0, this.confirmed, list.join(),
    ].join(";");
  }

  /** Takes in a packet; anything that is not one is ignored (it comes from another computer). */
  receive(text: string, now: number) {
    const parts = text.split(";");
    if (parts.length !== 9 || text.length > 20_000) return;
    const [stamp, back, turn, got, spare, latest, print, from] = parts.map(Number);
    if (![stamp, back, turn, got, spare, latest, print, from].every(Number.isSafeInteger) || from < 0 || got < 0 || turn < 0) return;
    const inputs = codes(parts[8]);
    if (!inputs || from + inputs.length > this.turn + BACKLOG * 2) return;

    // New input, if it fits on to what is here already. (What has come once never changes.)
    if (from <= this.theirs.length) for (let i = this.theirs.length - from; i < inputs.length; i++) this.theirs.push(inputs[i]);
    this.confirmed = Math.max(this.confirmed, Math.min(got, this.mine.length));
    if (print && latest > this.turn - COMPARE * 19) {
      this.foreign.set(latest, print);
      this.check(latest);
    }

    // The rest is about time, and only the newest packet knows it.
    if (stamp <= this.lastPacket) return;
    this.lastPacket = stamp;
    this.heard = { stamp, at: now };
    if (back >= 0) {
      const trip = Math.max(0, now - back);
      this.trip = this.trip ? this.trip + (trip - this.trip) * 0.1 : trip;
    }
    this.ahead += (this.turn - (turn + this.trip / 2 / STEP) - this.ahead) * 0.05;
    // What they say is about the last second or two: after a change it takes that long until it shows.
    // The same after a hang of mine: then I was late, not the line.
    if (spare > 90 || now - Math.max(this.settled, this.woke) < 2 * WHILE + HANG + this.trip) return;
    if (spare < 1) {
      this.delay = Math.min(MOST, this.delay + 2);
      this.settled = now;
      this.patience = Math.min(20_000, this.patience * 2);
    } else if (spare > 2 && this.delay > LEAST && now - this.settled > this.patience) {
      this.delay = Math.max(LEAST, this.delay - Math.max(1, (spare - 2) >> 1));
      this.settled = now;
    }
  }
}

function write(codes: number[]) {
  const tape = new Tape();
  codes.forEach((code, i) => tape.record(i, code));
  return tape.toString();
}

/** The inputs of a packet, or null if there is anything in it that no stick and no button can do. */
function codes(text: string): number[] | null {
  const all: number[] = [];
  for (const part of text ? text.split(",") : []) {
    const [c, times, more] = part.split("*"), code = parseInt(c, 36), n = times === undefined ? 1 : parseInt(times, 36);
    if (more !== undefined || !(code >= 0 && code < 1 << 14) || !(n >= 1) || all.length + n > BACKLOG) return null;
    const { x, z } = unpack(code);
    if (!(x * x + z * z < 1.3)) return null;
    for (let i = 0; i < n; i++) all.push(code);
  }
  return all;
}

const numbers = new Float64Array(22 * 5 + 8), bytes = new Uint32Array(numbers.buffer);
/** One number for the whole state of a match: two matches that differ anywhere in the last bit get different ones. */
export function fingerprint(g: Game): number {
  let i = 0;
  for (const { pos, vel, facing } of g.agents) {
    numbers[i++] = pos.x;
    numbers[i++] = pos.z;
    numbers[i++] = vel.x;
    numbers[i++] = vel.z;
    numbers[i++] = facing;
  }
  for (const v of [g.ball.pos.x, g.ball.pos.z, g.ball.y, g.ball.owner ?? -1, g.tick, g.score.home, g.score.away, g.played]) numbers[i++] = v;
  // (Only what was written now: behind it may stand what is left of a match with more players.)
  let h = 0x811c9dc5;
  for (let k = 0; k < i * 2; k++) h = Math.imul(h ^ bytes[k], 0x01000193) >>> 0;
  return h || 1;
}
