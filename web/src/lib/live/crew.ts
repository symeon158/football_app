/**
 * How friends come together to play in one team, each their own man, against the computer. Like the
 * room of a live match between two (room.ts), but for up to four, and one of them is more than the
 * others: the match runs on the device of the host (crew-sync.ts), who has a line to everybody else.
 *
 * What is said over the desk, a channel only the members of this crew may enter:
 *
 *   here   "I am here": who, on which page, ready or not, in which match. The guests say it again and
 *          again, the host answers. So a lost message does no harm.
 *   go     from the host: this match has begun. What it is (the teams, who plays whom) every device
 *          asks the server.
 *   line   sets up the line between the host and one guest (link.ts), or carries it.
 *   tell   the host has lost the match (the page was loaded again) and asks the guest who knows most of it,
 *   again  who answers with everything that has been pressed.
 *   chat, voice, bye   as in room.ts; the sound itself never comes by here.
 *   out    the host has sent somebody away.
 *
 * Whoever leaves does not end the match, the computer plays their man until they are back. Only
 * without the host there is no match.
 */
import { z } from "zod";

import { Tape } from "../play/controls";
import { longest, PLAY_VERSION, type Fixture } from "../play/record";
import { Follow, Lead } from "./crew-sync";
import { Link, type Desk, type OpenDesk, type Way } from "./link";
import { CHAT_MAX, GONE, KNOCK, type Mood } from "./room";

/** How the match behaves, and how the devices talk. */
export const CREW_VERSION = `${PLAY_VERSION}/c1`;

const page = z.string().min(1).max(60);
const hereSchema = z.object({
  /** `born`: when this page was opened. */
  page, born: z.number(), who: z.uuid(), version: z.string().max(40), ready: z.boolean(), aside: z.boolean(), started: z.uuid().nullable(), back: z.uuid().nullable(),
  have: z.number().int().nonnegative(), mood: z.enum(["playing", "paused", "away"]),
});
type Here = z.infer<typeof hereSchema>;
const goSchema = z.object({ to: page.nullable(), match: z.uuid() });
const lineSchema = z.object({ to: page, from: page, kind: z.string().max(20), data: z.unknown() });
const tellSchema = z.object({ to: page, from: page, match: z.uuid() });
const againSchema = z.object({ to: page, part: z.number().int().min(0).max(80), of: z.number().int().min(1).max(80), text: z.string().max(60_000) });
const chatSchema = z.object({ who: z.uuid(), text: z.string().trim().min(1).max(CHAT_MAX) });
const voiceSchema = z.object({ to: z.uuid(), from: z.uuid(), data: z.unknown() });

/** A match that has begun, as the server knows it. `players`: the users in the order of \`fixture.crew\`, the host first. */
export type CrewMatch = { id: string; fixture: Fixture; players: string[] };
/** `elsewhere`: the same user has opened the room on another page. `out`: the host has sent them away. */
export type CrewEnding = "left" | "gone" | "version" | "server" | "elsewhere" | "out";
export type Friend = { who: string; page: string; ready: boolean; /** Their page is from before an update. */ old: boolean; /** They are in a match right now. */ playing: boolean };
export type CrewState =
  | { at: "lobby"; ready: boolean; friends: Friend[]; /** On the way into a match. */ busy: boolean }
  | { at: "match"; match: CrewMatch; seat: number; sync: Lead | Follow; /** How the host is reached (of a guest), or how the guests are (of the host). */ ways: (Way | null)[]; /** What the host is doing. */ mood: Mood }
  | { at: "ended"; why: CrewEnding };

/** So long a host who has lost the match waits for those who still know it, and guests for their host (milliseconds). */
const RECALL = 2500, LOST = 90_000;
/** Whoever leaves in the last moments: what they pressed until then may still be on its way. */
const LAST_WORDS = 2500;
/** One message on the channel may not be larger than this (characters). */
const PIECE = 50_000;
const FLOOD = 6, FLOOD_TIME = 5000;

type Line = Pick<Link, "way" | "open" | "hear" | "send" | "close">;
type Options = {
  me: string;
  host: string;
  onState: (s: CrewState) => void;
  /** Somebody has come in or left: these users are here now (the server knows who they are). */
  onFriends?: (who: string[]) => void;
  /** The host asks the server for a match with these friends. A text: it can't begin, and why. */
  kickoff?: (who: string[]) => Promise<CrewMatch | string>;
  /** A guest asks the server for the match that has begun. */
  load?: (match: string) => Promise<CrewMatch | string>;
  onProblem?: (why: string) => void;
  onOver?: () => void;
  onChat?: (who: string, text: string) => void;
  onVoice?: (from: string, data: unknown) => void;
  /** The host: a match that had not ended when this page was opened. Perhaps the others are still in it. */
  running?: CrewMatch | null;
  /** A guest who has left the match on purpose is not taken back at once. */
  aside?: boolean;
  /** For tests: this way and no other. */
  only?: Way;
  link?: (caller: boolean, events: ConstructorParameters<typeof Link>[1], only?: Way, every?: number) => Line;
};

export class Crew {
  state: CrewState = { at: "lobby", ready: false, friends: [], busy: false };
  readonly page = crypto.randomUUID();
  private readonly born = Math.round(performance.timeOrigin + performance.now());
  private desk: Desk | null = null;
  private closed = false;
  private over = false;
  private ready = false;
  private busy = false;
  private aside: boolean;
  private mood: Mood = "playing";
  /** The match a host tries to get back into. */
  private back: CrewMatch | null;
  private pieces: string[] = [];
  /** Who is here, by user. */
  private readonly friends = new Map<string, Here & { at: number }>();
  /** By page: the host has one to every guest, a guest one to the host. */
  private readonly lines = new Map<string, { seat: number; line: Line }>();
  private heard = 0;
  private told = -Infinity;
  private lost = false;
  private said: number[] = [];
  private spoken: number[] = [];
  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  constructor(private readonly o: Options) {
    this.back = this.leads ? (o.running ?? null) : null;
    this.busy = this.back !== null;
    this.aside = o.aside ?? false;
    this.state = { at: "lobby", ready: false, friends: [], busy: this.busy };
  }
  /** This device keeps the pace. */
  get leads() {
    return this.o.me === this.o.host;
  }

  async enter(open: OpenDesk) {
    this.o.onState(this.state);
    try {
      const desk = await open((kind, data) => this.message(kind, data));
      if (this.closed) return desk.close();
      this.desk = desk;
      this.say();
      this.timers.push(setInterval(() => this.watch(), KNOCK));
      if (this.back) this.timers.push(setTimeout(() => this.recall(), RECALL));
    } catch {
      this.end("server");
    }
  }

  setReady(ready: boolean) {
    if (this.state.at !== "lobby") return;
    this.ready = ready;
    this.lobby();
    this.say();
  }
  /** A guest who had left wants to be in it again. */
  comeIn() {
    this.aside = false;
    this.say();
  }

  /** The host: off we go, with everybody who is ready. */
  async start() {
    if (this.state.at !== "lobby" || !this.leads || this.busy || !this.o.kickoff) return;
    const who = this.state.friends.filter((f) => f.ready).map((f) => f.who);
    if (who.length === 0) return;
    this.busy = true;
    this.lobby();
    const match = await this.o.kickoff([this.o.me, ...who]).catch(() => "The match could not be started. Please try again.");
    this.busy = false;
    if (this.closed) return;
    if (typeof match === "string") {
      this.lobby();
      return this.o.onProblem?.(match);
    }
    this.begin(match);
    this.desk?.send("go", { to: null, match: match.id });
  }

  private begin(match: CrewMatch, past?: number[][]) {
    const seat = match.players.indexOf(this.o.me), n = match.players.length;
    if (seat < 0 || (seat === 0) !== this.leads || this.closed) return;
    this.busy = false;
    this.back = null;
    this.heard = performance.now();
    const sync = this.leads ? new Lead(n, past) : new Follow(n, seat);
    this.move({ at: "match", match, seat, sync, ways: Array.from({ length: this.leads ? n - 1 : 1 }, () => null), mood: "playing" });
    if (sync instanceof Lead) {
      // (Who has left in the meantime is not waited for.)
      match.players.forEach((who, i) => i > 0 && !this.friends.has(who) && sync.renew(i, true));
      for (const f of this.friends.values()) this.connectTo(f);
    } else this.toHost();
    this.say();
  }

  /** The line between the host and one guest. Their messages about it are for these two only. */
  private newLine(to: string, seat: number) {
    const { o } = this, every = this.state.at === "match" ? 60 + 30 * (this.state.match.players.length - 1) : undefined;
    const events: ConstructorParameters<typeof Link>[1] = {
      onOpen: (way) => this.lines.get(to)?.line === line && this.opened(this.leads ? seat - 1 : 0, way),
      onText: (text) => this.lines.get(to)?.line === line && this.hear(seat, text),
    };
    const line: Line = o.link ? o.link(this.leads, events, o.only, every) : new Link(this.leads, events, o.only, every);
    this.lines.set(to, { seat, line });
    const desk: Desk = { send: (kind, data) => this.desk?.send("line", { to, from: this.page, kind, data }) ?? false, close: () => {} };
    line.open(desk).catch((e) => console.warn("The direct line could not be set up.", e)); // (then it goes over the desk)
  }
  private hangUp(which: (seat: number) => boolean) {
    for (const [to, { seat, line }] of [...this.lines]) if (which(seat)) {
      line.close();
      this.lines.delete(to);
    }
  }
  /** The host: this guest has the match on the screen. */
  private connectTo(f: Here) {
    const s = this.state;
    if (s.at !== "match" || !(s.sync instanceof Lead) || f.started !== s.match.id || this.lines.has(f.page)) return;
    const seat = s.match.players.indexOf(f.who);
    if (seat < 1) return;
    this.hangUp((x) => x === seat);
    s.sync.renew(seat);
    this.newLine(f.page, seat);
  }
  /** A guest: to the page the host is on now. */
  private toHost() {
    const host = this.friends.get(this.o.host);
    if (!host || this.lines.has(host.page)) return;
    this.hangUp(() => true);
    this.newLine(host.page, 0);
  }
  private opened(i: number, way: Way) {
    if (this.state.at === "match") this.move({ ...this.state, ways: this.state.ways.map((w, k) => (k === i ? way : w)) });
  }

  private say() {
    const s = this.state, started = s.at === "match" && !this.over ? s.match.id : null;
    const here: Here = {
      page: this.page, born: this.born, who: this.o.me, version: CREW_VERSION, ready: this.ready && !this.busy, aside: this.aside, started, back: this.back?.id ?? null,
      have: s.at === "match" && s.sync instanceof Follow ? s.sync.known : 0, mood: this.mood,
    };
    this.told = performance.now();
    this.desk?.send("here", here);
  }

  private watch() {
    const now = performance.now(), s = this.state;
    if (s.at === "lobby") {
      const before = this.friends.size;
      for (const [who, f] of this.friends) if (now - f.at > GONE) this.friends.delete(who);
      if (this.friends.size < before) this.news();
      this.lobby();
      if (!this.leads) this.say();
    } else if (s.at === "match" && !this.over) {
      if (this.leads) return this.mood === "playing" ? undefined : this.say();
      if (now - this.heard > LOST) return this.end("gone");
      if (now - this.heard > KNOCK) this.say();
    }
  }

  private message(kind: string, data: unknown) {
    if (this.closed) return;
    const read = <T>(schema: z.ZodType<T>) => schema.safeParse(data).data;
    switch (kind) {
      case "chat": {
        const line = read(chatSchema), now = performance.now();
        this.said = this.said.filter((at) => now - at < FLOOD_TIME);
        if (!line || line.who === this.o.me || this.said.length >= FLOOD * 2) return;
        this.said.push(now);
        return this.o.onChat?.(line.who, line.text);
      }
      case "voice": {
        const m = read(voiceSchema);
        return m && m.to === this.o.me ? this.o.onVoice?.(m.from, m.data) : undefined;
      }
    }
    if (this.state.at === "ended") return;
    switch (kind) {
      case "here": {
        const here = read(hereSchema);
        if (here?.who !== this.o.me) return here && this.met(here);
        // Me, on another page: the one opened last goes on.
        return here.born > this.born || (here.born === this.born && here.page > this.page) ? this.end("elsewhere") : this.say();
      }
      case "bye": return typeof data === "string" ? this.left(data) : undefined;
      case "out": return data === this.o.me && !this.leads ? this.end("out") : undefined;
      case "go": {
        const go = read(goSchema);
        return go && (go.to === null || go.to === this.page) ? void this.follow(go.match) : undefined;
      }
      case "line": {
        const m = read(lineSchema);
        return m && m.to === this.page ? void this.lines.get(m.from)?.line.hear(m.kind, m.data) : undefined;
      }
      case "tell": {
        const m = read(tellSchema);
        return m && m.to === this.page ? this.retell(m.from, m.match) : undefined;
      }
      case "again": {
        const piece = read(againSchema);
        return piece && piece.to === this.page && this.back ? this.restore(piece) : undefined;
      }
    }
  }

  private met(here: Here) {
    const s = this.state, known = this.friends.get(here.who)?.page === here.page, host = here.who === this.o.host, now = performance.now();
    if (host && here.version !== CREW_VERSION) return this.end("version");
    this.friends.set(here.who, { ...here, at: now });
    if (!known) this.news();
    if (s.at === "lobby") {
      this.lobby();
      // (The newcomer has to hear of everybody, the others that the host is still there.)
      if (!known || (this.leads && now - this.told > KNOCK / 2)) this.say();
      return;
    }
    if (s.at !== "match" || this.over) return;
    if (this.leads) {
      if (here.version !== CREW_VERSION || !s.match.players.includes(here.who)) return known ? undefined : this.say();
      if (here.started === s.match.id) this.connectTo(here);
      else if (!here.aside) this.desk?.send("go", { to: here.page, match: s.match.id });
      // (Guests only say this while they have not found me.)
      if (!known || now - this.told > KNOCK / 2) this.say();
      return;
    }
    if (!host) return;
    if (here.started !== s.match.id && here.back !== s.match.id) return this.lose(); // (in the waiting room, on purpose)
    this.heard = now;
    if (!this.lines.has(here.page)) {
      // The host has loaded the page again: a new line, and what I know of the match.
      (s.sync as Follow).renew();
      this.move({ ...s, ways: [null], mood: here.mood });
      this.toHost();
      this.say();
    } else if (s.mood !== here.mood) this.move({ ...s, mood: here.mood });
  }

  /** Somebody has left their page, on purpose. */
  private left(from: string) {
    const f = [...this.friends.values()].find((x) => x.page === from), s = this.state;
    if (!f) return;
    this.friends.delete(f.who);
    this.news();
    if (s.at === "lobby") return this.lobby();
    if (s.at !== "match") return;
    if (s.sync instanceof Lead) {
      const seat = s.match.players.indexOf(f.who);
      if (seat < 1) return;
      this.hangUp((x) => x === seat);
      s.sync.renew(seat, true);
    } else if (f.who === this.o.host) this.lose();
  }
  /** The host has gone. If the match is as good as over, it still ends as it should. */
  private lose() {
    if (this.lost) return;
    this.lost = true;
    this.timers.push(setTimeout(() => this.over || this.end("left"), LAST_WORDS));
  }

  /** The match the host has begun. */
  private async follow(id: string) {
    if (this.leads || this.aside || this.busy || this.state.at !== "lobby" || !this.o.load) return;
    this.busy = true;
    this.lobby();
    const match = await this.o.load(id).catch(() => "The match could not be loaded. Trying again…");
    this.busy = false;
    if (this.closed || this.state.at !== "lobby") return;
    if (typeof match !== "string") return this.begin(match);
    this.lobby();
    this.o.onProblem?.(match);
  }

  /** The host was in the middle of a match: is anybody still in it? Whoever knows most of it tells it. */
  private recall() {
    const id = this.back?.id;
    if (!id || this.state.at !== "lobby") return;
    const best = [...this.friends.values()].filter((f) => f.started === id).sort((a, b) => b.have - a.have)[0];
    if (!best) return this.giveUp();
    this.desk?.send("tell", { to: best.page, from: this.page, match: id });
    this.timers.push(setTimeout(() => this.back && this.giveUp(), RECALL * 4));
  }
  private giveUp() {
    this.back = null;
    this.busy = false;
    this.lobby();
    this.say();
  }
  private retell(to: string, match: string) {
    const s = this.state;
    if (s.at !== "match" || s.match.id !== match || !this.desk) return;
    const all = s.sync.tapes().join("|"), of = Math.max(1, Math.ceil(all.length / PIECE));
    for (let part = 0; part < of; part++) this.desk.send("again", { to, part, of, text: all.slice(part * PIECE, (part + 1) * PIECE) });
  }
  private restore({ part, of, text }: z.infer<typeof againSchema>) {
    const match = this.back!;
    if (part === 0) this.pieces = [];
    if (part !== this.pieces.length) return;
    this.pieces.push(text);
    if (this.pieces.length < of) return;
    const tapes = this.pieces.join("").split("|").map((t) => Tape.from(t, true)), ticks = tapes[0]?.ticks ?? 0;
    if (tapes.length !== match.players.length || ticks > longest(match.fixture) || tapes.some((t) => t?.ticks !== ticks)) return this.giveUp();
    this.begin(match, tapes.map((t) => {
      const code = t!.player();
      return Array.from({ length: ticks }, (_, i) => code(i));
    }));
  }

  private hear(seat: number, text: string) {
    const s = this.state, now = performance.now();
    if (this.closed || s.at !== "match") return;
    this.heard = now;
    if (s.sync instanceof Lead) return text === "away" ? s.sync.quiet(seat) : s.sync.receive(seat, text, now);
    if (text === "away") return s.mood === "away" ? undefined : this.move({ ...s, mood: "away" });
    s.sync.receive(text, now);
  }

  /** What the others have to know, after every picture. */
  send(now: number) {
    const s = this.state;
    if (s.at !== "match") return;
    for (const { seat, line } of this.lines.values()) {
      const text = s.sync instanceof Lead ? s.sync.packet(seat, now) : s.sync.packet(now);
      if (text !== null) line.send(text, now);
    }
  }

  /** What the host is doing: the match stands still by itself, this tells the others why. */
  setMood(mood: Mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    if (this.state.at === "match" && !this.over && this.leads) this.say();
  }

  /** A line for the others; false when it could not be sent. */
  chat(text: string): boolean {
    const line = chatSchema.safeParse({ who: this.o.me, text }), now = performance.now();
    this.spoken = this.spoken.filter((at) => now - at < FLOOD_TIME * 1.2);
    if (!line.success || this.closed || this.spoken.length >= FLOOD - 1 || !this.desk?.send("chat", line.data)) return false;
    this.spoken.push(now);
    return true;
  }
  /** For the voice line to one of them. */
  voice(to: string, data: unknown) {
    if (!this.closed) this.desk?.send("voice", { to, from: this.o.me, data });
  }
  /** The host does not want them in the team. (The server has struck them off already.) */
  sendAway(who: string) {
    if (!this.leads || !this.friends.delete(who)) return;
    this.desk?.send("out", who);
    this.news();
    this.lobby();
  }
  private news() {
    this.o.onFriends?.([...this.friends.keys()]);
  }

  /** Full time on this device. */
  finish() {
    if (this.over) return;
    this.over = true;
    this.o.onOver?.();
  }

  private lobby() {
    if (this.state.at !== "lobby") return;
    const friends = [...this.friends.values()].map(({ who, page, ready, version, started, back }) => ({ who, page, ready: ready && version === CREW_VERSION, old: version !== CREW_VERSION, playing: (started ?? back) !== null }));
    const next: CrewState = { at: "lobby", ready: this.ready, friends, busy: this.busy };
    if (JSON.stringify(next) !== JSON.stringify(this.state)) this.move(next);
  }
  private move(s: CrewState) {
    if (this.closed) return;
    this.state = s;
    this.o.onState(s);
  }
  private end(why: CrewEnding) {
    if (this.closed || this.state.at === "ended") return;
    this.move({ at: "ended", why });
    this.timers.forEach(clearTimeout);
    this.hangUp(() => true);
  }

  /** The page goes away, perhaps only to be loaded again. */
  hide() {
    if (this.state.at !== "match") return this.bye();
    if (this.leads) this.setMood("away");
    this.away();
  }
  /** Nobody looks at this page for now: a guest's player is the computer's at once. */
  away() {
    for (const { line } of this.lines.values()) line.send("away", performance.now()); // (a page that is closing often no longer reaches the channel)
  }
  bye() {
    this.desk?.send("bye", this.page);
  }
  close() {
    if (this.closed) return;
    this.bye();
    this.closed = true;
    this.timers.forEach(clearTimeout);
    this.hangUp(() => true);
    this.desk?.close();
  }
}
