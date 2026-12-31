/**
 * Keeps up to four devices in the same match, when friends play in one team. As in a live match
 * between two (lockstep.ts) nobody is told where anybody is: every device plays the match itself
 * and only learns what everybody presses. But here nobody waits for a friend with a bad line:
 *
 *   `Lead`    the host's device. It keeps the pace. For every step it decides what each user has
 *             pressed: what has arrived from them by then, or, when nothing comes any more, that
 *             they let go, and after a few seconds that they are away (`GONE`: the computer plays
 *             their man). What it has decided it tells all the others.
 *   `Follow`  everybody else. Sends what its user presses, and plays the steps the host has decided,
 *             a moment later. A device that has fallen behind, or begins anew, is told everything
 *             from where it is, and plays it forward.
 *
 * Packets may get lost, overtake each other or arrive twice: each of them repeats what the other
 * side has not confirmed yet. Pure TypeScript, no network: whoever uses it sends `packet()` and
 * hands what arrives to `receive()`.
 */
import { TICK } from "../play/ball";
import { GONE, IDLE, Tape, unpack } from "../play/controls";
import { PACE, type Game } from "../play/game";
import { fingerprint } from "./lockstep";

/** Steps per real second, and what one of them takes (milliseconds). */
const RATE = PACE / TICK, STEP = 1000 / RATE;
/** Without a word from a guest for so long their player lets go of everything; and after this long the computer takes over (milliseconds). */
const QUIET = 400, AWAY = 2500;
/** How much lies ready is judged by the worst moment in this time (milliseconds). */
const WHILE = 700;
/** Without a picture for so long a device hangs (it loads something): that says nothing about the line. */
const HANG = 120;
/** This often a guest compares its match with the host's (steps). */
const COMPARE = 60;
/** The host tells so many steps at once. More than `FEW` that somebody has not got yet: not again before `AGAIN` (milliseconds). */
const MOST = 1200, FEW = 90, AGAIN = 120;
/** What a guest has pressed and the host has not heard: older than this nobody needs it any more. */
const LATE = 90;
/** So long the kick-off waits for somebody who is still loading (milliseconds). */
export const PATIENCE = 60_000;

/** One friend as the host sees them. */
class Guest {
  /** What they have pressed, and has not been used yet. */
  queue: number[] = [];
  /** So many of their inputs have come; so many steps of the match they have. */
  taken = 0;
  got = 0;
  last = IDLE;
  /** When the last packet came (−1: none yet), and its stamp. */
  at = -1;
  stamp = -1;
  /** The same, but time in which this device stood still does not count: that was not their silence. */
  seen = -1;
  /** They have left on purpose. */
  left = false;
  trip = 0;
  /** The least that lay in the queue in the last while, and so much of it is too much. */
  least = Infinity;
  extra = 0;
  told = -Infinity;
  toldTo = 0;
}

export class Lead {
  /** The next step to be played. */
  turn = 0;
  /** The match at full time, as this device saw it. */
  print = 0;
  /** What has been decided: for every seat the input of every step. */
  private readonly log: number[][];
  private readonly guests: Guest[];
  private latest = 0;
  private latestPrint = 0;
  private asked = -Infinity;
  private since = 0;
  private began = -1;

  /** `seats`: how many play, the host included (seat 0). `past`: what has been played already, if this device had lost it. */
  constructor(readonly seats: number, past?: readonly (readonly number[])[]) {
    this.log = Array.from({ length: seats }, (_, i) => [...(past?.[i] ?? [])]);
    this.guests = Array.from({ length: seats - 1 }, () => new Guest());
    this.turn = this.log[0].length;
  }

  past(turn: number): number[] {
    return this.log.map((l) => l[turn]);
  }
  /** What everybody has pressed, for the server. */
  tapes(): string[] {
    return this.log.map(write);
  }
  /** Is this guest there? */
  there(seat: number, now: number): boolean {
    const g = this.guests[seat - 1];
    return !g.left && g.at >= 0 && now - g.seen < AWAY;
  }
  trip(seat: number): number {
    return this.guests[seat - 1].trip;
  }
  /** Seats the kick-off is waiting for. */
  missing(now: number): number[] {
    return this.turn > 0 || (this.began >= 0 && now - this.began > PATIENCE) ? [] : this.guests.flatMap((g, i) => (g.at < 0 && !g.left ? [i + 1] : []));
  }
  /** A guest is on a new page (with a new clock), or has left. */
  renew(seat: number, left = false) {
    const g = new Guest();
    g.left = left;
    this.guests[seat - 1] = g;
  }

  /** Their page is going away. (If it does not, after all, their next packet brings them back.) */
  quiet(seat: number) {
    this.guests[seat - 1].seen = -Infinity;
  }

  /** What everybody presses in the next step, the host first; null while the kick-off waits for somebody. */
  next(read: () => number, now: number): number[] | null {
    if (this.began < 0) this.began = now;
    if (this.missing(now).length) return null;
    // After a hang of mine what they have sent is still waiting to be read.
    if (now - this.asked > HANG) for (const g of this.guests) g.seen = now;
    this.asked = now;
    const all = [read(), ...this.guests.map((g) => take(g, now))];
    all.forEach((code, i) => this.log[i].push(code));
    this.turn++;
    if (now - this.since > WHILE) {
      this.since = now;
      for (const g of this.guests) {
        g.extra = Number.isFinite(g.least) ? Math.max(0, g.least - 1) : 0;
        g.least = Infinity;
      }
    }
    return all;
  }

  /** After every step. */
  compare(game: Game) {
    if (game.state === "over") this.print = fingerprint(game);
    if (this.turn % COMPARE) return;
    this.latest = this.turn;
    this.latestPrint = fingerprint(game);
  }

  /** What this guest does not know yet, or null when there is nothing to say (they are not there, or have just been told a lot). */
  packet(seat: number, now: number): string | null {
    const g = this.guests[seat - 1];
    if (g.at < 0 || g.left) return null;
    const to = Math.min(this.turn, g.got + MOST);
    if (to - g.got > FEW && g.toldTo >= to && now - g.told < AGAIN) return null;
    [g.told, g.toldTo] = [now, to];
    return [
      Math.round(now), Math.round(g.stamp + (now - g.at)), g.taken, g.queue.length, this.turn, this.latest, this.latestPrint, g.got,
      ...this.log.map((l) => runs(l, g.got, to)),
    ].join(";");
  }

  /** Takes in what a guest says; anything that is not a packet is ignored (it comes from another computer). */
  receive(seat: number, text: string, now: number) {
    const parts = text.split(";"), g = this.guests[seat - 1];
    if (parts.length !== 5 || text.length > 20_000 || !g || g.left) return;
    const [stamp, back, got, from] = parts.map(Number), inputs = codes(parts[4], LATE * 2);
    if (![stamp, back, got, from].every(Number.isSafeInteger) || !inputs || from < 0 || got < 0 || got > this.turn) return;
    // (What lies between has been too old to be sent again.)
    g.taken = Math.max(g.taken, from);
    for (let i = g.taken - from; i < inputs.length; i++) g.queue.push(inputs[i]);
    g.taken = Math.max(g.taken, from + inputs.length);
    g.got = Math.max(g.got, got);
    if (stamp <= g.stamp) return;
    g.stamp = stamp;
    g.at = g.seen = now;
    if (back >= 0) {
      const trip = Math.max(0, now - back);
      g.trip = g.trip ? g.trip + (trip - g.trip) * 0.1 : trip;
    }
  }
}

/** What a guest presses in this step, as far as the host knows. */
function take(g: Guest, now: number): number {
  if (g.left || g.at < 0) return GONE;
  // The host has stood still for a while: only what they press now matters.
  if (g.queue.length > LATE) g.queue.splice(0, g.queue.length - 2);
  if (g.queue.length > 0) {
    g.last = g.queue.shift()!;
    // More than is needed lies here: what is the same twice may go.
    while (g.extra > 0 && g.queue.length > 0 && g.queue[0] === g.last) {
      g.queue.shift();
      g.extra--;
    }
  } else if (now - g.seen > AWAY) g.last = GONE;
  else if (now - g.seen > QUIET && g.last !== GONE) g.last = IDLE;
  g.least = Math.min(g.least, g.queue.length);
  return g.last;
}

export type FollowState = {
  /** From a press to the moment it shows, and there and back over the network (milliseconds). */
  delay: number;
  trip: number;
  /** Nothing has come from the host for so long (milliseconds; 0 = it runs). */
  waiting: number;
  /** This device no longer shows the same match as the host's. This must never happen; it can't go on. */
  apart: boolean;
};

export class Follow {
  /** The next step to be played. */
  turn = 0;
  print = 0;
  private readonly log: number[][];
  /** What my user has pressed and the host has not confirmed; and the number of the first of these. */
  private mine: number[] = [];
  private first = 0;
  private readonly prints = new Map<number, number>();
  private readonly foreign = new Map<number, number>();
  private apart = false;
  private heard: { stamp: number; at: number } | null = null;
  private trip = 0;
  /** So much of mine lies ready at the host. */
  private queued = 0;
  /** The least number of steps that lay ready in the last while. */
  private spare = Infinity;
  private spareNow = Infinity;
  private since = 0;
  private asked = -Infinity;
  private woke = 0;
  private stuck = 0;

  constructor(readonly seats: number, readonly seat: number) {
    this.log = Array.from({ length: seats }, () => []);
  }

  past(turn: number): number[] {
    return this.log.map((l) => l[turn]);
  }
  tapes(): string[] {
    return this.log.map(write);
  }
  /** So many steps are known. */
  get known() {
    return this.log[0].length;
  }
  /** … and have not been played yet. */
  get ready() {
    return this.known - this.turn;
  }
  /** How fast to play right now (1 = normal): a little faster when more lies ready than is needed. */
  get pace() {
    return this.ready > 30 ? 2 : Number.isFinite(this.spare) ? 1 + 0.03 * Math.max(0, Math.min(4, this.spare - 1)) : 1;
  }
  state(now: number): FollowState {
    return { delay: this.trip + (Math.max(0, this.ready) + this.queued) * STEP, trip: this.trip, waiting: this.stuck ? now - this.stuck : 0, apart: this.apart };
  }

  /** What my user presses: once for every step of time, whether the match runs or not. */
  press(code: number) {
    this.mine.push(code);
    if (this.mine.length <= LATE) return;
    this.first += this.mine.length - LATE;
    this.mine = this.mine.slice(-LATE);
  }

  /** What everybody presses in the next step, or null while that is not known here. */
  next(now: number): number[] | null {
    if (now - this.asked > HANG) this.woke = now;
    this.asked = now;
    if (now - this.woke > HANG) this.spareNow = Math.min(this.spareNow, this.ready);
    if (now - this.since > WHILE) {
      this.since = now;
      this.spare = this.spareNow;
      this.spareNow = Infinity;
    }
    if (this.ready <= 0) {
      this.stuck ||= now;
      return null;
    }
    this.stuck = 0;
    return this.past(this.turn++);
  }

  compare(game: Game) {
    if (game.state === "over") this.print = fingerprint(game);
    if (this.turn % COMPARE) return;
    this.prints.set(this.turn, fingerprint(game));
    this.prints.delete(this.turn - COMPARE * 100);
    this.check(this.turn);
  }
  private check(turn: number) {
    const a = this.prints.get(turn), b = this.foreign.get(turn);
    if (a === undefined || b === undefined) return;
    this.foreign.delete(turn);
    if (a !== b) this.apart = true;
  }

  packet(now: number): string {
    const back = this.heard ? this.heard.stamp + (now - this.heard.at) : -1;
    return [Math.round(now), Math.round(back), this.known, this.first, runs(this.mine, 0, this.mine.length)].join(";");
  }

  receive(text: string, now: number) {
    const parts = text.split(";");
    if (parts.length !== 8 + this.seats || text.length > 200_000) return;
    const [stamp, back, taken, queued, turn, latest, print, from] = parts.map(Number);
    if (![stamp, back, taken, queued, turn, latest, print, from].every(Number.isSafeInteger) || from < 0 || taken < 0 || queued < 0) return;
    const inputs = parts.slice(8).map((p) => codes(p, MOST));
    if (inputs.some((l) => !l || l.length !== inputs[0]!.length)) return;
    // New steps, if they fit on to what is here already. (What has been decided never changes.)
    if (from <= this.known) for (let i = this.known - from; i < inputs[0]!.length; i++) this.log.forEach((l, s) => l.push(inputs[s]![i]));
    if (taken > this.first) {
      this.mine = this.mine.slice(taken - this.first);
      this.first = taken;
    }
    if (print && latest > this.turn - COMPARE * 99 && latest <= turn) {
      this.foreign.set(latest, print);
      this.check(latest);
    }
    if (this.heard && stamp <= this.heard.stamp) return;
    this.heard = { stamp, at: now };
    this.queued = queued;
    if (back >= 0) {
      const trip = Math.max(0, now - back);
      this.trip = this.trip ? this.trip + (trip - this.trip) * 0.1 : trip;
    }
  }

  /** The host is on a new page, with a new clock: it counts what I press from the beginning. */
  renew() {
    this.heard = null;
    this.foreign.clear();
  }
}

/** The inputs from one step to another, each with how often it repeats. */
function runs(list: readonly number[], from: number, to: number): string {
  const all: string[] = [];
  for (let i = from; i < to; ) {
    let n = 1;
    while (i + n < to && list[i + n] === list[i]) n++;
    all.push(`${list[i].toString(36)}${n > 1 ? `*${n.toString(36)}` : ""}`);
    i += n;
  }
  return all.join();
}

/** … and back; null if there is anything in it that no stick and no button can do, or too much. */
function codes(text: string, most: number): number[] | null {
  const all: number[] = [];
  for (const part of text ? text.split(",") : []) {
    const [c, times, more] = part.split("*"), code = parseInt(c, 36), n = times === undefined ? 1 : parseInt(times, 36);
    if (more !== undefined || !(code >= 0 && code < 1 << 14) || !(n >= 1) || all.length + n > most) return null;
    const { x, z } = unpack(code);
    if (code !== GONE && !(x * x + z * z < 1.3)) return null;
    for (let i = 0; i < n; i++) all.push(code);
  }
  return all;
}

function write(list: readonly number[]) {
  const tape = new Tape();
  list.forEach((code, i) => tape.record(i, code));
  return tape.toString();
}
