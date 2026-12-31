import { describe, expect, it } from "vitest";

import type { Side, Slot } from "../match3d/director";
import { TICK } from "../play/ball";
import { A, B, IDLE, pack, SPRINT, Tape, X } from "../play/controls";
import { PACE } from "../play/game";
import { gameOf, replay, type Fixture } from "../play/record";
import { smaller } from "../play/small";
import type { PlayTeam } from "../play/team";
import { delayFor, fingerprint, Lockstep } from "./lockstep";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, r = 74): PlayTeam => ({ name, slots: SLOTS, cards: SLOTS.map((_, i) => ({ name: `${name} ${i + 1}`, overall: r, pace: r, shooting: r, passing: r, dribbling: r, defending: r, physicality: r })) });
const fixture: Fixture = { play: 1, two: true, seed: 11, level: "normal", minutes: 1, home: team("Home"), away: team("Away") };

function random(seed: number) {
  let a = seed * 7919 + 1;
  return () => (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

/**
 * `ms` one way, up to `jitter` more, and this part of all packets never arrives. `pictures`: per second, on each device.
 * `hangs`: while it still loads (so many seconds), each device stands still now and then for up to so long (ms), and the second one starts later.
 */
type Net = { ms: number; jitter?: number; loss?: number; pictures?: [number, number]; clock?: number; seconds?: number; cheat?: number; cut?: [number, number]; every?: number; hangs?: [number, number] };

/** Two devices with a network between them, in simulated time. */
function connect({ ms, jitter = 0, loss = 0, pictures = [60, 60], clock = 0, seconds = 400, cheat = 0, cut, every = 16, hangs }: Net) {
  const dice = random(5), mail: { at: number; to: number; text: string }[] = [];
  const devices = (["home", "away"] as Side[]).map((side, i) => {
    const hands = random(i + 40);
    let code = IDLE;
    return {
      sync: new Lockstep(side, delayFor(2 * ms + jitter)), game: gameOf(fixture), rest: 0, next: hangs && i ? 3500 : 0, sent: 0, waited: 0, longest: 0, delays: [] as number[], sizes: [] as number[],
      read: () => (hands() < 0.08 ? (code = pack(hands() * 2 - 1, hands() * 2 - 1, [0, 0, SPRINT, A, B, B, X][Math.floor(hands() * 7)])) : code),
    };
  });
  devices.forEach((d) => d.game.start());
  let now = 1000;
  for (; now < seconds * 1000 && devices.some((d) => d.game.state !== "over"); now++) {
    for (let i = mail.length - 1; i >= 0; i--) if (mail[i].at <= now && (!hangs || devices[mail[i].to].next - now < 50)) {
      const { to, text } = mail.splice(i, 1)[0];
      devices[to].sync.receive(text, now + to * clock);
    }
    devices.forEach((d, i) => {
      const local = now + i * clock;
      if (now >= d.next) {
        const frame = 1000 / pictures[i];
        d.next = now + frame;
        if (hangs && now < hangs[0] * 1000 && dice() < 0.03) d.next += 100 + dice() * hangs[1];
        d.rest = Math.min(d.rest + (frame / 1000) * PACE * d.sync.pace, 0.25);
        while (d.rest >= TICK && d.game.state !== "over") {
          const both = d.sync.next(d.read, local);
          if (!both) {
            d.waited += frame;
            break;
          }
          d.rest -= TICK;
          d.game.step(both[0], both[1]);
          if (cheat && i === 1 && d.sync.turn === cheat) d.game.ball.pos.x += 1e-9;
          d.sync.compare(d.game);
        }
        const s = d.sync.state(local);
        d.longest = Math.max(d.longest, s.waiting);
        d.delays.push(s.delay);
      }
      if (now - d.sent >= every && d.next - now < 50) {
        d.sent = now;
        const text = d.sync.packet(local);
        d.sizes.push(text.length);
        const dark = cut && now > cut[0] * 1000 && now < cut[1] * 1000;
        if (!dark && dice() >= loss) mail.push({ at: now + ms + dice() * jitter, to: 1 - i, text });
      }
    });
  }
  const [a, b] = devices, mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  return { a, b, seconds: now / 1000, waited: Math.max(a.waited, b.waited) / now, delay: Math.max(mean(a.delays.slice(600)), mean(b.delays.slice(600))), size: Math.max(mean(a.sizes), mean(b.sizes)), trip: a.sync.state(now).trip };
}
const result = (g: ReturnType<typeof gameOf>) => JSON.stringify([g.tick, g.state, g.score, g.goals, g.stats, g.ball.pos, g.agents.map((x) => x.pos)]);

describe("two devices in one match", { timeout: 60_000 }, () => {
  it.each([
    ["next to each other", { ms: 2 }, 60],
    ["in the same country", { ms: 20, jitter: 10, loss: 0.01 }, 100],
    ["a phone on mobile data", { ms: 45, jitter: 40, loss: 0.03 }, 190],
    ["another continent, and a bad line", { ms: 110, jitter: 60, loss: 0.08 }, 330],
  ] as [string, Net, number][])("%s: the same match on both, and it runs", (name, net, most) => {
    const r = connect({ ...net, every: Number(process.env.EVERY ?? 16) });
    if (process.env.MEASURE) console.log(`${name}${process.env.EVERY ? ` (a packet every ${process.env.EVERY} ms)` : ""}: delay ${r.delay.toFixed(0)} ms, waited ${(r.waited * 100).toFixed(1)} %, longest ${Math.max(r.a.longest, r.b.longest).toFixed(0)} ms, trip ${r.trip.toFixed(0)} ms, packet ${r.size.toFixed(0)} bytes`);
    expect(r.a.game.state).toBe("over");
    expect(result(r.a.game)).toBe(result(r.b.game));
    expect(r.a.sync.state(0).apart || r.b.sync.state(0).apart).toBe(false);
    expect(r.delay).toBeLessThan(most);
    expect(r.waited).toBeLessThan(0.05);
  });

  it("the server comes to what both saw from the two tapes, and to something else when one of them is changed", () => {
    const { a, b } = connect({ ms: 25, jitter: 10 }), saw = [a, b].map((d) => {
      d.game.blend(0.4); // (the picture stands between two steps: that must not get into the report)
      return d.sync.print;
    });
    expect(saw[0]).toBe(saw[1]);
    const stored = JSON.parse(JSON.stringify(fixture)) as Fixture; // as the database gives it back
    const home = Tape.from(a.sync.tape())!, away = Tape.from(b.sync.tape())!;
    expect(home.ticks).toBe(away.ticks);
    const again = replay(stored, home, true, away);
    expect(again.state).toBe("over");
    expect(fingerprint(again)).toBe(saw[0]);
    expect(again.score).toEqual(a.game.score);
    const better = new Tape(), pressed = home.player();
    for (let t = 0; t < home.ticks; t++) better.record(t, t > 1000 && t < 1030 ? pack(1, 0, SPRINT) : pressed(t));
    expect(fingerprint(replay(stored, better, true, away))).not.toBe(saw[0]);
  });

  it("what a match looks like does not depend on the matches looked at before it, however many played in them", () => {
    // (One server checks matches of all sizes, one after the other.)
    const eleven = gameOf(fixture), small = gameOf(smaller(fixture, "3v3"));
    for (const g of [eleven, small]) {
      g.start();
      for (let i = 0; i < 200; i++) g.step(IDLE, IDLE);
    }
    const first = fingerprint(small);
    fingerprint(eleven);
    expect(fingerprint(small)).toBe(first);
    eleven.step(pack(1, 0, SPRINT), IDLE);
    fingerprint(eleven);
    expect(fingerprint(small)).toBe(first);
  });

  it("works with a slow device, and with clocks that differ", () => {
    const r = connect({ ms: 25, jitter: 10, pictures: [60, 22], clock: 86_400_000 });
    expect(result(r.a.game)).toBe(result(r.b.game));
    expect(r.a.game.state).toBe("over");
    expect(r.waited).toBeLessThan(0.08);
    expect(r.trip).toBeLessThan(150);
  });

  it("does not take a device that still loads for a slow line", () => {
    const r = connect({ ms: 5, jitter: 3, hangs: [20, 500] });
    if (process.env.MEASURE) console.log(`hangs while loading: delay ${r.delay.toFixed(0)} ms, waited ${(r.waited * 100).toFixed(1)} %`);
    expect(result(r.a.game)).toBe(result(r.b.game));
    expect(r.a.game.state).toBe("over");
    expect(r.delay).toBeLessThan(75);
  });

  it("waits while the line is cut, and goes on where it was", () => {
    const r = connect({ ms: 25, cut: [20, 26] });
    expect(r.a.longest).toBeGreaterThan(5000);
    expect(r.a.game.state).toBe("over");
    expect(result(r.a.game)).toBe(result(r.b.game));
  });

  it("notices at once when the two matches differ, however little", () => {
    const r = connect({ ms: 25, cheat: 700, seconds: 30 });
    expect(r.a.sync.state(0).apart && r.b.sync.state(0).apart).toBe(true);
  });

  it("ignores what is not a packet, and input nobody can make", () => {
    const s = new Lockstep("home"), good = new Lockstep("away").packet(5);
    const bad = ["", "x", ";;;;;;;;", good.replace(/;[^;]*$/, ";zzzz"), good.replace(/;[^;]*$/, ";88*zzzz"), good.replace(/;[^;]*$/, `;${(31 | (31 << 5)).toString(36)}`), `${good};1`, "9".repeat(30_000)];
    for (const text of bad) s.receive(text, 10);
    expect(s.next(() => IDLE, 20)).toBeNull();
    s.receive(good, 30);
    s.receive(good, 31); // twice does no harm
    expect(s.next(() => IDLE, 40)).toEqual([IDLE, IDLE]);
  });
});
