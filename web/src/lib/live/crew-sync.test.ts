import { describe, expect, it } from "vitest";

import type { Slot } from "../match3d/director";
import { TICK } from "../play/ball";
import { A, B, GONE, IDLE, pack, SPRINT, Tape, X } from "../play/controls";
import { PACE, type Game } from "../play/game";
import { gameOf, replayCrew, type Fixture } from "../play/record";
import { smaller } from "../play/small";
import type { PlayTeam } from "../play/team";
import { Follow, Lead } from "./crew-sync";
import { fingerprint } from "./lockstep";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, r = 74): PlayTeam => ({ name, slots: SLOTS, cards: SLOTS.map((_, i) => ({ name: `${name} ${i + 1}`, overall: r, pace: r, shooting: r, passing: r, dribbling: r, defending: r, physicality: r })) });
const fixtureFor = (n: number): Fixture => ({ ...smaller({ play: 1, seed: 11, level: "normal", minutes: 1, home: team("Home"), away: team("Away") }, "5v5"), crew: [4, 1, 3, 2].slice(0, n) });

function random(seed: number) {
  let a = seed * 7919 + 1;
  return () => (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

/** `ms` one way, up to `jitter` more, and this part of all packets never arrives. `every`: a packet each so many ms. */
type Net = { ms: number; jitter?: number; loss?: number; every?: number };
type Story = {
  guests: Net[];
  /** Pictures per second on each device, the host first. */
  pictures?: number[];
  /** This guest hears and says nothing from … to … (seconds). */
  dark?: [number, number, number];
  /** This guest loads the page again at this moment (seconds), and is back a second and a half later. */
  reload?: [number, number];
  /** The host's picture stands still from … to … (seconds). */
  still?: [number, number];
  seconds?: number;
  cheat?: number;
};

/** One host and their friends with a network between them, in simulated time. */
function connect({ guests, pictures = [], dark, reload, still, seconds = 400, cheat = 0 }: Story) {
  const n = guests.length + 1, fixture = fixtureFor(n), dice = random(5);
  const mail: { at: number; to: number; from: number; text: string; page: number }[] = [];
  const lead = new Lead(n), pages = Array.from({ length: n }, () => 0);
  const hands = Array.from({ length: n }, (_, i) => {
    const h = random(i + 40);
    let code = IDLE;
    return () => (h() < 0.08 ? (code = pack(h() * 2 - 1, h() * 2 - 1, [0, 0, SPRINT, A, B, B, X][Math.floor(h() * 7)])) : code);
  });
  const make = (i: number) => {
    const game = gameOf(fixture, true, "home", i);
    game.start();
    return { game, sync: new Follow(n, i), rest: 0, own: 0, next: 0, sent: 0, waited: 0, delays: [] as number[], sizes: [] as number[], from: 0 };
  };
  const devices = Array.from({ length: n }, (_, i) => make(i));
  let now = 1000, order = 0;
  const over = () => devices.every((d) => d.game.state === "over");
  for (; now < seconds * 1000 && !over(); now++) {
    if (reload && now === 1000 * reload[1]) {
      const i = reload[0];
      devices[i] = { ...make(i), next: now + 1500, from: now + 1500 };
      pages[i]++;
      lead.renew(i);
    }
    for (let k = mail.length - 1; k >= 0; k--) if (mail[k].at <= now) {
      const { to, from, text, page } = mail.splice(k, 1)[0], guest = to || from, off = (dark && dark[0] === guest && now > dark[1] * 1000 && now < dark[2] * 1000) || page !== pages[guest] || now < devices[guest].from;
      if (off) continue;
      if (to === 0) lead.receive(from, text, now);
      else devices[to].sync.receive(text, now + 5000 * to); // (every device has its own clock)
    }
    devices.forEach((d, i) => {
      if (now < d.next || (i === 0 && still && now > still[0] * 1000 && now < still[1] * 1000)) return;
      const frame = 1000 / (pictures[i] ?? 60), local = now + 5000 * i;
      d.next = now + frame;
      if (i === 0) {
        d.rest = Math.min(d.rest + (frame / 1000) * PACE, 0.25);
        while (d.rest >= TICK && d.game.state !== "over") {
          const all = lead.next(hands[0], now);
          if (!all) break;
          d.rest -= TICK;
          d.game.step(all);
          lead.compare(d.game);
        }
        guests.forEach((net, g) => {
          if (now - order < 0 || now - devices[g + 1].sent < (net.every ?? 0)) return;
          const text = lead.packet(g + 1, now);
          if (text === null) return;
          devices[g + 1].sent = now;
          devices[g + 1].sizes.push(text.length);
          if (dice() >= (net.loss ?? 0)) mail.push({ at: now + net.ms + dice() * (net.jitter ?? 0), to: g + 1, from: 0, text, page: pages[g + 1] });
        });
        return;
      }
      const { sync, game } = d, net = guests[i - 1];
      for (d.own += (frame / 1000) * PACE; d.own >= TICK; d.own -= TICK) sync.press(hands[i]());
      if (sync.ready > 240) for (let k = sync.ready - 20; k > 0; k--) {
        game.step(sync.next(local)!);
        sync.compare(game);
      }
      d.rest = Math.min(d.rest + (frame / 1000) * PACE * sync.pace, 0.25);
      while (d.rest >= TICK && game.state !== "over") {
        const all = sync.next(local);
        if (!all) {
          d.waited += frame;
          d.rest = TICK;
          break;
        }
        d.rest -= TICK;
        game.step(all);
        if (cheat && i === 1 && sync.turn === cheat) game.ball.pos.x += 1e-9;
        sync.compare(game);
      }
      d.delays.push(sync.state(local).delay);
      if (dice() >= (net.loss ?? 0)) mail.push({ at: now + net.ms + dice() * (net.jitter ?? 0), to: 0, from: i, text: sync.packet(local), page: pages[i] });
    });
    order = 0;
  }
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  return {
    lead, devices, fixture, seconds: now / 1000,
    guests: devices.slice(1).map((d) => ({ ...d, delay: mean(d.delays.slice(600)), size: mean(d.sizes), part: d.waited / now, state: d.sync.state(now) })),
  };
}
const result = (g: Game) => JSON.stringify([g.tick, g.state, g.score, g.goals, g.stats, g.ball.pos, g.agents.map((x) => x.pos)]);
const away = (tape: string) => {
  const t = Tape.from(tape, true)!, code = t.player();
  let n = 0;
  for (let i = 0; i < t.ticks; i++) if (code(i) === GONE) n++;
  return n * TICK / PACE;
};

describe("friends in one match", { timeout: 60_000 }, () => {
  it.each([
    ["two next to each other", { guests: [{ ms: 2 }] }, [60]],
    ["three in the same country", { guests: [{ ms: 20, jitter: 10, loss: 0.01 }, { ms: 12, jitter: 5 }], pictures: [60, 30, 120] }, [120, 90]],
    ["four, one of them on a bad line and one over the desk", { guests: [{ ms: 15, jitter: 8 }, { ms: 80, jitter: 60, loss: 0.08 }, { ms: 70, jitter: 30, every: 110 }] }, [100, 330, 380]],
  ] as [string, Story, number[]][])("%s: the same match everywhere, and nobody holds the others up", (name, story, most) => {
    const r = connect(story);
    if (process.env.MEASURE) for (const g of r.guests) console.log(`${name}: delay ${g.delay.toFixed(0)} ms, waited ${(g.part * 100).toFixed(1)} %, trip ${g.state.trip.toFixed(0)} ms, packet ${g.size.toFixed(0)} bytes`);
    for (const d of r.devices) {
      expect(d.game.state).toBe("over");
      expect(result(d.game)).toBe(result(r.devices[0].game));
    }
    r.guests.forEach((g, i) => {
      expect(g.state.apart).toBe(false);
      expect(g.delay, `delay of guest ${i + 1}`).toBeLessThan(most[i]);
      expect(g.part).toBeLessThan(0.05);
    });
    // The server comes to the same match from the tapes, whoever hands them in.
    for (const tapes of [r.lead.tapes(), r.guests.at(-1)!.sync.tapes()]) {
      const again = replayCrew(JSON.parse(JSON.stringify(r.fixture)) as Fixture, tapes.map((t) => Tape.from(t, true)!), true);
      expect(again.state).toBe("over");
      expect(fingerprint(again)).toBe(r.lead.print);
    }
    // What they have pressed has got through: nobody was taken for being away.
    for (const t of r.lead.tapes()) expect(away(t)).toBe(0);
  });

  it("what a guest presses is used as they pressed it", () => {
    const { lead, guests } = connect({ guests: [{ ms: 25, jitter: 15, loss: 0.02 }], seconds: 60 }), t = Tape.from(lead.tapes()[1], true)!;
    // The same presses in the same order: about as many changes as the hands have made in this time.
    expect(guests[0].state.apart).toBe(false);
    const h = random(41), expected: number[] = [];
    let last = IDLE;
    while (expected.length < t.changes.length) if (h() < 0.08) {
      const code = pack(h() * 2 - 1, h() * 2 - 1, [0, 0, SPRINT, A, B, B, X][Math.floor(h() * 7)]);
      if (code !== last) expected.push((last = code));
    }
    expect(t.changes.map(([, c]) => c)).toEqual(expected);
  });

  it("goes on without somebody who has gone quiet, and with them when they are back", () => {
    const r = connect({ guests: [{ ms: 20, jitter: 5 }, { ms: 20, jitter: 5 }], dark: [1, 20, 32] }), [one, two] = r.guests;
    for (const d of r.devices) expect(result(d.game)).toBe(result(r.devices[0].game));
    const tapes = r.lead.tapes();
    expect(away(tapes[1])).toBeGreaterThan(8.5);
    expect(away(tapes[1])).toBeLessThan(10.5); // (it takes a moment until they are given up)
    expect(away(tapes[2])).toBe(0);
    expect(two.part).toBeLessThan(0.02);
    expect(one.state.apart).toBe(false);
  });

  it("somebody who loads the page again is soon where the others are", () => {
    const r = connect({ guests: [{ ms: 25, jitter: 10, loss: 0.02 }, { ms: 20 }], reload: [1, 50] });
    for (const d of r.devices) expect(result(d.game)).toBe(result(r.devices[0].game));
    expect(away(r.lead.tapes()[1])).toBeLessThan(4);
    expect(r.guests[1].part).toBeLessThan(0.02);
  });

  it("the picture of the host stands still: all wait, and then it goes on without a jump", () => {
    const r = connect({ guests: [{ ms: 20, jitter: 5 }], still: [20, 26] });
    for (const d of r.devices) expect(result(d.game)).toBe(result(r.devices[0].game));
    expect(away(r.lead.tapes()[1])).toBeLessThan(0.1);
    expect(r.seconds).toBeGreaterThan(20);
  });

  it("the kick-off waits for those who are still loading, but not for ever", () => {
    const lead = new Lead(3), read = () => IDLE;
    expect(lead.next(read, 0)).toBeNull();
    lead.receive(1, "10;-1;0;0;", 20);
    expect(lead.missing(30)).toEqual([2]);
    expect(lead.next(read, 30_000)).toBeNull();
    lead.receive(1, "59000;-1;0;0;", 59_990);
    expect(lead.next(read, 60_001)).toEqual([IDLE, IDLE, GONE]);
    const two = new Lead(2);
    expect(two.next(read, 0)).toBeNull();
    two.renew(1, true); // they have left
    expect(two.next(read, 10)).toEqual([IDLE, GONE]);
  });

  it("notices when a device has come to another match", () => {
    const r = connect({ guests: [{ ms: 10 }, { ms: 10 }], cheat: 900, seconds: 40 });
    expect(r.guests[0].state.apart).toBe(true);
    expect(r.guests[1].state.apart).toBe(false);
  });

  it("ignores whatever is not a packet", () => {
    const lead = new Lead(2), follow = new Follow(2, 1);
    lead.receive(1, "1;-1;0;0;", 0);
    lead.next(() => IDLE, 1);
    for (const bad of ["", ";;;;", "x;-1;0;0;", "2;-1;-4;0;", "2;-1;0;0;zzzz", "2;-1;99;0;", "2;-1;0;0;7c*zzz", "2;-1;0;0;7c;1"]) lead.receive(1, bad, 5);
    expect(lead.next(() => IDLE, 6)).toEqual([IDLE, IDLE]);
    for (const bad of ["", "1;2;3", "1;-1;0;0;5;0;0;0;7c*5;7c*4", "1;-1;0;0;5;0;0;3;7c;7c", "1;-1;0;0;5;0;0;0;zzz;7c"]) follow.receive(bad, 5);
    expect(follow.known).toBe(0);
    follow.receive("1;-1;0;0;5;0;0;0;7c*5;7c*4,0", 5);
    expect(follow.known).toBe(5);
    expect([0, 1, 2, 3, 4].map((t) => follow.past(t)[1])).toEqual([IDLE, IDLE, IDLE, IDLE, GONE]);
  });
});
