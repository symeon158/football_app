/**
 * Fingers on the picture itself. A tap on a team-mate is a pass to him, in front of him a ball into
 * his run, twice one over everybody's head; a line drawn to the goal is a shot. Without the ball a tap
 * on the man who has it sends the user's player after him, a tap on a team-mate takes that one, and a
 * line is a slide.
 */
import type { Vec } from "@/lib/match3d/director";
import { DOWN, RIGHT, sweepTo, swipeAt, tapOn, UP } from "@/lib/play/controls";
import type { Game } from "@/lib/play/game";
import type { Body } from "@/lib/play/team";

import type { Devices } from "./devices";

export type Spot = { x: number; y: number };
/** The picture: where a point of the pitch is in it (pixels from its top left corner), and the grass under a point of it. */
export type Picture = { spot: (x: number, y: number, z: number) => Spot | null; grass: (x: number, y: number) => Vec | null; readonly size: Spot };
/** A line that a finger has drawn: where it was, and when (milliseconds). */
export type Stroke = (Spot & { t: number })[];
/** What the match is told (`finger`, `flick`: see `controls.ts`), and where on the picture that is shown. */
export type Meaning = { finger: number; flick: number; at?: Spot };

/** So near to a player a tap is meant for him (pixels): one's own man, the man on the ball, and anybody where there is no doubt. */
const ON = 30, ON_BALL = 44, NEAR = 62;
const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const live = (g: Game) => g.state === "play" || g.state === "restart";

/** From the finger to a player, who is a line from his feet to his head (pixels). */
function off(view: Picture, { a: { pos } }: Body, at: Spot) {
  const feet = view.spot(pos.x, 0, pos.z), head = view.spot(pos.x, 1.8, pos.z);
  if (!feet || !head) return Infinity;
  const dx = head.x - feet.x, dy = head.y - feet.y, k = clamp(((at.x - feet.x) * dx + (at.y - feet.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return gap(at, { x: feet.x + dx * k, y: feet.y + dy * k });
}
const chest = (view: Picture, b: Body) => view.spot(b.a.pos.x, 0.9, b.a.pos.z) ?? undefined;
function nearest(view: Picture, list: readonly Body[], at: Spot, most: number) {
  let best: Body | null = null, bd = most;
  for (const b of list) {
    const d = off(view, b, at);
    if (d < bd) [bd, best] = [d, b];
  }
  return best;
}

/** The goal this user attacks: its two posts on the grass (−z, +z) and the height of the bar above the first one. */
function goalIn(g: Game, view: Picture) {
  const x = g.bodies[g.me].dir * g.L, a = view.spot(x, 0, -g.G), b = view.spot(x, 0, g.G), top = view.spot(x, g.pitch.goalHeight, -g.G), far = view.spot(x, g.pitch.goalHeight, g.G);
  return a && b && top && far ? { a, b, top, far } : null;
}
/**
 * In the goal: −1 … 1 from post to post (as the match counts it), and the height (0 = on the grass,
 * 1 = at the bar). Seen from the side of the pitch nobody can tell the one from the other: there it
 * is taken for half-way up.
 */
function inGoal({ a, b, top, far }: NonNullable<ReturnType<typeof goalIn>>, at: Spot) {
  const x = (a.x + top.x) / 2, y = (a.y + top.y) / 2, dx = (b.x + far.x) / 2 - x, dy = (b.y + far.y) / 2 - y, k = ((at.x - x) * dx + (at.y - y) * dy) / (dx * dx + dy * dy || 1);
  return { side: 2 * k - 1, high: (a.y + (b.y - a.y) * k - at.y) / (a.y - top.y || 1) };
}
/** The edge of a goal is at 1.2 for the match, which aims a little inside the posts (see `shoot`). */
const aimAt = (side: number) => clamp(side * 1.2, -1, 1);
/** The power that brings a shot to this height (a part of the goal's). */
const powerFor = (high: number) => clamp(Math.sqrt(Math.max(0, high * 2.44 - 0.2) / 1.6), 0.25, 1);

/** Near enough to the goal to shoot at it. */
const near = (g: Game) => Math.hypot(g.bodies[g.me].dir * g.L - g.ball.pos.x, g.ball.pos.z) < (g.restart ? g.freeRange : g.range);

/** A tap. `twice`: the second one in a moment at the same place. */
export function pointed(g: Game, view: Picture, at: Spot, twice: boolean): Meaning {
  const on = (b: Body, ahead = false): Meaning => ({ finger: tapOn({ who: b.i, ahead, twice }), flick: 0, at: chest(view, b) });
  const nobody: Meaning = { finger: tapOn({ who: -1, ahead: false, twice }), flick: 0 };
  if (!live(g)) return nobody; // on with it
  const me = g.bodies[g.me], mates = g.bodies.filter((b) => b.side === me.side && b !== me && !b.out), { ball, restart } = g;

  if (!g.attacking) {
    const o = ball.owner ?? (g.receiver >= 0 ? g.receiver : null), him = o === null ? null : nearest(view, [g.bodies[o]], at, ON_BALL);
    if (him) return on(him);
    const mate = g.pro ? null : nearest(view, mates, at, ON);
    return mate ? on(mate) : { ...nobody, at };
  }
  if (restart && restart.side !== me.side) return nobody;
  if (g.pro && !g.onBall && !restart) {
    // "To me!", or into the space.
    const him = ball.owner === null ? null : nearest(view, [g.bodies[ball.owner]], at, ON_BALL);
    return him ? on(him) : { ...nobody, at };
  }
  const goal = goalIn(g, view);
  if (goal && restart?.kind === "penalty") {
    const { side, high } = inGoal(goal, at);
    return { finger: swipeAt({ aim: aimAt(side), power: powerFor(high) }), flick: 0, at };
  }
  const mate = nearest(view, mates, at, ON);
  if (mate) return on(mate);
  if (goal && !ball.held && near(g)) {
    // The goal: over the goalkeeper.
    const xs = Object.values(goal).map((p) => p.x), ys = Object.values(goal).map((p) => p.y);
    if (at.x > Math.min(...xs) - 10 && at.x < Math.max(...xs) + 10 && at.y > Math.min(...ys) - 10 && at.y < Math.max(...ys) + 10) return { finger: swipeAt({ aim: aimAt(inGoal(goal, at).side), power: 0.4 }), flick: UP, at };
  }
  // The grass: somebody who can run there.
  const p = view.grass(at.x, at.y);
  let best: Body | null = null, bs = Infinity;
  if (p) for (const m of mates) {
    const along = (p.x - m.a.pos.x) * m.dir, aside = Math.abs(p.z - m.a.pos.z);
    if (m.a.isKeeper || along < 0.5 || along > 14 * Math.max(0.6, g.k) || aside > 5) continue;
    const s = aside + 0.35 * along;
    if (s < bs) [bs, best] = [s, m];
  }
  if (best) return { ...on(best, true), at };
  const anybody = nearest(view, mates, at, NEAR);
  return anybody ? on(anybody) : nobody;
}

/** How a line was drawn: the part that counts (from `from` to the end), bent, and first back and then forth. */
function shape(stroke: Stroke) {
  const end = stroke[stroke.length - 1], start = stroke[0];
  let turn = 0;
  stroke.forEach((p, i) => gap(p, end) > gap(stroke[turn], end) && (turn = i));
  const t = stroke[turn], back = gap(start, t), cos = ((t.x - start.x) * (end.x - t.x) + (t.y - start.y) * (end.y - t.y)) / (back * gap(t, end) || 1);
  const twice = back > 16 && cos < -0.5, from = twice ? t : start, d = gap(from, end) || 1;
  let bow = 0;
  for (const p of stroke.slice(twice ? turn : 0)) bow = Math.max(bow, Math.abs((p.x - from.x) * (end.y - from.y) - (p.y - from.y) * (end.x - from.x)) / d);
  return { from, end, d, twice, bent: bow > 9 && bow > 0.13 * d };
}

/** A line across the picture; null when it is none, or says nothing now. */
export function drawn(g: Game, view: Picture, stroke: Stroke): Meaning | null {
  if (stroke.length < 2) return null;
  const { from, end, d, twice, bent } = shape(stroke), dx = (end.x - from.x) / d, dy = (end.y - from.y) / d;
  if (d < 34) return null;
  if (!live(g)) return { finger: tapOn({ who: -1, ahead: false, twice: false }), flick: 0 };
  const me = g.bodies[g.me], { ball, restart } = g;
  /** The same way on the grass. */
  const way = () => {
    const a = view.grass(from.x, from.y), b = view.grass(end.x, end.y), l = a && b ? Math.hypot(b.x - a.x, b.z - a.z) : 0;
    return a && b && l > 0.3 ? { x: (b.x - a.x) / l, z: (b.z - a.z) / l } : { x: dx, z: dy };
  };
  const line = (flick: number): Meaning => ({ finger: sweepTo(way()), flick });
  if (restart?.kind === "penalty" && restart.side !== me.side) return { finger: sweepTo({ x: dx, z: dy }), flick: 0 }; // he dives that way
  if (!g.attacking) return restart ? null : line(DOWN);
  if (restart ? restart.side !== me.side : g.pro && !g.onBall) return null;

  const goal = goalIn(g, view);
  if (goal && restart?.kind === "penalty") {
    const { side, high } = inGoal(goal, end);
    return { finger: swipeAt({ aim: aimAt(side), power: powerFor(high) }), flick: bent ? DOWN : 0, at: end };
  }
  const s = ball.held ? null : view.spot(ball.pos.x, ball.y, ball.pos.z), shoots = near(g) && (!restart || restart.kind === "free");
  if (goal && s && shoots) {
    // From the ball that way: where does it cross the goal line?
    const gx = goal.b.x - goal.a.x, gy = goal.b.y - goal.a.y, det = dx * gy - dy * gx;
    const u = ((goal.a.x - s.x) * gy - (goal.a.y - s.y) * gx) / det, w = ((goal.a.x - s.x) * dy - (goal.a.y - s.y) * dx) / det;
    if (Math.abs(det) > 1e-3 && u > 0 && w > -0.9 && w < 1.9) {
      const secs = Math.max(0.05, (end.t - from.t) / 1000), speed = d / view.size.y / secs; // heights of the picture a second
      return { finger: swipeAt({ aim: aimAt(2 * w - 1), power: clamp(0.12 + 0.26 * speed, 0.2, 1) }), flick: twice ? RIGHT : bent ? DOWN : 0, at: end };
    }
  }
  return line(0);
}

/** A touch is a tap when it is this short (milliseconds), and stays this close to where it began (pixels). */
const TAP = { time: 260, far: 12 };
/** Two taps belong together when the second one comes this soon, this near. */
const TWICE = { time: 330, far: 46 };

/** The page around the picture: where it is, a line while it is drawn (null: it is finished), and the place that was meant. */
export type Paper = { area: () => { left: number; top: number; width: number; height: number } | null; draw: (stroke: Stroke | null) => void; mean: (at: Spot) => void };

/** The fingers of this user on the picture of this match. They come with their places on the page. */
export class Fingers {
  private view: Picture | null = null;
  private paper: Paper = { area: () => null, draw: () => {}, mean: () => {} };
  private readonly strokes = new Map<number, Stroke>();
  private last = { x: 0, y: 0, t: -1e9 };

  constructor(private readonly game: Game, private readonly devices: Devices) {}

  /** The picture as it is now (null while there is none). */
  look(view: Picture | null) {
    this.view = view;
  }
  serve(paper: Paper) {
    this.paper = paper;
  }

  private at(x: number, y: number, t: number) {
    const box = this.paper.area();
    return box && { x: x - box.left, y: y - box.top, t };
  }
  down(id: number, x: number, y: number, t: number) {
    const p = this.at(x, y, t);
    if (p) this.strokes.set(id, [p]);
  }
  move(id: number, x: number, y: number, t: number) {
    const s = this.strokes.get(id), p = s && this.at(x, y, t);
    if (!p) return;
    s.push(p);
    if (gap(s[0], p) > TAP.far) this.paper.draw(s);
  }
  up(id: number, x: number, y: number, t: number) {
    const s = this.strokes.get(id), p = s && this.at(x, y, t);
    this.cancel(id);
    if (!p || !this.view) return;
    s.push(p);
    if (t - s[0].t < TAP.time && s.every((q) => gap(q, s[0]) < TAP.far)) this.tap(p);
    else this.mean(drawn(this.game, this.view, s));
  }
  cancel(id: number) {
    if (this.strokes.delete(id)) this.paper.draw(null);
  }
  /** A quick tap of the thumb that moves the stick: where that lies over the picture, it is meant for the picture. */
  touched(x: number, y: number, t: number) {
    const p = this.at(x, y, t), box = this.paper.area();
    if (p && box && p.x > 0 && p.x < box.width && p.y > 0 && p.y < box.height) this.tap(p);
  }

  private tap(p: Spot & { t: number }) {
    const twice = p.t - this.last.t < TWICE.time && gap(p, this.last) < TWICE.far;
    this.last = { ...p, t: twice ? -1e9 : p.t };
    if (this.view) this.mean(pointed(this.game, this.view, p, twice));
  }
  private mean(m: Meaning | null) {
    if (!m) return;
    this.devices.point(m.finger, m.flick);
    if (m.at) this.paper.mean(m.at);
  }
}
