import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE, pack, Tape } from "../play/controls";
import type { Fixture } from "../play/record";
import { Crew, CREW_VERSION, type CrewMatch, type CrewState } from "./crew";
import { Follow, Lead } from "./crew-sync";
import type { Desk, LinkEvents, OpenDesk } from "./link";
import { Voices } from "./voices";
import type { Voice, VoiceMessage, VoiceView } from "./voice";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [HOST, ANA, BO, CLEO] = [1, 2, 3, 4].map(id), M1 = id(8);
const team = (name: string) => ({ name, slots: [], cards: [] });
const matchOf = (players: string[], n = M1): CrewMatch => ({ id: n, players, fixture: { play: 1, seed: 7, level: "normal", minutes: 3, home: team("Home"), away: team("Away"), crew: players.map((_, i) => i + 1) } as Fixture });

/** A desk for everybody who comes to it; `lose` says which messages never arrive. */
function office() {
  const all = new Set<(kind: string, data: unknown) => void>(), said: [string, unknown][] = [];
  const o = {
    said, lose: (() => false) as (kind: string) => boolean,
    open: (async (hear) => {
      all.add(hear);
      const desk: Desk = {
        send: (kind, data) => {
          said.push([kind, data]);
          if (o.lose(kind)) return false;
          for (const other of all) if (other !== hear) setTimeout(() => all.has(other) && other(kind, structuredClone(data)), 20);
          return true;
        },
        close: () => void all.delete(hear),
      };
      return desk;
    }) as OpenDesk,
    say: (kind: string, data: unknown) => all.forEach((hear) => hear(kind, data)),
  };
  return o;
}
/** A line that goes over the desk, as the real one does when there is no direct way. */
const line = (_: boolean, events: LinkEvents) => {
  let desk: Desk | null = null, closed = false;
  return {
    way: null as "relay" | null,
    async open(d: Desk) { desk = d; this.way = "relay"; events.onOpen("relay"); },
    async hear(kind: string, data: unknown) { if (kind === "text" && !closed) events.onText(String(data)); return undefined; },
    send: (text: string) => closed || desk?.send("text", text),
    close: () => { closed = true; },
  };
};

type Server = { matches: Map<string, CrewMatch>; next: string; refuse?: string };
function person(o: ReturnType<typeof office>, server: Server, me: string, more: Partial<ConstructorParameters<typeof Crew>[0]> = {}) {
  const p = { chat: [] as string[], problems: [] as string[], states: [] as CrewState[], news: 0, crew: null as unknown as Crew, get now() { return p.states.at(-1)!; }, get sync() { return (p.now as Extract<CrewState, { at: "match" }>).sync; } };
  p.crew = new Crew({
    me, host: HOST, link: line, onState: (s) => p.states.push(s), onFriends: () => p.news++, onChat: (who, text) => p.chat.push(`${who.at(-1)}: ${text}`), onProblem: (why) => p.problems.push(why),
    kickoff: async (players) => {
      if (server.refuse) return server.refuse;
      const m = matchOf(players, server.next);
      server.matches.set(m.id, m);
      return m;
    },
    load: async (match) => server.matches.get(match) ?? "Not found.",
    ...more,
  });
  void p.crew.enter(o.open);
  return p;
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const world = () => ({ o: office(), server: { matches: new Map(), next: M1 } as Server });

/** Their page is gone, and nobody hears of it. */
function vanish(p: ReturnType<typeof person>) {
  const c = p.crew as unknown as { closed: boolean; timers: ReturnType<typeof setTimeout>[] };
  c.closed = true;
  c.timers.forEach(clearTimeout);
}

/** Everybody shows pictures for so long; the host plays so many steps. */
async function run(all: ReturnType<typeof person>[], ms: number) {
  for (let t = 0; t < ms; t += 50) {
    for (const p of all) if (p.now.at === "match") {
      const { sync } = p, now = performance.now();
      if (sync instanceof Lead) for (let i = 0; i < 3; i++) sync.next(() => IDLE, now);
      else {
        for (let i = 0; i < 3; i++) sync.press(pack(1, 0, 0));
        while (sync.next(now));
      }
      p.crew.send(now);
    }
    await pass(50);
  }
}
async function playing(...friends: string[]) {
  const w = world(), host = person(w.o, w.server, HOST), guests = friends.map((f) => person(w.o, w.server, f));
  await pass(200);
  guests.forEach((g) => g.crew.setReady(true));
  await pass(100);
  await host.crew.start();
  await pass(300);
  return { ...w, host, guests };
}

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"] }));
afterEach(() => void vi.useRealTimers());

describe("the waiting room of friends", () => {
  it("everybody sees everybody, and who is ready", async () => {
    const { o, server } = world(), host = person(o, server, HOST), ana = person(o, server, ANA);
    await pass(100);
    const bo = person(o, server, BO);
    await pass(200);
    const seen = (p: typeof host) => p.now.at === "lobby" && p.now.friends.map((f) => [f.who, f.ready]).sort();
    expect(seen(host)).toEqual([[ANA, false], [BO, false]]);
    expect(seen(bo)).toEqual([[HOST, false], [ANA, false]]);
    expect([host.news, ana.news, bo.news]).toEqual([2, 2, 2]);
    ana.crew.setReady(true);
    await pass(50);
    expect(seen(host)).toEqual([[ANA, true], [BO, false]]);
    bo.crew.close();
    await pass(50);
    expect(seen(ana)).toEqual([[HOST, false]]);
    // Somebody whose device just vanishes is noticed, too.
    o.lose = () => true;
    await pass(15_000);
    expect(seen(host)).toEqual([]);
  });

  it("the host kicks off with those who are ready; the server says what is played", async () => {
    const { host, guests: [ana, bo], server } = await playing(ANA, BO);
    expect(server.matches.get(M1)!.players).toEqual([HOST, ANA, BO]);
    for (const [i, p] of [host, ana, bo].entries()) expect(p.now).toMatchObject({ at: "match", seat: i, match: { id: M1 } });
    expect(host.sync).toBeInstanceOf(Lead);
    expect(ana.sync).toBeInstanceOf(Follow);
    await run([host, ana, bo], 2000);
    const known = (ana.sync as Follow).known;
    expect(known).toBeGreaterThan(50);
    expect(ana.sync.past(known - 1)).toEqual([IDLE, pack(1, 0, 0), pack(1, 0, 0)]);
  });

  it("nobody starts alone, and a refusal of the server is told", async () => {
    const { o, server } = world(), host = person(o, server, HOST);
    await pass(100);
    await host.crew.start();
    expect(host.now.at).toBe("lobby");
    const ana = person(o, server, ANA);
    await pass(100);
    ana.crew.setReady(true);
    await pass(100);
    server.refuse = "Fill your team first.";
    await host.crew.start();
    expect(host.problems).toEqual(["Fill your team first."]);
    expect(host.now).toMatchObject({ at: "lobby", busy: false });
  });

  it("lost messages only cost time", async () => {
    let a = 3;
    const { o, server } = world();
    o.lose = (kind) => kind !== "bye" && (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff < 0.5;
    const host = person(o, server, HOST), ana = person(o, server, ANA);
    await pass(10_000);
    ana.crew.setReady(true);
    await pass(10_000);
    await host.crew.start();
    for (let i = 0; i < 10; i++) await run([host, ana], 3000);
    expect([host.now.at, ana.now.at]).toEqual(["match", "match"]);
    expect((ana.sync as Follow).known).toBeGreaterThan(500);
  });

  it("somebody with an old page can't be ready, and an old page of the host helps nobody", async () => {
    const { o, server } = world(), host = person(o, server, HOST), ana = person(o, server, ANA);
    await pass(100);
    o.say("here", { page: "x", born: 1, who: BO, version: "old", ready: true, aside: false, started: null, back: null, have: 0, mood: "playing" });
    expect(host.now.at === "lobby" && host.now.friends.find((f) => f.who === BO)).toMatchObject({ ready: false, old: true });
    o.say("here", { page: "y", born: 1, who: HOST, version: "old", ready: true, aside: false, started: null, back: null, have: 0, mood: "playing" });
    expect(ana.now).toEqual({ at: "ended", why: "version" });
    expect(CREW_VERSION).not.toBe("old");
  });

  it("carries the chat with who said it, and ignores nonsense and floods", async () => {
    const { o, host, guests: [ana, bo] } = await playing(ANA, BO);
    expect(ana.crew.chat("  Pass to me! ")).toBe(true);
    await pass(50);
    expect([host.chat, bo.chat, ana.chat]).toEqual([["2: Pass to me!"], ["2: Pass to me!"], []]);
    for (const [kind, data] of [["here", null], ["here", { who: ANA }], ["go", 5], ["line", { to: 1 }], ["tell", {}], ["again", []], ["chat", { who: ANA, text: "" }], ["bye", {}], ["what", 1]] as const) o.say(kind, data);
    await pass(50);
    expect(host.now.at).toBe("match");
    for (let i = 0; i < 40; i++) o.say("chat", { who: ANA, text: "!" });
    expect(host.chat.length).toBeLessThan(15);
  });
});

describe("during the match", () => {
  it("somebody who leaves is played by the computer, and can come back", async () => {
    const { o, server, host, guests: [ana, bo] } = await playing(ANA, BO);
    await run([host, ana, bo], 1000);
    ana.crew.close();
    await run([host, bo], 1000);
    expect((host.sync as Lead).there(1, performance.now())).toBe(false);
    expect(bo.now.at).toBe("match");
    // On purpose: they are asked first.
    const again = person(o, server, ANA, { aside: true });
    await run([host, bo], 4000);
    expect(again.now).toMatchObject({ at: "lobby", friends: expect.arrayContaining([expect.objectContaining({ who: HOST, playing: true })]) });
    again.crew.comeIn();
    await run([host, bo, again], 3000);
    expect(again.now.at).toBe("match");
    expect((again.sync as Follow).turn).toBeGreaterThan((host.sync as Lead).turn - 30);
    expect((host.sync as Lead).there(1, performance.now())).toBe(true);
    expect(again.sync.tapes().map((t) => Tape.from(t, true)!.ticks).every((t) => t === (again.sync as Follow).known)).toBe(true);
  });

  it("a page that is loaded again is back by itself", async () => {
    const { o, server, host, guests: [ana, bo] } = await playing(ANA, BO);
    await run([host, ana, bo], 1000);
    ana.crew.hide();
    vanish(ana);
    const again = person(o, server, ANA);
    await run([host, bo, again], 3000);
    expect(again.now).toMatchObject({ at: "match", seat: 1 });
    expect((host.sync as Lead).there(1, performance.now())).toBe(true);
  });

  it("the host loads the page again: somebody else still knows everything", async () => {
    const { o, server, host, guests: [ana, bo] } = await playing(ANA, BO);
    await run([host, ana, bo], 2000);
    const { turn } = host.sync as Lead;
    host.crew.hide();
    await pass(100);
    expect(ana.now).toMatchObject({ at: "match", mood: "away" });
    vanish(host);
    const again = person(o, server, HOST, { running: server.matches.get(M1) });
    expect(again.now).toMatchObject({ at: "lobby", busy: true });
    await run([ana, bo], 3500);
    expect(again.now.at).toBe("match");
    const back = again.sync as Lead;
    expect(back.turn).toBeGreaterThan(turn - 12); // (what had not reached anybody is lost)
    const from = back.turn;
    await run([again, ana, bo], 4000);
    expect((ana.sync as Follow).known).toBeGreaterThan(from + 100);
    expect(ana.sync.past(from + 100)).toEqual([IDLE, pack(1, 0, 0), pack(1, 0, 0)]);
    expect((bo.sync as Follow).tapes()[0]).toBeTruthy();
  });

  it("the same user on a second page: the new one goes on, the old one says why it does not", async () => {
    const { o, server, host, guests: [ana, bo] } = await playing(ANA, BO);
    await run([host, ana, bo], 1000);
    const again = person(o, server, ANA);
    await run([host, ana, bo, again], 5000);
    expect(ana.now).toEqual({ at: "ended", why: "elsewhere" });
    expect(again.now.at).toBe("match");
    ana.crew.close();
    await run([host, bo, again], 1000);
    expect((host.sync as Lead).there(1, performance.now())).toBe(true);
  });

  it("a host whose friends are gone starts in the waiting room", async () => {
    const { o, server } = world(), host = person(o, server, HOST, { running: matchOf([HOST, ANA]) });
    await pass(3000);
    expect(host.now).toEqual({ at: "lobby", ready: false, friends: [], busy: false });
  });

  it("without the host there is no match", async () => {
    const { host, guests: [ana, bo] } = await playing(ANA, BO);
    await run([host, ana, bo], 1000);
    host.crew.close();
    await run([ana, bo], 3000);
    expect([ana.now, bo.now]).toEqual([{ at: "ended", why: "left" }, { at: "ended", why: "left" }]);
    // … unless it is over already.
    const w = await playing(CLEO);
    await run([w.host, w.guests[0]], 1000);
    w.host.crew.finish();
    w.host.crew.close();
    await run(w.guests, 1000);
    w.guests[0].crew.finish();
    await pass(5000);
    expect(w.guests[0].now.at).toBe("match");
  });

  it("a host who vanishes without a word is waited for, but not for ever", async () => {
    const { host, guests: [ana] } = await playing(ANA);
    await run([host, ana], 1000);
    vanish(host);
    await pass(60_000);
    expect(ana.now.at).toBe("match");
    await pass(40_000);
    expect(ana.now).toEqual({ at: "ended", why: "gone" });
  });
});

describe("talking in a group", () => {
  /** Two or more groups' ends, without any real sound. */
  function group(names: string[], refuse: string[] = []) {
    const stream = () => ({ getTracks: () => [], getAudioTracks: () => [], clone: () => stream() }) as unknown as MediaStream;
    const asked: string[] = [], ends = new Map<string, Voices>(), calls: string[] = [];
    for (const me of names) {
      const make = (caller: boolean, o: { onChange: (v: VoiceView) => void; send: (m: VoiceMessage) => void; microphone?: () => Promise<MediaStream> }) => {
        const v = { view: { state: "off", muted: false, theyWant: false, theyMuted: false, problem: null } as VoiceView } as unknown as Voice & { view: VoiceView };
        const set = (c: Partial<VoiceView>) => { v.view = { ...v.view, ...c }; o.onChange(v.view); };
        v.join = async () => {
          try { await o.microphone!(); } catch { return set({ problem: "refused" }); }
          set({ state: v.view.theyWant ? "on" : "waiting" });
          if (caller) calls.push(me);
          o.send({ do: "on", muted: v.view.muted, answer: false });
        };
        v.leave = () => { if (v.view.state !== "off") o.send({ do: "off" }); set({ state: "off" }); };
        v.setMuted = (muted) => set({ muted });
        v.hear = async (m) => set((m as VoiceMessage).do === "off" ? { theyWant: false, state: v.view.state === "off" ? "off" : "waiting" } : { theyWant: true, state: v.view.state === "off" ? "off" : "on" });
        return v;
      };
      ends.set(me, new Voices({ me, onChange: () => {}, send: (to, m) => ends.get(to)?.hear(me, m), microphone: async () => { asked.push(me); if (refuse.includes(me)) throw new Error("no"); return stream(); }, make }));
    }
    for (const [me, v] of ends) v.people(names.filter((n) => n !== me));
    return { ends, asked, get: (n: string) => ends.get(n)!.view };
  }

  it("one switch talks to everybody who has switched it on, and the microphone is asked for once", async () => {
    const g = group(["a", "b", "c"]);
    await g.ends.get("a")!.join();
    expect(g.get("a").state).toBe("waiting");
    expect(g.get("b")).toMatchObject({ state: "off", theyWant: true });
    await g.ends.get("b")!.join();
    expect([g.get("a").state, g.get("b").state, g.get("c").state]).toEqual(["on", "on", "off"]);
    expect(g.asked).toEqual(["a", "b"]);
    g.ends.get("a")!.people(["c"]); // b has closed the page
    expect(g.get("a").state).toBe("waiting");
    g.ends.get("a")!.leave();
    expect(g.get("a").state).toBe("off");
    g.ends.get("a")!.setMuted(true);
    expect(g.get("a").muted).toBe(true);
  });

  it("says so when the microphone may not be used", async () => {
    const g = group(["a", "b", "c"], ["a"]);
    await g.ends.get("a")!.join();
    expect(g.get("a")).toMatchObject({ state: "off", problem: "refused" });
  });
});
