/**
 * How two people come together for a live match. Both teams come from the server (the fixture); what
 * is settled here, over the desk, is who is there, who is ready, and when it starts:
 *
 *   here  "I am here" (which page, which version, ready or not). The guest says it again and again,
 *         the host answers: so nobody talks to an empty room, and a lost message does no harm.
 *   go    from the host, once both are ready, with the match's number and dice, which the server has
 *         given it (`kickoff`). Then the line is opened.
 *   bye   the match or the waiting room is being left, on purpose.
 *   chat  a line of text. It is shown and forgotten: nothing is stored.
 *   voice what the voice line needs to find its way (see voice.ts); the sound itself never comes by here.
 *
 * A page that was loaded again in the middle of a match says "here" with `back`. The other device
 * still has everything both have pressed and answers with it (`again`); the match is played forward
 * to where it was, and goes on over a new line.
 *
 * Nobody has to give a signal for the first step: one is only played when the input of both is there.
 */
import { z } from "zod";

import type { Side } from "../match3d/director";
import { Tape } from "../play/controls";
import { longest, PLAY_VERSION, type Fixture } from "../play/record";
import { Link, type Desk, type OpenDesk, type Way } from "./link";
import { delayFor, Lockstep } from "./lockstep";

/** How the match behaves, and how the two devices talk. */
export const LIVE_VERSION = `${PLAY_VERSION}/4`;
const hereSchema = z.object({
  page: z.string().min(1).max(60), version: z.string().max(40), ready: z.boolean(), started: z.boolean(),
  back: z.boolean().default(false), mood: z.enum(["playing", "paused", "away"]).default("playing"),
});
const againSchema = z.object({ to: z.string().max(60), from: z.string().min(1).max(60), part: z.number().int().min(0).max(40), of: z.number().int().min(1).max(40), text: z.string().max(60_000) });
/** The longest line of the chat. */
export const CHAT_MAX = 200;
const chatSchema = z.object({ text: z.string().trim().min(1).max(CHAT_MAX) });
/** A match that has begun: its number on the server (null: it is not known there) and its dice. */
const goSchema = z.object({ match: z.uuid().nullable(), seed: z.number().int().nonnegative() });
type Go = z.infer<typeof goSchema>;

/** What somebody is doing during a match. */
export type Mood = "playing" | "paused" | "away";
export type Ending = "left" | "reloaded" | "version" | "server";
export type RoomState =
  /** `here`: the other player has the page open. */
  | { at: "lobby"; ready: boolean; here: boolean; theyReady: boolean }
  | { at: "connecting" }
  | { at: "match"; id: string | null; fixture: Fixture; sync: Lockstep; way: Way; them: Mood }
  | { at: "ended"; why: Ending };

const PINGS = 8;
/** The guest says so often that they are here, and after so long without a word somebody is gone (milliseconds). */
export const KNOCK = 3000, GONE = 10_000;
/** Whoever leaves in the last moments: what they pressed until then may still be on its way. */
const LAST_WORDS = 2500;
/** One message on the channel may not be larger than this (characters). */
const PIECE = 50_000;
/** Nobody types faster: more lines than this in so long (milliseconds) are thrown away. */
const FLOOD = 6, FLOOD_TIME = 5000;

type Options = {
  onState: (s: RoomState) => void;
  /** To the host: somebody has come in, so the server has the teams by now. */
  onGuest?: () => void;
  /** This page was in the middle of a match before it was loaded again. */
  back?: boolean;
  /** Full time: there is nothing to come back to any more. */
  onOver?: () => void;
  onChat?: (text: string) => void;
  /** Messages that set up the voice line (voice.ts). */
  onVoice?: (data: unknown) => void;
  /** The host asks the server for the match. A text: it can't begin, and why. */
  kickoff?: () => Promise<{ match: string; seed: number } | string>;
  onProblem?: (why: string) => void;
  /** For tests: this way and no other. */
  only?: Way;
  link?: (caller: boolean, events: ConstructorParameters<typeof Link>[1], only?: Way) => Pick<Link, "way" | "open" | "hear" | "send" | "close">;
};

export class Room {
  state: RoomState = { at: "lobby", ready: false, here: false, theyReady: false };
  /** The match has been played to its end: whoever leaves now breaks nothing. */
  private over = false;
  private lost = false;
  private readonly page = crypto.randomUUID();
  private link: ReturnType<NonNullable<Options["link"]>>;
  private desk: Desk | null = null;
  private fixture: Fixture | null = null;
  private ready = false;
  private other: { page: string; ready: boolean; started: boolean; at: number } | null = null;
  private mood: Mood = "playing";
  /** The match so far, for a page that comes back into it. */
  private past: { home: number[]; away: number[] } | null = null;
  private pieces: string[] = [];
  private told = -Infinity;
  /** When the last lines of the chat came, and when mine went out. */
  private lines: number[] = [];
  private spoken: number[] = [];
  private pinging = false;
  /** What the host has told (or the guest has heard) to start with. */
  private go: Go | null = null;
  private asking = false;
  private trips: number[] = [];
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private closed = false;

  constructor(readonly side: Side, private readonly options: Options) {
    this.link = this.newLink();
  }
  private newLink(): ReturnType<NonNullable<Options["link"]>> {
    const make = this.options.link ?? ((...args) => new Link(...args));
    const link: ReturnType<typeof make> = make(this.side === "home", { onOpen: (way) => this.link === link && this.opened(way), onText: (t) => this.link === link && this.hear(t) }, this.options.only);
    return link;
  }

  async enter(open: OpenDesk) {
    this.options.onState(this.state);
    try {
      const desk = await open((kind, data) => this.message(kind, data));
      if (this.closed) return desk.close();
      this.desk = desk;
      this.say();
      this.timers.push(setInterval(() => this.watch(), KNOCK));
    } catch {
      this.end("server");
    }
  }

  /** The teams are known. */
  arrange(fixture: Fixture) {
    this.fixture = fixture;
    void this.start();
  }
  /** My user is ready (or not yet, after all). */
  setReady(ready: boolean) {
    if (this.state.at !== "lobby") return;
    this.ready = ready;
    this.lobby();
    this.say();
    void this.start();
  }

  private say() {
    this.desk?.send("here", { page: this.page, version: LIVE_VERSION, ready: this.ready, started: this.go !== null, back: this.options.back ?? false, mood: this.mood });
  }
  private watch() {
    // During a match only when it stands still: is the other one there, and does the other one know why?
    if (this.state.at === "match" && !this.over && (this.mood !== "playing" || !this.other || performance.now() - this.other.at > KNOCK)) return this.say();
    if (this.state.at !== "lobby" && this.state.at !== "connecting") return;
    if (this.other && performance.now() - this.other.at > GONE) {
      this.other = null;
      if (this.state.at === "connecting") return this.end("left");
      this.lobby();
    }
    if (this.side === "away") this.say();
  }

  private message(kind: string, data: unknown) {
    if (this.closed) return;
    if (kind === "chat") {
      const line = chatSchema.safeParse(data), now = performance.now();
      this.lines = this.lines.filter((at) => now - at < FLOOD_TIME);
      if (!line.success || this.lines.length >= FLOOD) return;
      this.lines.push(now);
      return this.options.onChat?.(line.data.text);
    }
    if (kind === "voice") return this.options.onVoice?.(data);
    if (this.state.at === "ended") return;
    if (kind === "here") {
      const here = hereSchema.safeParse(data);
      if (here.success) this.met(here.data);
    } else if (kind === "bye") {
      if (this.other?.page !== data) return; // (a page they had open before)
      if (this.state.at === "lobby") {
        this.other = null;
        this.lobby();
      } else this.lose("left");
    } else if (kind === "go") {
      const go = goSchema.safeParse(data);
      if (this.side === "away" && this.ready && !this.go && go.success) this.begin(go.data);
    } else if (kind === "again") {
      const piece = againSchema.safeParse(data);
      if (piece.success && piece.data.to === this.page && this.options.back) this.comeBack(piece.data);
    } else void this.link.hear(kind, data);
  }

  /** The other one is on a new page and wants to go on: here is everything that was pressed, and then a new line. */
  private tell() {
    if (this.state.at !== "match" || !this.other || !this.go || !this.desk) return;
    const now = performance.now(), { sync } = this.state, { home, away } = sync.history(), all = `${this.go.match ?? ""}|${this.go.seed}|${home}|${away}`, of = Math.ceil(all.length / PIECE);
    this.told = now;
    this.link.close();
    this.link = this.newLink();
    sync.renew(now);
    for (let part = 0; part < of; part++) this.desk.send("again", { to: this.other.page, from: this.page, part, of, text: all.slice(part * PIECE, (part + 1) * PIECE) });
    this.line();
  }
  private comeBack({ from, part, of, text }: z.infer<typeof againSchema>) {
    if (this.state.at !== "lobby" && this.state.at !== "connecting") return;
    if (part === 0) this.pieces = [];
    if (part !== this.pieces.length) return; // (something is missing: they will tell it again)
    this.pieces.push(text);
    if (this.pieces.length < of || !this.fixture || !this.desk) return;
    const [match, seed, home, away, more] = this.pieces.join("").split("|"), tapes = [home, away].map((t) => Tape.from(t ?? "")), most = longest(this.fixture) + 1000;
    const go = goSchema.safeParse({ match: match || null, seed: /^\d{1,10}$/.test(seed) ? Number(seed) : null });
    if (more !== undefined || !go.success || tapes.some((t) => !t || t.ticks > most)) return this.end("reloaded");
    const [h, a] = tapes.map((t) => {
      const code = t!.player();
      return Array.from({ length: t!.ticks }, (_, i) => code(i));
    });
    this.past = { home: h, away: a };
    this.go = go.data;
    this.ready = true;
    this.other = { page: from, ready: true, started: true, at: performance.now() }; // (they may not have said "here" yet)
    this.trips = [];
    this.link.close();
    this.link = this.newLink();
    this.move({ at: "connecting" });
    this.say(); // (got it)
    this.line();
  }
  private line() {
    this.link.open(this.desk!).catch((e) => console.warn("The direct line could not be set up.", e)); // (then it goes over the desk)
  }

  /** What my user is doing. The match stands still by itself; this tells the other one why. */
  setMood(mood: Mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    if (this.state.at === "match" && !this.over) this.say();
  }

  /** A line for the other player; false when it could not be sent. */
  chat(text: string): boolean {
    const line = chatSchema.safeParse({ text }), now = performance.now();
    this.spoken = this.spoken.filter((at) => now - at < FLOOD_TIME * 1.2);
    if (!line.success || this.closed || this.spoken.length >= FLOOD - 1 || !this.desk?.send("chat", line.data)) return false;
    this.spoken.push(now);
    return true;
  }

  /** For the voice line. */
  voice(data: unknown) {
    if (!this.closed) this.desk?.send("voice", data);
  }

  /** They have left the match, or are on a new page. If it is as good as over, it still ends as it should. */
  private lose(why: Ending) {
    if (this.lost) return; // (whoever leaves comes back to the waiting room: that is still leaving)
    this.lost = true;
    setTimeout(() => this.over || this.end(why), LAST_WORDS);
  }

  private met(here: z.infer<typeof hereSchema>) {
    const known = this.other?.page === here.page;
    if (this.state.at === "match") {
      if (this.over || this.lost) return;
      if (!known && !here.back) return this.lose("left"); // (in the waiting room, on purpose)
      if (here.version !== LIVE_VERSION) return this.end("version");
      this.other = { page: here.page, ready: here.ready, started: here.started, at: performance.now() };
      if (this.state.them !== here.mood) this.move({ ...this.state, them: here.mood });
      if (!known || (!here.started && performance.now() - this.told > KNOCK * 1.5)) this.tell();
      return;
    }
    if (this.state.at !== "lobby" && !known) return this.lose("reloaded");
    if (here.version !== LIVE_VERSION) return this.end("version");
    this.other = { page: here.page, ready: here.ready, started: here.started, at: performance.now() };
    this.lobby();
    if (this.side === "home") {
      if (!this.fixture) this.options.onGuest?.();
      this.say();
      // (They did not hear that it has started.)
      if (this.go && !this.past && !here.started && here.ready) this.desk?.send("go", this.go);
    } else if (!known) this.say();
    void this.start();
  }

  /** The host starts it, as soon as both are ready. */
  private async start() {
    const now = () => this.side === "home" && !this.go && !this.asking && this.ready && this.other?.ready && !this.other.started && this.state.at === "lobby" && !this.closed && this.fixture;
    if (!now()) return;
    this.asking = true;
    const go = await (this.options.kickoff?.() ?? Promise.resolve({ match: null, seed: this.fixture!.seed })).catch(() => "The match could not be started. Please try again.");
    this.asking = false;
    if (this.closed) return;
    if (typeof go === "string") {
      this.setReady(false);
      return this.options.onProblem?.(go);
    }
    if (!now()) return; // (somebody has changed their mind meanwhile)
    this.desk?.send("go", go);
    this.begin(go);
  }
  private begin(go: Go) {
    if (!this.desk || !this.fixture) return;
    this.go = go;
    this.move({ at: "connecting" });
    this.line();
  }

  /** The line stands: how long does a message take? */
  private opened(way: Way) {
    if (this.state.at === "match") return this.move({ ...this.state, way });
    const ping = () => this.state.at === "connecting" && this.link.send(`ping;${performance.now()}`, performance.now());
    ping();
    if (!this.pinging) this.timers.push(setInterval(ping, 100));
    this.pinging = true;
  }

  private hear(text: string) {
    const now = performance.now();
    if (this.closed) return;
    if (this.other) this.other.at = now;
    if (text === "bye") return this.lose("left");
    if (text === "away") return this.state.at === "match" ? this.move({ ...this.state, them: "away" }) : undefined;
    if (text.startsWith("ping;")) return this.link.send(`pong;${text.slice(5, 40)}`, now);
    if (text.startsWith("pong;")) {
      const trip = now - Number(text.slice(5));
      if (this.state.at !== "connecting" || !(trip >= 0) || !this.fixture || !this.go || !this.link.way) return;
      this.trips.push(trip);
      if (this.trips.length < PINGS) return;
      const usual = this.trips.sort((a, b) => a - b)[PINGS - 2]; // (rather one of the slow ones)
      const sync = this.past ? Lockstep.resume(this.side, delayFor(usual), this.past.home, this.past.away) : new Lockstep(this.side, delayFor(usual));
      return this.move({ at: "match", id: this.go.match, fixture: { ...this.fixture, seed: this.go.seed }, sync, way: this.link.way, them: "playing" });
    }
    if (this.state.at === "match") this.state.sync.receive(text, now);
  }

  /** Full time on this device. */
  finish() {
    if (this.over) return;
    this.over = true;
    this.options.onOver?.();
  }

  /** Tells the other side what my user presses. */
  send(now: number) {
    if (this.state.at === "match") this.link.send(this.state.sync.packet(now), now);
  }

  private lobby() {
    if (this.state.at !== "lobby") return;
    const next = { at: "lobby" as const, ready: this.ready, here: this.other !== null, theyReady: this.other?.ready ?? false };
    if (next.ready !== this.state.ready || next.here !== this.state.here || next.theyReady !== this.state.theyReady) this.move(next);
  }
  private move(s: RoomState) {
    if (this.closed) return;
    this.state = s;
    this.options.onState(s);
  }
  private end(why: Ending) {
    if (this.closed || this.state.at === "ended") return;
    this.move({ at: "ended", why });
    this.timers.forEach(clearInterval);
  }

  /** The page goes away, perhaps only to be loaded again: a match can wait for that, a waiting room need not. */
  hide() {
    if (this.state.at !== "match") return this.bye();
    this.setMood("away");
    this.link.send("away", performance.now()); // (a page that is closing often no longer reaches the channel)
  }
  /** It is being left: the other one should not have to wait. */
  bye() {
    this.desk?.send("bye", this.page);
    this.link.send("bye", performance.now()); // (whichever way still works)
  }
  close() {
    if (this.closed) return;
    this.bye();
    this.closed = true;
    this.timers.forEach(clearInterval);
    this.link.close();
    this.desk?.close();
  }
}
