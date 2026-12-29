/**
 * How two people come together for a live match. Both teams come from the server (the fixture); what
 * is settled here, over the desk, is who is there, who is ready, and when it starts:
 *
 *   here  "I am here" (which page, which version, ready or not). The guest says it again and again,
 *         the host answers: so nobody talks to an empty room, and a lost message does no harm.
 *   go    from the host, once both are ready, with the match's dice. Then the line is opened.
 *   bye   the page is being left.
 *
 * Nobody has to give a signal for the first step: one is only played when the input of both is there.
 */
import { z } from "zod";

import type { Side } from "../match3d/director";
import { PLAY_VERSION, type Fixture } from "../play/record";
import { Link, type Desk, type OpenDesk, type Way } from "./link";
import { delayFor, Lockstep } from "./lockstep";

const hereSchema = z.object({ page: z.string().min(1).max(60), version: z.string().max(20), ready: z.boolean(), started: z.boolean() });
const goSchema = z.object({ seed: z.number().int().nonnegative() });

export type Ending = "left" | "reloaded" | "version" | "server";
export type RoomState =
  /** `here`: the other player has the page open. */
  | { at: "lobby"; ready: boolean; here: boolean; theyReady: boolean }
  | { at: "connecting" }
  | { at: "match"; fixture: Fixture; sync: Lockstep; way: Way }
  | { at: "ended"; why: Ending };

const PINGS = 8;
/** The guest says so often that they are here, and after so long without a word somebody is gone (milliseconds). */
export const KNOCK = 3000, GONE = 10_000;
/** Whoever leaves in the last moments: what they pressed until then may still be on its way. */
const LAST_WORDS = 2500;

type Options = {
  onState: (s: RoomState) => void;
  /** To the host: somebody has come in, so the server has the teams by now. */
  onGuest?: () => void;
  /** Dice for a match after the first. */
  dice?: () => number;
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
  private readonly link: ReturnType<NonNullable<Options["link"]>>;
  private desk: Desk | null = null;
  private fixture: Fixture | null = null;
  private ready = false;
  private other: { page: string; ready: boolean; at: number } | null = null;
  /** What the host has told (or the guest has heard) to start with. */
  private go: { seed: number } | null = null;
  private trips: number[] = [];
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private closed = false;

  constructor(readonly side: Side, private readonly options: Options) {
    const make = options.link ?? ((...args) => new Link(...args));
    this.link = make(side === "home", { onOpen: (way) => this.opened(way), onText: (t) => this.hear(t) }, options.only);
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
    this.start();
  }
  /** My user is ready (or not yet, after all). */
  setReady(ready: boolean) {
    if (this.state.at !== "lobby") return;
    this.ready = ready;
    this.lobby();
    this.say();
    this.start();
  }

  private say() {
    this.desk?.send("here", { page: this.page, version: PLAY_VERSION, ready: this.ready, started: this.go !== null });
  }
  private watch() {
    if (this.state.at !== "lobby" && this.state.at !== "connecting") return;
    if (this.other && performance.now() - this.other.at > GONE) {
      this.other = null;
      if (this.state.at === "connecting") return this.end("left");
      this.lobby();
    }
    if (this.side === "away") this.say();
  }

  private message(kind: string, data: unknown) {
    if (this.closed || this.state.at === "ended") return;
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
      if (this.side === "away" && this.ready && !this.go && go.success) this.begin(go.data.seed);
    } else void this.link.hear(kind, data);
  }

  /** They have left the match, or are on a new page. If it is as good as over, it still ends as it should. */
  private lose(why: Ending) {
    if (this.lost) return; // (whoever leaves comes back to the waiting room: that is still leaving)
    this.lost = true;
    setTimeout(() => this.over || this.end(why), LAST_WORDS);
  }

  private met(here: z.infer<typeof hereSchema>) {
    const known = this.other?.page === here.page;
    if (this.state.at !== "lobby" && !known) return this.lose("reloaded");
    if (here.version !== PLAY_VERSION) return this.end("version");
    this.other = { page: here.page, ready: here.ready, at: performance.now() };
    this.lobby();
    if (this.side === "home") {
      if (!this.fixture) this.options.onGuest?.();
      this.say();
      // (They did not hear that it has started.)
      if (this.go && !here.started && here.ready) this.desk?.send("go", this.go);
    } else if (!known) this.say();
    this.start();
  }

  /** The host starts it, as soon as both are ready. */
  private start() {
    if (this.side !== "home" || this.go || !this.fixture || !this.ready || !this.other?.ready || this.state.at !== "lobby") return;
    const seed = this.options.dice?.() ?? this.fixture.seed;
    this.desk?.send("go", { seed });
    this.begin(seed);
  }
  private begin(seed: number) {
    if (!this.desk || !this.fixture) return;
    this.go = { seed };
    this.move({ at: "connecting" });
    this.link.open(this.desk).catch((e) => console.warn("The direct line could not be set up.", e)); // (then it goes over the desk)
  }

  /** The line stands: how long does a message take? */
  private opened(way: Way) {
    if (this.state.at === "match") return this.move({ ...this.state, way });
    const ping = () => this.state.at === "connecting" && this.link.send(`ping;${performance.now()}`, performance.now());
    ping();
    this.timers.push(setInterval(ping, 100));
  }

  private hear(text: string) {
    const now = performance.now();
    if (this.closed) return;
    if (this.other) this.other.at = now;
    if (text === "bye") return this.lose("left");
    if (text.startsWith("ping;")) return this.link.send(`pong;${text.slice(5, 40)}`, now);
    if (text.startsWith("pong;")) {
      const trip = now - Number(text.slice(5));
      if (this.state.at !== "connecting" || !(trip >= 0) || !this.fixture || !this.go || !this.link.way) return;
      this.trips.push(trip);
      if (this.trips.length < PINGS) return;
      const usual = this.trips.sort((a, b) => a - b)[PINGS - 2]; // (rather one of the slow ones)
      return this.move({ at: "match", fixture: { ...this.fixture, seed: this.go.seed }, sync: new Lockstep(this.side, delayFor(usual)), way: this.link.way });
    }
    if (this.state.at === "match") this.state.sync.receive(text, now);
  }

  /** Full time on this device. */
  finish() {
    this.over = true;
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

  /** The page is being left: the other one should not have to wait. */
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
