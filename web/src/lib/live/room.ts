/**
 * How two people come together for a live match: they meet at the desk, the host arranges the match
 * (both teams, the seed) and sends it over, and once there is a line between them both start. Nobody
 * has to give a signal: a step is only played when the input of both sides for it is there.
 */
import { z } from "zod";

import type { Side } from "../match3d/director";
import { PLAY_VERSION, type Fixture } from "../play/record";
import type { PlayTeam } from "../play/team";
import { Link, type Desk, type OpenDesk, type Way } from "./link";
import { delayFor, Lockstep } from "./lockstep";

const rating = z.number().min(0).max(99);
/** A team that comes from the other computer. (A match that counts will get both from the server.) */
export const teamSchema = z.object({
  name: z.string().min(1).max(60),
  tactic: z.enum(["balanced", "attacking", "defensive"]).optional(),
  slots: z.array(z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) })).length(11),
  cards: z.array(z.object({
    name: z.string().max(80), overall: rating, pace: rating, shooting: rating, passing: rating, dribbling: rating, defending: rating, physicality: rating,
    id: z.string().max(60).nullish(), position: z.string().max(5).optional(),
  })).min(11).max(30),
});
const arranged = z.object({
  version: z.string(),
  fixture: z.object({ play: z.literal(1), two: z.literal(true), seed: z.number().int().nonnegative(), level: z.literal("normal"), minutes: z.number().min(0.2).max(20), home: teamSchema, away: teamSchema }),
});

export type RoomState =
  | { at: "waiting" }
  | { at: "connecting" }
  | { at: "ready"; fixture: Fixture; sync: Lockstep; way: Way }
  | { at: "failed"; why: string };

const PINGS = 8;

export class Room {
  state: RoomState = { at: "waiting" };
  private readonly link: Link;
  private desk: Desk | null = null;
  private fixture: Fixture | null = null;
  private trips: number[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private closed = false;

  constructor(
    readonly side: Side,
    private readonly team: PlayTeam,
    private readonly terms: { seed: number; minutes: number },
    private readonly onState: (s: RoomState) => void,
    only?: Way,
  ) {
    this.link = new Link(side === "home", { onOpen: (way) => this.opened(way), onText: (t) => this.hear(t) }, only);
  }

  async enter(open: OpenDesk) {
    try {
      const desk = await open((kind, data) => this.message(kind, data));
      if (this.closed) return desk.close();
      this.desk = desk;
      // The guest knocks until the host has answered.
      if (this.side === "away") {
        const knock = () => this.fixture ?? desk.send("hello", this.team);
        knock();
        this.timers.push(setInterval(knock, 1000));
      }
    } catch {
      this.fail("No connection to the server.");
    }
  }

  private message(kind: string, data: unknown) {
    const desk = this.desk;
    if (!desk || this.closed) return;
    if (kind === "hello" && this.side === "home") {
      // (The answer may have got lost: whoever knocks again gets the same one.)
      if (!this.fixture) {
        const team = teamSchema.safeParse(data);
        if (!team.success) return;
        this.fixture = { play: 1, two: true, seed: this.terms.seed, level: "normal", minutes: this.terms.minutes, home: this.team, away: team.data };
        this.go({ at: "connecting" });
        desk.send("match", { version: PLAY_VERSION, fixture: this.fixture });
        void this.link.open(desk);
      } else desk.send("match", { version: PLAY_VERSION, fixture: this.fixture });
    } else if (kind === "match" && this.side === "away" && !this.fixture) {
      const match = arranged.safeParse(data);
      if (!match.success || match.data.version !== PLAY_VERSION) return this.fail("The two devices have different versions of the game. Reload the page on both.");
      this.fixture = match.data.fixture;
      this.go({ at: "connecting" });
      void this.link.open(desk);
    } else void this.link.hear(kind, data);
  }

  /** The line stands: how long does a message take? */
  private opened(way: Way) {
    if (this.state.at === "ready") return this.go({ ...this.state, way });
    const ping = () => this.state.at === "connecting" && this.link.send(`ping;${performance.now()}`, performance.now());
    ping();
    this.timers.push(setInterval(ping, 100));
  }

  private hear(text: string) {
    const now = performance.now();
    if (text.startsWith("ping;")) return this.link.send(`pong;${text.slice(5)}`, now);
    if (text.startsWith("pong;")) {
      const trip = now - Number(text.slice(5));
      if (this.state.at !== "connecting" || !(trip >= 0) || !this.fixture || !this.link.way) return;
      this.trips.push(trip);
      if (this.trips.length < PINGS) return;
      const usual = this.trips.sort((a, b) => a - b)[PINGS - 2]; // (rather one of the slow ones)
      return this.go({ at: "ready", fixture: this.fixture, sync: new Lockstep(this.side, delayFor(usual)), way: this.link.way });
    }
    if (this.state.at === "ready") this.state.sync.receive(text, now);
  }

  /** Tells the other side what my user presses. */
  send(now: number) {
    if (this.state.at === "ready") this.link.send(this.state.sync.packet(now), now);
  }

  private go(s: RoomState) {
    if (this.closed) return;
    this.state = s;
    this.onState(s);
  }
  private fail(why: string) {
    this.go({ at: "failed", why });
  }

  close() {
    this.closed = true;
    this.timers.forEach(clearInterval);
    this.link.close();
    this.desk?.close();
  }
}
