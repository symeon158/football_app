import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { A, IDLE, pack } from "../play/controls";
import type { Fixture } from "../play/record";
import type { Desk, LinkEvents, OpenDesk } from "./link";
import { LIVE_VERSION, Room, type RoomState } from "./room";

const team = (name: string) => ({ name, slots: [], cards: [] });
const fixture = { play: 1, two: true, seed: 7, level: "normal", minutes: 3, home: team("Home"), away: team("Away") } as Fixture;

/** A desk for everybody who comes to it; `lose` says which messages never arrive. */
function office() {
  const all = new Set<(kind: string, data: unknown) => void>(), said: string[] = [];
  const o = { said, lose: (() => false) as (kind: string) => boolean, open: (async (hear) => {
    all.add(hear);
    const desk: Desk = {
      send: (kind, data) => {
        said.push(kind);
        if (o.lose(kind)) return false;
        for (const other of all) if (other !== hear) setTimeout(() => all.has(other) && other(kind, structuredClone(data)), 20);
        return true;
      },
      close: () => void all.delete(hear),
    };
    return desk;
  }) as OpenDesk, say: (kind: string, data: unknown) => all.forEach((hear) => hear(kind, data)) };
  return o;
}
/** A line that goes over the desk, as the real one does when there is no direct way. */
const line = (_: boolean, events: LinkEvents) => {
  let desk: Desk | null = null;
  return {
    way: null as "relay" | null,
    async open(d: Desk) { desk = d; this.way = "relay"; events.onOpen("relay"); },
    async hear(kind: string, data: unknown) { if (kind === "text") events.onText(String(data)); return undefined; },
    send: (text: string) => desk?.send("text", text),
    close: () => {},
  };
};

function person(o: ReturnType<typeof office>, side: "home" | "away", known = true, kickoff?: () => Promise<{ match: string; seed: number } | string>, back = false) {
  const p = { chat: [] as string[], problems: [] as string[], states: [] as RoomState[], guest: 0, room: null as unknown as Room, get now() { return p.states.at(-1)!; } };
  p.room = new Room(side, { onState: (s) => p.states.push(s), onGuest: () => p.guest++, link: line, kickoff, onProblem: (why) => p.problems.push(why), back, onChat: (t) => p.chat.push(t) });
  if (known) p.room.arrange(fixture);
  void p.room.enter(o.open);
  return p;
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("the waiting room", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"] }));
  afterEach(() => void vi.useRealTimers());

  const both = async (o = office()) => {
    const host = person(o, "home"), guest = person(o, "away");
    await pass(100);
    host.room.setReady(true);
    guest.room.setReady(true);
    return { o, host, guest };
  };

  it("starts the same match on both when both are ready, and not before", async () => {
    const o = office(), host = person(o, "home"), guest = person(o, "away");
    await pass(100);
    expect(host.now).toEqual({ at: "lobby", ready: false, here: true, theyReady: false });
    guest.room.setReady(true);
    await pass(5000);
    expect(host.now).toEqual({ at: "lobby", ready: false, here: true, theyReady: true });
    host.room.setReady(true);
    await pass(1500);
    for (const p of [host, guest]) expect(p.now).toMatchObject({ at: "match", way: "relay", fixture });
  });

  it("the host waits quietly, and hears when somebody has come in", async () => {
    const o = office(), host = person(o, "home", false);
    await pass(60_000);
    expect(o.said).toEqual(["here"]);
    const guest = person(o, "away");
    guest.room.setReady(true);
    host.room.setReady(true);
    await pass(200);
    expect(host.guest).toBeGreaterThan(0);
    expect(host.now.at).toBe("lobby"); // no teams yet
    host.room.arrange(fixture);
    await pass(5000);
    expect([host.now.at, guest.now.at]).toEqual(["match", "match"]);
  });

  it("who changes their mind is not dragged onto the pitch", async () => {
    const o = office(), host = person(o, "home"), guest = person(o, "away");
    await pass(100);
    guest.room.setReady(true);
    await pass(100);
    guest.room.setReady(false);
    await pass(100);
    host.room.setReady(true);
    await pass(8000);
    expect([host.now.at, guest.now.at]).toEqual(["lobby", "lobby"]);
  });

  it("a lost message only costs time", async () => {
    let n = 0;
    const o = office();
    o.lose = (kind) => kind !== "text" && kind !== "bye" && n++ % 2 === 0;
    const { host, guest } = await both(o);
    await pass(30_000);
    expect([host.now.at, guest.now.at]).toEqual(["match", "match"]);
  });

  it("shows who has gone, with and without a goodbye", async () => {
    const o = office(), host = person(o, "home"), guest = person(o, "away");
    await pass(100);
    guest.room.close();
    await pass(100);
    expect(host.now).toMatchObject({ at: "lobby", here: false });
    const back = person(o, "away");
    await pass(100);
    expect(host.now).toMatchObject({ here: true });
    o.lose = () => true;
    await pass(15_000);
    expect(host.now).toMatchObject({ here: false });
    expect(back.now).toMatchObject({ here: false });
  });

  it("leaving or reloading ends the match for the other one, but not after full time", async () => {
    const one = await both();
    await pass(2000);
    one.guest.room.close();
    person(one.o, "away"); // back in the waiting room
    await pass(1000);
    expect(one.host.now.at).toBe("match"); // (what was pressed last may still arrive)
    await pass(2000);
    expect(one.host.now).toEqual({ at: "ended", why: "left" });

    const two = await both();
    await pass(2000);
    two.o.lose = (kind) => kind === "bye" || kind === "text"; // no goodbye
    two.guest.room.close();
    person(two.o, "away");
    await pass(3000);
    expect(two.host.now).toEqual({ at: "ended", why: "left" });

    const three = await both();
    await pass(2000);
    three.host.room.finish();
    three.guest.room.close();
    person(three.o, "away");
    await pass(5000);
    expect(three.host.now.at).toBe("match");
  });

  /** Plays on both devices for a while; the home side keeps a button pressed now and then. */
  const play = async (people: ReturnType<typeof person>[], ms: number) => {
    for (let t = 0; t < ms; t += 16) {
      for (const { room } of people) if (room.state.at === "match") {
        const { sync } = room.state;
        sync.next(() => (room.side === "home" && sync.turn % 40 < 5 ? pack(0, 0, A) : IDLE), performance.now());
        room.send(performance.now());
      }
      await pass(16);
    }
  };
  /** The page is loaded again: its last word, and then it no longer exists. */
  const reload = ({ room }: ReturnType<typeof person>) => {
    room.hide();
    Object.assign(room, { closed: true, desk: null });
  };
  const turn = (p: ReturnType<typeof person>) => (p.now.at === "match" ? p.now.sync.turn : -1);

  it.each(["home", "away"] as const)("the %s side loads the page again and comes back to where the match was", async (side) => {
    const { o, host, guest } = await both();
    await pass(1500);
    await play([host, guest], 6000);
    const [stays, goes] = side === "home" ? [guest, host] : [host, guest], before = turn(stays);
    expect(before).toBeGreaterThan(100);
    reload(goes);
    await play([stays], 2000);
    expect(stays.now).toMatchObject({ at: "match", them: "away" });
    const back = person(o, side, true, undefined, true);
    await play([stays], 3000);
    expect(back.now).toMatchObject({ at: "match", fixture: { seed: 7 } });
    expect(stays.now).toMatchObject({ at: "match", them: "playing" });
    const s = stays.now, b = back.now;
    if (s.at !== "match" || b.at !== "match") throw new Error("not playing");
    expect(b.sync.turn).toBeGreaterThanOrEqual(before);
    for (let i = 0; i < before; i++) expect(b.sync.past(i)).toEqual(s.sync.past(i));
    const from = turn(stays);
    await play([stays, back], 4000);
    expect(turn(stays)).toBeGreaterThan(from + 60);
    for (let i = 0; i < Math.min(turn(stays), turn(back)); i++) expect(b.sync.past(i)).toEqual(s.sync.past(i));
  });

  it.each(["home", "away"] as const)("the %s side comes back at once, and knows the other one by what they sent", async (side) => {
    const { o, host, guest } = await both();
    await pass(1500);
    await play([host, guest], 4000);
    const [stays, goes] = side === "home" ? [guest, host] : [host, guest];
    reload(goes);
    const back = person(o, side, true, undefined, true);
    await play([stays, back], 2000);
    stays.room.setMood("paused"); // (perhaps the first "here" the new page hears)
    await play([stays, back], 4000);
    expect(back.now).toMatchObject({ at: "match", them: "paused" });
    expect(stays.now.at).toBe("match");
  });

  it("comes back even when the first answer is lost", async () => {
    const { o, host, guest } = await both();
    await pass(1500);
    await play([host, guest], 3000);
    reload(guest);
    let lost = 0;
    o.lose = (kind) => kind === "again" && lost++ < 1;
    const back = person(o, "away", true, undefined, true);
    await play([host], 12_000);
    expect(lost).toBeGreaterThan(1);
    expect(back.now.at).toBe("match");
  });

  it("says when somebody pauses, and waits as long as it takes", async () => {
    const { host, guest } = await both();
    await pass(1500);
    await play([host, guest], 2000);
    guest.room.setMood("paused");
    await play([host], 40_000);
    expect(host.now).toMatchObject({ at: "match", them: "paused" });
    guest.room.setMood("playing");
    const from = turn(host);
    await play([host, guest], 3000);
    expect(host.now).toMatchObject({ at: "match", them: "playing" });
    expect(turn(host)).toBeGreaterThan(from + 60);
  });

  it("carries the chat in every state, but no floods and nothing endless", async () => {
    const { o, host, guest } = await both();
    expect(host.room.chat("  Good luck!  ")).toBe(true);
    await pass(1500);
    expect(guest.room.chat("You too")).toBe(true);
    await pass(100);
    expect([guest.chat, host.chat]).toEqual([["Good luck!"], ["You too"]]);
    expect(host.room.chat("   ")).toBe(false);
    expect(host.room.chat("x".repeat(201))).toBe(false);
    o.say("chat", { text: "x".repeat(5000) });
    o.say("chat", "hello");
    const sent = Array.from({ length: 50 }, (_, i) => host.room.chat(`${i}`)).filter(Boolean).length;
    await pass(100);
    expect(guest.chat.length).toBe(1 + sent); // (what counts as sent does arrive)
    expect(sent).toBeLessThan(6);
    for (let i = 0; i < 50; i++) o.say("chat", { text: "!" });
    expect(guest.chat.length).toBeLessThan(8);
    guest.room.close();
    await pass(7000);
    expect(host.now.at).toBe("ended");
    expect(host.room.chat("Bye")).toBe(true);
  });

  const MATCH = "11111111-2222-4333-8444-555555555555";
  it("plays again with the number and the dice that the server gives", async () => {
    const { o, host, guest } = await both();
    await pass(2000);
    host.room.finish();
    guest.room.finish();
    host.room.close();
    guest.room.close();
    const h = person(o, "home", true, async () => ({ match: MATCH, seed: 99 })), g = person(o, "away", true, async () => "only the host asks");
    await pass(100);
    h.room.setReady(true);
    g.room.setReady(true);
    await pass(2000);
    expect(h.now).toMatchObject({ at: "match", id: MATCH, fixture: { seed: 99 } });
    expect(g.now).toMatchObject({ at: "match", id: MATCH, fixture: { seed: 99 } });
    // Whoever loads the page again still knows which match it is.
    await play([h, g], 2000);
    reload(g);
    const back = person(o, "away", true, undefined, true);
    await play([h, back], 4000);
    expect(back.now).toMatchObject({ at: "match", id: MATCH, fixture: { seed: 99 } });
  });

  it("says why the server does not start the match, and can try again", async () => {
    let asked = 0;
    const o = office(), h = person(o, "home", true, async () => (asked++ ? { match: MATCH, seed: 5 } : "Not now.")), g = person(o, "away");
    await pass(100);
    g.room.setReady(true);
    h.room.setReady(true);
    await pass(5000);
    expect(h.problems).toEqual(["Not now."]);
    expect(h.now).toMatchObject({ at: "lobby", ready: false, theyReady: true });
    h.room.setReady(true);
    await pass(2000);
    expect([h.now.at, g.now.at, asked]).toEqual(["match", "match", 2]);
  });

  it("does not start when somebody changes their mind while the server is asked", async () => {
    const o = office(), slow = () => new Promise<{ match: string; seed: number }>((r) => setTimeout(() => r({ match: MATCH, seed: 5 }), 1000));
    const h = person(o, "home", true, slow), g = person(o, "away");
    await pass(100);
    g.room.setReady(true);
    h.room.setReady(true);
    await pass(500);
    g.room.setReady(false);
    await pass(5000);
    expect([h.now.at, g.now.at]).toEqual(["lobby", "lobby"]);
  });

  it("does not start with another version of the game, and ignores nonsense", async () => {
    const o = office(), host = person(o, "home");
    await pass(100);
    for (const [kind, data] of [["here", null], ["here", { page: 5 }], ["go", { seed: "x" }], ["bye", {}], ["what", "ever"]] as const) o.say(kind, data);
    expect(host.now).toMatchObject({ at: "lobby", here: false });
    o.say("here", { page: "p", version: `${LIVE_VERSION}x`, ready: true, started: false });
    expect(host.now).toEqual({ at: "ended", why: "version" });
  });

  it("says so when there is no way to the server", async () => {
    const states: RoomState[] = [];
    await new Room("home", { onState: (s) => states.push(s), link: line }).enter(() => Promise.reject(new Error("no")));
    expect(states.at(-1)).toEqual({ at: "ended", why: "server" });
  });
});
