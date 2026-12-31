import { describe, expect, it } from "vitest";

import { PITCH, type Slot } from "../match3d/director";
import { A, B, IDLE, pack, SPRINT, X } from "./controls";
import { Game, type GameOptions, type Restart, type RestartKind } from "./game";
import { LAWS, MOST_GOALS, offsideLine, type Laws } from "./laws";
import { gameOf, reportOf, type Fixture } from "./record";
import type { Body, PlayTeam } from "./team";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const team = (name: string, r = 74): PlayTeam => ({
  name, slots: SLOTS,
  cards: SLOTS.map((_, i) => ({ id: `${name}-${i}`, position: i ? "CM" : "GK", name: `${name} ${i + 1}`, overall: r, pace: r, shooting: r, passing: r, dribbling: r, defending: r, physicality: r })),
});
const make = (o: Partial<GameOptions> = {}) => new Game({ home: team("Home"), away: team("Away"), seed: 1, level: "normal", half: 60, ...o });

/** The insides, for setting up situations. */
type Insides = {
  phase: { kind: string; next?: Omit<Restart, "taker">; r?: Restart };
  strike(by: Body, vel: { x: number; z: number }, vy: number): void;
  foul(by: Body, on: Body, behind?: boolean): void;
  place(next: Omit<Restart, "taker">): void;
  goesOn(side: "home" | "away"): void;
  dice: { next(): number };
};
const inside = (g: Game) => g as unknown as Insides;

/** Play is on: home's number 7 has the ball at x = 10, the striker (9) stands at `ahead`, the last two defenders at 20 and 24. */
function chance(ahead: number, laws: Laws = LAWS, o: Partial<GameOptions> = {}) {
  const g = make({ laws, ...o });
  g.start();
  inside(g).phase = { kind: "play" };
  g.camera = "broadcast";
  for (const b of g.bodies) if (!b.a.isKeeper) b.a.pos = { x: b.side === "home" ? -20 : 5, z: b.a.base.z };
  const by = g.bodies[6], to = g.bodies[9], [d1, d2] = g.outfield("away");
  by.a.pos = { x: 10, z: 0 };
  to.a.pos = { x: ahead, z: 12 };
  d1.a.pos = { x: 20, z: -14 };
  d2.a.pos = { x: 24, z: -20 };
  g.keeper("away").a.pos = { x: 50, z: 0 };
  Object.assign(g.ball, { owner: null, held: false, shot: false, pos: { x: 10.5, z: 0 }, vel: { x: 0, z: 0 }, y: 0.11, vy: 0 });
  g.take(by);
  return { g, by, to };
}
const step = (g: Game, n: number, code = IDLE) => { for (let i = 0; i < n; i++) g.step(code); };
const until = (g: Game, done: () => boolean, most = 1200) => { let n = 0; while (!done() && n++ < most) g.step(IDLE); return done(); };

describe("offside", () => {
  it("draws the line at the last man but one, the ball or the halfway line", () => {
    const { g } = chance(30);
    expect(offsideLine(g, "home")).toBe(24); // the goalkeeper is the last
    g.keeper("away").a.pos = { x: 15, z: 0 }; // he has come out: two outfield players are left
    expect(offsideLine(g, "home")).toBe(20);
    g.ball.pos = { x: 33, z: 0 };
    expect(offsideLine(g, "home")).toBe(33);
    expect(offsideLine(g, "away")).toBeGreaterThanOrEqual(0);
    for (const b of g.bodies) if (b.side === "home") b.a.pos = { x: 20, z: 0 };
    expect(offsideLine(g, "away")).toBe(0); // nobody is offside in his own half
  });

  it("stops the match when he touches the ball, with a free kick for the others", () => {
    const { g, by, to } = chance(30);
    expect(g.offside(to)).toBe(true);
    inside(g).strike(by, { x: 14, z: 8 }, 0);
    expect(g.state).toBe("play"); // standing there is no offence
    g.take(to);
    expect(g.stats.home.offsides).toBe(1);
    expect(g.news.text).toBe("Offside");
    expect(g.ball.owner).toBeNull();
    expect(inside(g).phase.next).toMatchObject({ kind: "free", side: "away" });
    expect(inside(g).phase.next!.spot.x).toBeCloseTo(30, 0);
    expect(until(g, () => g.state === "play")).toBe(true); // and on it goes
  });

  it("is judged when the ball is played, not when it arrives", () => {
    const { g, by, to } = chance(23.9);
    inside(g).strike(by, { x: 14, z: 8 }, 0);
    to.a.pos = { x: 34, z: 8 }; // he has run past the defence meanwhile
    g.take(to);
    expect(g.stats.home.offsides).toBe(0);
    expect(g.ball.owner).toBe(to.i);
  });

  it("is over once an opponent has had the ball", () => {
    const { g, by, to } = chance(30);
    inside(g).strike(by, { x: 14, z: 8 }, 0);
    g.take(g.outfield("away")[0]);
    g.ball.owner = null;
    g.take(to);
    expect(g.stats.home.offsides).toBe(0);
    expect(g.ball.owner).toBe(to.i);
  });

  it("does not exist when the league has switched it off", () => {
    const { g, by, to } = chance(30, { ...LAWS, offside: false });
    expect(g.offside(to)).toBe(false);
    inside(g).strike(by, { x: 14, z: 8 }, 0);
    g.take(to);
    expect(g.ball.owner).toBe(to.i);
  });

  it.each(["throw", "corner", "goalkick", "free"] as RestartKind[])("from a %s", (kind) => {
    const { g, to } = chance(30);
    inside(g).place({ kind, side: "home", spot: { x: kind === "corner" ? PITCH.halfLength - 0.3 : 5, z: kind === "free" ? 0 : PITCH.halfWidth } });
    to.a.pos = { x: 40, z: 0 };
    for (const o of g.outfield("away")) o.a.pos = { x: 20, z: o.a.base.z };
    expect(g.offside(to)).toBe(kind === "free");
  });

  it("is shown to the user before he passes", () => {
    const { g, to } = chance(30, LAWS);
    step(g, 1, pack(0.9, 0.55, 0));
    const p = g.pointer!;
    if (p.mate >= 0) expect(p.offside).toBe(g.offside(g.bodies[p.mate]));
    expect(g.offside(to)).toBe(true);
  });
});

describe("cards", () => {
  /** A foul in midfield by an away player, with the referee's dice as given. */
  function foul(dice: number, o: { behind?: boolean; by?: number; g?: Game; x?: number } = {}) {
    const g = o.g ?? chance(-5).g, by = g.outfield("away")[o.by ?? 5], on = g.bodies[6];
    on.a.pos = { x: o.x ?? 0, z: 0 };
    inside(g).phase = { kind: "play" };
    const own = inside(g).dice.next;
    inside(g).dice.next = () => dice;
    inside(g).foul(by, on, o.behind);
    inside(g).dice.next = own;
    return { g, by, on };
  }

  it("are not given for every foul", () => {
    const { g } = foul(0.9);
    expect(until(g, () => g.state !== "dead")).toBe(true);
    expect(g.state).toBe("restart");
    expect([g.stats.away.yellow, g.stats.away.red, g.stats.away.fouls]).toEqual([0, 0, 1]);
  });

  it("are shown by the referee, face to face, and then the free kick is taken", () => {
    const { g, by } = foul(0.1);
    expect(until(g, () => g.state === "card", 90)).toBe(true);
    expect(g.camera).toBe("card");
    expect(g.booked).toBe(by.i);
    expect(until(g, () => g.referee.card === "yellow", 60)).toBe(true);
    const x = by.a.pos.x - g.referee.pos.x, z = by.a.pos.z - g.referee.pos.z;
    expect(Math.hypot(x, z)).toBeCloseTo(1.44, 1);
    for (const b of g.bodies) if (b !== by) expect(Math.hypot(b.a.pos.x - by.a.pos.x, b.a.pos.z - by.a.pos.z)).toBeGreaterThan(1.5);
    expect(until(g, () => g.state === "restart")).toBe(true);
    expect(g.referee.card).toBeNull();
    expect([by.card, by.out, g.stats.away.yellow, g.booked]).toEqual(["yellow", false, 1, null]);
    expect(g.notes).toContainEqual(expect.objectContaining({ kind: "yellow_card", by: by.i }));
  });

  it("send a man off for a second yellow, and he takes no part any more", () => {
    const { g, by } = foul(0.1);
    until(g, () => g.state === "play" || g.state === "restart");
    foul(0.1, { g });
    expect(until(g, () => by.out, 400)).toBe(true);
    expect([by.card, by.a.off, g.stats.away.yellow, g.stats.away.red]).toEqual(["red", true, 1, 1]);
    expect(g.outfield("away")).toHaveLength(9);
    expect(g.outfield("away")).not.toContain(by);
    for (let i = 0; i < 1800; i++) {
      g.step(i % 50 < 25 ? pack(1, 0.2, SPRINT) : pack(1, -0.2, i % 50 === 30 ? B : 0));
      expect(g.ball.owner).not.toBe(by.i);
      expect(Math.abs(by.a.pos.z)).toBeGreaterThan(PITCH.halfWidth); // he stays outside
    }
  });

  it("send the last man off, and a forward goes back for a defender", () => {
    const { g } = chance(-5), by = g.outfield("away")[1], on = g.bodies[6];
    for (const o of g.outfield("away")) o.a.pos = { x: -10, z: o.a.base.z };
    on.a.pos = { x: 30, z: 0 };
    by.a.pos = { x: 29, z: 0.4 };
    inside(g).foul(by, on);
    expect(until(g, () => by.out, 400)).toBe(true);
    expect(g.notes).toContainEqual(expect.objectContaining({ kind: "red_card", by: by.i, text: "Last man" }));
    expect(g.outfield("away").filter((o) => o.line < 0.35)).toHaveLength(4); // still four at the back
  });

  it("never leave a user with a man who is not there", () => {
    const { g } = chance(-5), me = g.bodies[(g.pointer?.player ?? 6)];
    me.card = "yellow";
    const own = inside(g).dice.next;
    inside(g).dice.next = () => 0.1;
    inside(g).foul(me, g.outfield("away")[4], true);
    inside(g).dice.next = own;
    expect(until(g, () => me.out, 400)).toBe(true);
    for (let i = 0; i < 1500; i++) {
      g.step(i % 40 === 0 ? pack(0, 1, X) : i % 40 === 20 ? pack(0, 0, B) : pack(0.5, 0.5, 0));
      if (g.pointer) expect(g.pointer.player).not.toBe(me.i);
    }
  });

  it("leave a side with enough men", () => {
    const { g } = chance(-5);
    let shown = 0;
    for (let i = 0; i < 9; i++) {
      const by = g.outfield("away")[0];
      by.card = "yellow";
      const before = g.stats.away.red;
      foul(0.1, { g, by: 0 });
      until(g, () => g.state === "restart", 400);
      if (g.stats.away.red > before) shown++;
    }
    expect(shown).toBe(PITCH.mostRed);
    expect(g.outfield("away").length).toBe(10 - PITCH.mostRed);
  });
});

describe("golden goal and first to N", { timeout: 30_000 }, () => {
  /** Runs through the match without goals: only the clock counts. */
  const whistle = (g: Game) => {
    (g as unknown as { played: number; half0: number }).played = (g as unknown as { half0: number }).half0;
    inside(g).phase = { kind: "play" };
    Object.assign(g.ball, { owner: null, held: false, shot: false, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, y: 0.11, vy: 0 });
    g.step(IDLE);
  };

  it("goes into extra time after a draw, and the next goal ends it", () => {
    const g = make({ laws: { ...LAWS, golden: true } });
    g.start();
    whistle(g);
    expect(g.state).toBe("half");
    g.secondHalf();
    whistle(g);
    expect(g.state).toBe("half");
    g.secondHalf();
    expect(g.half).toBe(3);
    expect(g.minute).toBeGreaterThanOrEqual(90);
    g.score.away++;
    inside(g).goesOn("away");
    expect(until(g, () => g.state === "over", 300)).toBe(true);
    expect(g.score).toEqual({ home: 0, away: 1 });
  });

  it("ends as a draw when nobody scores in extra time, and has none when somebody leads", () => {
    const g = make({ laws: { ...LAWS, golden: true } });
    g.start();
    for (let i = 0; i < 3; i++) { whistle(g); g.secondHalf(); }
    expect(until(g, () => g.state === "over", 300)).toBe(true);
    const led = make({ laws: { ...LAWS, golden: true } });
    led.start();
    led.score.home = 1;
    whistle(led);
    led.secondHalf();
    whistle(led);
    expect(until(led, () => led.state === "over", 300)).toBe(true);
    const plain = make();
    plain.start();
    whistle(plain);
    plain.secondHalf();
    whistle(plain);
    expect(until(plain, () => plain.state === "over", 300)).toBe(true); // no golden goal: a draw stays a draw
  });

  it("is over as soon as a side has the goals", () => {
    const g = make({ laws: { ...LAWS, first: 3 } });
    g.start();
    g.score.home = 2;
    inside(g).goesOn("home");
    expect(g.state).toBe("restart");
    g.score.home = 3;
    inside(g).goesOn("home");
    expect(until(g, () => g.state === "over", 300)).toBe(true);
  });

  it("is over at twenty goals, whatever the laws say", () => {
    const g = make({ laws: { ...LAWS, golden: true } });
    g.start();
    g.score.home = MOST_GOALS - 1;
    inside(g).goesOn("home");
    expect(g.state).toBe("restart");
    g.score.home = MOST_GOALS;
    inside(g).goesOn("home");
    expect(until(g, () => g.state === "over", 300)).toBe(true);
  });

  it("is told in the report, whole matches long", () => {
    const base: Fixture = { play: 1, seed: 5, level: "hard", minutes: 1, home: team("Home", 60), away: team("Away", 85) };
    for (const [seed, laws] of [[5, { ...LAWS, golden: true }], [6, { ...LAWS, first: 1 }]] as const) {
      const f: Fixture = { ...base, seed, laws }, g = gameOf(f, true);
      g.start();
      for (let i = 0; i < 60 * 1200 && g.state !== "over"; i++) g.step(i % 90 === 0 ? pack(1, 0, A) : i % 30 < 3 ? pack(1, 0.3, B) : g.state === "half" && i % 2 ? pack(0, 0, A) : IDLE);
      expect(g.state).toBe("over");
      const r = reportOf(g, f), most = Math.max(r.score.home, r.score.away), last = r.events.at(-1)!;
      if (laws.first) expect(most).toBeLessThanOrEqual(1);
      expect(last.type).toBe("full_time");
      for (const e of r.events) {
        expect(e.minute).toBeGreaterThanOrEqual(0);
        expect(e.minute).toBeLessThanOrEqual(130);
        expect(e.minute).toBeLessThanOrEqual(last.minute);
      }
      expect(r.stats.home.yellowCards + r.stats.away.yellowCards).toBe(r.events.filter((e) => e.type === "yellow_card").length);
      expect(r.stats.home.redCards + r.stats.away.redCards).toBe(r.events.filter((e) => e.type === "red_card").length);
    }
  });
});
