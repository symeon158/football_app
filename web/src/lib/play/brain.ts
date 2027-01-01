/**
 * The computer's football: where everybody goes with and without the ball, how a defender deals with
 * the man on the ball, what the computer does when it has the ball, who a pass is meant for, and
 * who stands where at a restart. Goalkeepers have their own file (`keeper.ts`).
 */
import type { Side, Vec } from "../match3d/director";
import { arrival, rolling } from "./ball";
import type { Game, RestartKind } from "./game";
import { guard } from "./keeper";
import { clamp, cos, dist, len, mix, sin, unit } from "./maths";
import { other, type Body } from "./team";

/* -------------------------------------------------- judging a situation */

/** How dangerous the ball is there for the side attacking towards `dir`: 0 (far away) … 1 (on the goal line). */
export function threat(g: Game, dir: number, p: Vec) {
  const d = len(Math.max(0, g.L - p.x * dir), p.z), wide = Math.abs(p.z) / (d + 3);
  return (1 - 0.6 * wide * wide) / (1 + (d * d) / g.pitch.near);
}

/**
 * What it is worth to have the ball there with probability `safe` — and otherwise to lose it there.
 * Every metre forward counts a little, the goal counts most, and in front of one's own goal
 * losing it is worse than anything.
 */
function worth(g: Game, dir: number, p: Vec, safe: number, bold: number) {
  const have = 0.02 + (0.36 * (p.x * dir + g.L)) / (2 * g.L) + threat(g, dir, p);
  return safe * have - (1 - safe) * (0.01 + 0.8 * threat(g, -dir, p)) * (1 - 0.6 * bold);
}

/** About how often a shot from there goes in (0–1). */
export function chance(g: Game, p: Body): number {
  const { L, G } = g, b = g.ball.pos, x = Math.max(0.5, L - b.x * p.dir), d = len(x, b.z);
  if (d > 30) return 0;
  const seen = (2 * G * x) / (d * d); // how wide the goal looks from there
  let c = clamp((seen - 0.2) * 1.1, 0, 0.85) * (0.7 + 0.5 * p.skill.shot) * (1 - 0.4 * g.pressure(p));
  const u = unit(p.dir * L - b.x, -b.z);
  for (const o of g.outfield(other(p.side))) {
    const rx = o.a.pos.x - b.x, rz = o.a.pos.z - b.z, along = rx * u.x + rz * u.z;
    if (along > 0.4 && along < d && Math.abs(rx * u.z - rz * u.x) < 0.7 + along * 0.06) c *= 0.55; // a man in the way
  }
  return c;
}

/** The chance that a pass gets there: can an opponent reach its way before it does? */
function safety(g: Game, side: Side, at: Vec, time: number, high = false): number {
  const b = g.ball.pos, dx = at.x - b.x, dz = at.z - b.z, l2 = dx * dx + dz * dz || 1, l = Math.sqrt(l2);
  let margin = 9, open = 1;
  for (const o of g.outfield(other(side))) {
    // Somebody right in front of the passer.
    const rx = o.a.pos.x - b.x, rz = o.a.pos.z - b.z, along = (rx * dx + rz * dz) / l;
    if (along > 0 && along < 2.5 && Math.abs(rx * dz - rz * dx) / l < (high ? 0.4 : 0.55)) open = 0.45;
    // Over the heads nobody can cut it out; it is decided where it comes down.
    const k = high ? 1 : clamp(((o.a.pos.x - b.x) * dx + (o.a.pos.z - b.z) * dz) / l2, 0.1, 1);
    margin = Math.min(margin, g.timeTo(o, { x: b.x + dx * k, z: b.z + dz * k }) + 0.1 + 0.6 * g.mind(o).react - time * k * (0.7 + 0.3 * k));
  }
  return clamp(0.5 + margin * 1.1, 0.03, 0.97) * open;
}

/** Where a team-mate will be when a pass reaches him, and when. */
function meet(g: Game, m: Body, high: boolean) {
  const { L, W } = g, b = g.ball.pos;
  const v = g.onward(m);
  let t = 0.7, at = m.a.pos;
  for (let i = 0; i < 3; i++) {
    const on = m.away ? Math.min(t, 1.5) : Math.min(t, 1.1) * 0.85;
    at = { x: clamp(m.a.pos.x + v.x * on, -L + 1.5, L - 1.5), z: clamp(m.a.pos.z + v.z * on, -W + 1, W - 1) };
    const d = dist(b, at);
    t = high ? 0.85 + d / 34 : rolling(d, arrival(d)).time;
  }
  return { at, t };
}

/** How fast a ball played into space still rolls where he runs onto it. */
const SOFT = 5.5;

/**
 * A ball into the space in front of him: as far ahead as he still gets to it before anybody else
 * (their goalkeeper comes out for it, too). `t`: when the ball is there; `speed`: along the grass.
 */
export function space(g: Game, m: Body, high: boolean) {
  const { L, W } = g, b = g.ball.pos, foes = [...g.outfield(other(m.side)), g.keeper(other(m.side))], v = g.lead(m), late = g.late(m, v), edge = g.pitch.cage ? 2.5 : 5;
  let best = { at: m.a.pos, t: 0.7, speed: 12 }, bs = -Infinity;
  for (const part of [1, 0.75, 0.5]) {
    let t = 0.8, at = m.a.pos, speed = 12;
    for (let i = 0; i < 6; i++) {
      const on = Math.max(0, Math.min(t, 2.6) - late) * part; // (he has to get going first)
      at = { x: clamp(m.a.pos.x + v.x * on, -L + edge, L - edge), z: clamp(m.a.pos.z + v.z * on, -W + 2, W - 2) };
      const d = dist(b, at);
      if (high) t = 0.85 + d / 34;
      else ({ speed, time: t } = rolling(d, SOFT));
    }
    let spare = 9;
    for (const o of foes) spare = Math.min(spare, g.timeTo(o, at) + 0.1 + 0.6 * g.mind(o).react - t);
    const s = clamp(spare, -1, 0.5) + 0.4 * part;
    if (s > bs) [bs, best] = [s, { at, t, speed }];
  }
  return best;
}

/**
 * The team-mate a pass in this direction is meant for. The direction counts most, then a free man
 * at a sensible distance (`far`: how far the user has charged it). `into`: the one who can best run
 * onto a ball in front of him.
 */
export function choosePass(g: Game, from: Body, dir: Vec, high: boolean, far?: number, into = false): { to: Body } | null {
  const line = g.offsideAt(from.side), b = g.ball.pos, marked = g.handOf(from)?.mate;
  let best: Body | null = null, bs = Infinity;
  for (const m of g.bodies) {
    if (m.side !== from.side || m === from || m.out || m.a.fall > 0 || (into && m.a.isKeeper)) continue;
    const on = high ? 0.9 : into ? 0.7 : 0.45, v = into ? g.lead(m) : g.onward(m), x = m.a.pos.x + v.x * on - b.x, z = m.a.pos.z + v.z * on - b.z, d = len(x, z);
    if (d < 2.5 || d > (high ? 54 : into ? 42 : 38)) continue;
    const c = (x * dir.x + z * dir.z) / d;
    if (c < 0.42) continue; // more than 65° off
    const { at, t } = into ? space(g, m, high) : meet(g, m, high);
    let s = (1 - c) * 9 + (1 - safety(g, from.side, at, t, high)) * 0.9;
    s += far !== undefined ? Math.abs(d - far) / 12 : high ? Math.abs(d - 26 * g.k) / 30 : into ? Math.abs(d - 16 * g.k) / 30 : d / 26 + (d < 5 ? 0.3 : 0);
    if (into) s += (g.offside(m, line) ? 1.4 : 0) - 0.5 * clamp(((at.x - b.x) * m.dir) / (15 * g.k), -1, 1);
    if (m.a.isKeeper) s += 1.2;
    if (g.offside(m, line)) s += 1.6; // only when he is clearly the one that is meant
    if (m.i === marked) s -= 0.2; // the marked man stays the marked man unless another is clearly better
    if (s < bs) [bs, best] = [s, m];
  }
  return best && { to: best };
}

/** From out wide near the goal line: the team-mate in front of goal a cross is meant for (`only`: this one, if he waits there). */
export function attackerFor(g: Game, from: Body, only: Body | null = null): Body | null {
  const d = from.dir;
  if (g.pitch.cage || from.a.pos.x * d < 27 || Math.abs(from.a.pos.z) < 12.5) return null;
  const line = g.offsideAt(from.side);
  let best: Body | null = null, bs = -Infinity;
  for (const m of g.outfield(from.side)) {
    const u = m.a.pos.x * d, z = Math.abs(m.a.pos.z);
    if (m === from || (only && m !== only) || m.a.fall > 0 || u < 34 || z > 13 || g.offside(m, line)) continue;
    const foe = g.nearest(g.outfield(other(from.side)), m.a.pos);
    const s = 0.3 * Math.min(4, foe ? dist(foe.a.pos, m.a.pos) : 4) + 0.6 * m.skill.strength - 0.05 * Math.abs(u - 44) - 0.04 * z;
    if (s > bs) [bs, best] = [s, m];
  }
  return best;
}

/* ------------------------------------------------- everybody without the ball */

/** Where everybody goes, worked out ten times a second. */
export function plan(g: Game) {
  const { L, W } = g, b = g.ball, r = g.receiver;
  // A pass on its way: they already move for where it arrives.
  const ball = b.owner === null && r >= 0 ? (g.path.find((q) => q.t >= g.arrivalIn) ?? b.pos) : b.pos;
  const at = { x: clamp(ball.x, -L, L), z: clamp(ball.z, -W, W) };
  attack(g, g.possession, at);
  const them = other(g.possession), was = g.unread(them);
  defend(g, them, was ? { x: clamp(was.x, -L, L), z: clamp(was.z, -W, W) } : at);
  for (const side of ["home", "away"] as const) guard(g, g.keeper(side));
}

/** Small steps aside in search of space. */
const AROUND = [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, -4], [4, -4], [-4, 4]] as const;

function attack(g: Game, side: Side, at: Vec) {
  const men = g.outfield(side), foes = g.outfield(other(side)), pros = g.pros(side), led = pros.filter((h) => g.led(h)).map((h) => h.me);
  if (men.length === 0) return;
  const { L, W, k } = g, d = men[0].dir, u = at.x * d, push = g.push[side] * k;
  // Forwards stay level with the last defender until they run in behind.
  let last = -L;
  for (const o of foes) last = Math.max(last, o.a.pos.x * d);
  const front = clamp(Math.max(last - 0.5, u), 2, L - Math.max(4, 6 * k));
  // Nobody waits for the ball in an offside position.
  const line = Math.max(g.offsideAt(side) - 0.1, u); // (a pass that is on its way they may follow)
  const top = Math.min(front, Math.max(u + 24 * k, 2)), back = clamp(u - 17 * k + push, -33 * k, 12 * k + push);
  const order = [...men].sort((p, q) => q.line - p.line || p.i - q.i).filter((p) => p.i !== g.ball.owner);
  const spots: Vec[] = [], fill = boxed(g, order, d, at);
  order.forEach((p) => {
    p.job = null;
    p.waited = 0;
    p.away = false;
    if (led.includes(p.i)) {
      // The user takes him where they like; the others keep out of his way.
      p.spot = { ...p.a.pos };
      spots.push(p.spot);
      return;
    }
    let to: Vec, pace = 0;
    const flank = Math.abs(p.a.base.z) > 14 * k;
    const post = fill.get(p);
    if (post) {
      to = post;
      pace = g.topSpeed(p) * 0.92;
    } else {
      // Full-backs join in once the ball is in the other half.
      const row = clamp(p.line + (flank && p.line < 0.3 && u > -4 * k - push * 2 ? 0.36 + push * 0.04 : 0), 0, 1);
      const x = mix(back, top, row), z = clamp(p.a.base.z * 1.12 + at.z * 0.2, -W + 2, W - 2);
      const sent = g.now < p.dash;
      const run = sent || (p.line > 0.45 && u > -20 * k && g.ball.owner !== null && (g.now * 0.23 + p.i * 0.381966) % 1 < (p.line > 0.62 ? 0.7 : 0.3) * (1 + push * 0.07));
      if (run) {
        // (Who is sent runs on from wherever he is.)
        const here = p.a.pos.x * d;
        to = { x: Math.min(L - 8 * k, Math.max(last, u, sent ? here : -L) + 8 * k) * d, z: sent ? p.a.pos.z * 0.9 : z * 0.72 };
        pace = g.topSpeed(p);
        p.away = to.x * d > Math.max(0, here);
      } else {
        const near = len(x * d - at.x, z - at.z) < 30;
        let bs = -Infinity;
        to = { x: x * d, z };
        for (let i = near ? 0 : AROUND.length; i <= AROUND.length; i++) {
          // Also where he was going already: he does not change his mind for nothing.
          const c = i < AROUND.length ? { x: x * d + AROUND[i][0], z: z + AROUND[i][1] } : { ...p.spot };
          if (c.x * d > line) c.x = line * d;
          const off = len(c.x - x * d, c.z - z);
          if (off > 7.5 || Math.abs(c.x) > L - 2 || Math.abs(c.z) > W - 1.5) continue;
          let free = 7;
          for (const o of foes) free = Math.min(free, dist(o.a.pos, c));
          let v = free - off * 0.22 + (i === AROUND.length ? 0.9 : 0);
          for (const q of spots) v -= Math.max(0, 7 - dist(q, c)) * 0.6;
          v -= Math.max(0, 6 - dist(at, c)) * 0.7;
          if (near && !clearWay(foes, at, c)) v -= 2.2;
          if (v > bs) [bs, to] = [v, c];
        }
      }
    }
    if (to.x * d > line) to = { x: line * d, z: to.z };
    spots.push(to);
    p.spot = to;
    const far = dist(p.a.pos, to);
    p.pace = pace || (far > 15 ? g.topSpeed(p) * 0.9 : far > 5 ? p.skill.run : 3.4);
    p.watch = far < 7;
  });
  // They have said where they want the ball.
  for (const h of pros) if (h.call) g.bodies[h.me].away = h.call.ahead;
}

/** The ball is out wide: four of them fill the box (near post, far post, middle, edge). On its way through the air those who are there go for the nearest of these places, and nobody runs out of the box. */
function boxed(g: Game, order: readonly Body[], d: number, at: Vec): Map<Body, Vec> {
  const fill = new Map<Body, Vec>(), from = g.crossing ? g.struckAt : at, s = from.z >= 0 ? 1 : -1;
  if (g.pitch.cage || (!g.crossing && (at.x * d <= 24 || Math.abs(at.z) <= 12))) return fill;
  const posts = [[47, 2.6 * s], [45.5, -4.6 * s], [41.5, -0.5 * s], [35, 3 * s]].map(([x, z]) => ({ x: x * d, z }));
  if (!g.crossing) {
    posts.forEach((to, n) => order[n] && fill.set(order[n], to));
    return fill;
  }
  const near = order.filter((p) => p.i !== g.receiver && p.a.pos.x * d > 30 && Math.abs(p.a.pos.z) < 18);
  for (const to of posts) {
    const p = g.nearest(near.filter((q) => !fill.has(q)), to);
    if (p) fill.set(p, to);
  }
  for (const p of near) if (!fill.has(p)) fill.set(p, { ...p.a.pos });
  return fill;
}

/** No opponent stands in the way between two points. */
function clearWay(foes: readonly Body[], a: Vec, b: Vec) {
  const dx = b.x - a.x, dz = b.z - a.z, l = len(dx, dz) || 1;
  return !foes.some((o) => {
    const rx = o.a.pos.x - a.x, rz = o.a.pos.z - a.z, along = (rx * dx + rz * dz) / l;
    return along > 0.8 && along < l - 0.5 && Math.abs(rx * dz - rz * dx) / l < 1.3;
  });
}

function defend(g: Game, side: Side, at: Vec) {
  const men = g.outfield(side);
  if (men.length === 0) return;
  const { L, W, k, pitch: { box } } = g, d = men[0].dir, u = at.x * d, goal = { x: -d * L, z: 0 };
  const hands = g.users.filter((h) => h.side === side && h.there && g.led(h)), users = hands.map((h) => g.bodies[h.me]);
  const push = g.push[side] * k, back = clamp(u * 0.62 - 17 * k + push * 0.8, -42 * k, -2 * k + push), front = back + 27 * k - 5 * k * clamp((-u - 20 * k) / (25 * k), 0, 1);
  // With so few men nobody can be spared to stand behind the one who goes to the ball.
  const few = men.length < 5;
  for (const p of men) {
    p.job = null;
    p.away = false;
    p.spot = { x: mix(back, front, p.line) * d, z: clamp(p.a.base.z * 0.72 + at.z * 0.34, -W + 2, W - 2) };
  }

  if (g.ball.held) {
    // The goalkeeper has it in his hands: they get back into shape and leave him alone.
    for (const p of men) {
      if (p.spot.x * d > L - box.deep - 4 * k) p.spot.x = d * (L - box.deep - 4 * k);
      p.waited = 0;
      p.pace = dist(p.a.pos, p.spot) > 6 ? p.skill.run : 3.6;
      p.watch = true;
    }
    g.presser[side] = -1;
    return;
  }

  // The man on the ball (or the one the pass is meant for): one goes to him, one covers behind.
  const loose = g.ball.owner === null && g.receiver < 0;
  const order = [...men].filter((p) => p.a.fall <= 0).sort((p, q) => rank(p) - rank(q) || p.i - q.i);
  function rank(p: Body) {
    return g.timeTo(p, at) + Math.max(0, p.a.pos.x * d - u) * 0.12 - (p.i === g.presser[side] ? 0.25 : 0);
  }
  const free = order.filter((p) => !users.includes(p));
  // The user's own man does the pressing if he is near enough; after a while a team-mate helps him.
  // (Who plays one man leaves it to the others until he goes in himself.)
  const goes = hands.map((h, i) => dist(users[i].a.pos, at) < Math.max(7, 11 * k) && (h.pro ? g.jockey(h) : g.now - h.lost < g.help)), his = goes.includes(true);
  // A user wants somebody else to go in, too.
  const hard = g.users.some((h) => h.side === side && g.now < h.urge);
  g.presser[side] = free[0]?.i ?? -1; // (the job does not hop from one man to the next)
  if (free[0]) free[0].job = !his || hard ? "press" : few ? null : "cover";
  if (free[1] && !his && !few) free[1].job = hard ? "press" : "cover";
  users.forEach((p, i) => {
    if (!p.a.isKeeper) p.job = goes[i] ? "cover" : null;
  });
  for (const p of men) {
    const near = dist(p.a.pos, g.ball.pos);
    if (p.job === "press" && !loose && near < 2.7) {
      p.waited += 0.1;
      const mind = g.mind(p), danger = hard ? 0.25 : u < -30 * k ? 0.5 : 1;
      if (p.waited > mind.patience * danger && g.now > p.duelAt) {
        p.goTill = g.now + 0.8;
        p.waited = 0;
      }
      // Being run past: now and then a slide, as the last way out (rarely in his own box).
      const o = g.ball.owner !== null ? g.bodies[g.ball.owner].a : null;
      if (o && near > 1.1 && len(o.vel.x, o.vel.z) > 5.5 && g.now > p.duelAt && g.dice.next() < mind.slide * (u < -L + box.deep ? 0.25 : 1) * (p.card ? 0.25 : 1)) g.slideIn(p); // (with a card he is careful)
    } else p.waited = Math.max(0, p.waited - 0.05);
  }

  // Everybody else: his place in the formation, pulled towards the most dangerous opponent near it.
  const rest = men.filter((p) => !p.job && !users.includes(p) && !(g.crossing && p.i === g.rival));
  const foes = g.outfield(other(side)).filter((o) => o.i !== g.ball.owner && o.i !== g.receiver).sort((p, q) => p.a.pos.x * d - q.a.pos.x * d || p.i - q.i);
  for (const o of foes) {
    const deep = o.a.pos.x * d, close = g.crossing && deep < -L + 20; // (a high ball comes into the box: everybody stays with his man)
    let m: Body | null = null, bd = g.pitch.cage ? 25 : 10;
    for (const p of rest) {
      const far = dist(close ? p.a.pos : p.spot, o.a.pos);
      if (far < bd) [bd, m] = [far, p];
    }
    if (!m) continue;
    rest.splice(rest.indexOf(m), 1);
    const toGoal = unit(goal.x - o.a.pos.x, goal.z - o.a.pos.z), toBall = unit(at.x - o.a.pos.x, at.z - o.a.pos.z);
    const mark = g.mindOf(side).mark, tight = clamp(0.95 - (deep + 28 * k) / (55 * k), 0.3, 0.95) * (close ? 0.7 + 0.3 * mark : mark);
    const by = { x: o.a.pos.x + o.a.vel.x * 0.25 + toGoal.x * 1.3 + toBall.x * 0.7, z: o.a.pos.z + o.a.vel.z * 0.25 + toGoal.z * 1.3 + toBall.z * 0.7 };
    m.spot = { x: mix(m.spot.x, by.x, tight), z: mix(m.spot.z, by.z, tight) };
  }
  for (const p of men) {
    const far = dist(p.a.pos, p.spot), behind = p.a.pos.x * d - p.spot.x * d > 4; // caught upfield: hurry back
    p.pace = far > 9 || (behind && far > 5) ? g.topSpeed(p) * 0.95 : far > 3 ? p.skill.run : 3.6;
    p.watch = far < 8;
  }
}

/** Deals with the man on the ball: stays `stand` metres goal-side of the ball, or goes in for it. */
export function press(g: Game, p: Body, stand: number) {
  const b = g.ball, o = b.owner ?? (g.receiver >= 0 ? g.receiver : null);
  const at = b.owner === null && g.receiver >= 0 ? (g.path.find((q) => q.t >= g.arrivalIn) ?? b.pos) : b.pos;
  const v = o === null ? b.vel : g.bodies[o].a.vel, to = unit(-p.dir * g.L - at.x, -at.z);
  const off = g.now < p.goTill ? 0.25 : stand, soon = off < 0.3 ? 0.08 : 0.18;
  const dx = at.x + v.x * soon + to.x * off - p.a.pos.x, dz = at.z + v.z * soon + to.z * off - p.a.pos.z, far = len(dx, dz);
  const along = clamp(1 - (far - 2) / 6, 0, 1), top = g.topSpeed(p); // near him, he moves as the man on the ball moves
  let x = v.x * along + dx * 3.2, z = v.z * along + dz * 3.2;
  const s = len(x, z);
  if (s > top) {
    x *= top / s;
    z *= top / s;
  }
  p.want = { x, z };
  p.watch = far < 3;
}

/* ----------------------------------------------------- the computer on the ball */

/** What a pass to the man whom a user plays is worth on top. */
const STAR = 0.03;

/** Sixteen ways to run, as directions relative to the way his side attacks. */
const WAYS = Array.from({ length: 16 }, (_, i) => ({ x: cos((i / 16) * 6.283185307179586), z: sin((i / 16) * 6.283185307179586) }));

/** Runs with the ball, and now and then decides what to do with it. */
export function carry(g: Game, p: Body) {
  if (g.tick % 6 === 0 && !g.busy && answer(g, p)) return;
  if (g.now >= p.thinkAt && !g.busy) {
    p.thinkAt = g.now + g.mind(p).think * (0.8 + 0.4 * g.dice.next());
    if (decide(g, p)) return;
  }
  // Along the lines, not over them (and not along the boards).
  const { L, W } = g, edge = g.pitch.cage ? 1.4 : 0.6, h = p.heading, z = p.a.pos.z + h.z * 3.2, x = p.a.pos.x + h.x * 3.2;
  if (Math.abs(z) > W - edge && h.z * z > 0) p.heading = unit(Math.abs(h.x) > 0.3 ? h.x : p.dir, -Math.sign(z) * 0.25);
  else if (Math.abs(x) > L - edge && h.x * x > 0) p.heading = unit(-Math.sign(x) * 0.25, p.a.pos.z > 0 ? -1 : 1);
  // As fast as the space ahead allows.
  let room = 9;
  for (const o of g.outfield(other(p.side))) {
    const rx = o.a.pos.x - p.a.pos.x, rz = o.a.pos.z - p.a.pos.z, along = rx * p.heading.x + rz * p.heading.z;
    if (along > 0 && Math.abs(rx * p.heading.z - rz * p.heading.x) < 1.6) room = Math.min(room, along);
  }
  const v = room > 6 ? g.topSpeed(p) * 0.95 : clamp(3.4 + room * 0.6, 4, p.skill.run);
  p.want = { x: p.heading.x * v, z: p.heading.z * v };
}

/** A team-mate who is played by a user calls for the ball: he gets it, as long as there is a way to him. */
function answer(g: Game, p: Body): boolean {
  const { by: m, ahead } = g.asked(p) ?? {};
  if (!m || m.a.fall > 0 || g.offside(m)) return false;
  const far = dist(m.a.pos, p.a.pos);
  if (far < 2.5 || far > 48) return false;
  m.away = Boolean(ahead);
  for (const high of far > 14 ? [false, true] : [false]) {
    const { at, t } = meet(g, m, high);
    if (safety(g, p.side, at, t, high) < 0.3) continue;
    g.pass(p, m, high);
    return true;
  }
  return false;
}

/** Shoot, cross, pass, take a man on, or run on. Returns true when he plays the ball. */
function decide(g: Game, p: Body): boolean {
  const { L, W, k } = g, mind = g.mind(p), dice = g.dice, d = p.dir, here = p.a.pos, u = here.x * d, press = g.pressure(p);
  const foes = g.outfield(other(p.side));

  const c = chance(g, p);
  if (c > 0.05 && c * (0.8 + 0.4 * dice.next()) > mind.trigger) {
    g.shoot(p, clamp(0.28 + 0.4 * dice.next() + (c < 0.2 ? 0.15 : 0), 0, 1), null);
    return true;
  }

  // The longer they have had the ball, the more they risk to get forward with it.
  const bold = clamp((g.now - g.won) / 7, 0, 1);

  // Which way to run: towards goal, but where there is room.
  let way = p.heading, run = -Infinity;
  for (const w of WAYS) {
    if (w.x < -0.3 && (u < -12 * k || w.x < -0.8)) continue; // never back towards his own goal
    const e = { x: w.x * d, z: w.z }, q = { x: here.x + e.x * 5.5, z: here.z + e.z * 5.5 };
    let keep = Math.abs(q.z) > W - 1 || Math.abs(q.x) > L - 1 ? 0.15 : 0.96;
    for (const o of foes) {
      const rx = o.a.pos.x - here.x, rz = o.a.pos.z - here.z, along = rx * e.x + rz * e.z;
      if (along < 0 || along > 9) continue;
      const side = Math.abs(rx * e.z - rz * e.x);
      keep *= 1 - 0.8 * clamp(1 - (side - 0.5) / 2.2, 0, 1) * clamp(1.15 - along / 9, 0, 1);
    }
    const same = e.x * p.heading.x + e.z * p.heading.z;
    const v = worth(g, d, q, keep * (0.8 + 0.2 * p.skill.touch), bold) + 0.004 * same;
    if (v > run) [run, way] = [v, e];
  }

  // Out wide near the goal line: a cross, if somebody waits for it.
  if (u > 34 && Math.abs(here.z) > 12.5) {
    const to = attackerFor(g, p);
    if (to && dice.next() < 0.3 + 0.4 * press) {
      g.cross(p, to);
      return true;
    }
  }

  // The best pass (they like to look for the man whom a user plays).
  const line = g.offsideAt(p.side), stars = g.pros(p.side).map((h) => h.me);
  let to: Body | null = null, high = false, pv = -Infinity;
  for (const m of g.outfield(p.side)) {
    if (m === p || m.a.fall > 0 || g.offside(m, line)) continue;
    const far = dist(m.a.pos, here);
    if (far < 4 || far > 46) continue;
    for (const up of far > Math.max(14, 17 * k) ? [false, true] : [false]) {
      const { at, t } = meet(g, m, up);
      const safe = safety(g, p.side, at, t, up) * (up ? 0.8 : 1);
      // Not straight back to where it came from; sideways and backwards only in need, and less and less.
      const v = worth(g, d, at, safe, bold) - (m.i === p.from ? 0.015 : 0) - clamp((3 - at.x * d + u) / 6, 0, 1) * (0.015 + 0.045 * bold) - clamp((u - 6 - at.x * d) / 10, 0, 1) * 0.08 + (stars.includes(m.i) ? STAR * safe : 0);
      if (v > pv) [pv, to, high] = [v, m, up];
    }
  }
  // With somebody on his toes running on is worth less; a player with less of an eye rather runs.
  const own = run - press * (0.03 + 0.5 * Math.max(0, run));
  if (to && pv - (1 - mind.eye) * 0.1 > own + 0.004) {
    g.pass(p, to, high);
    return true;
  }
  // In trouble in front of his own goal: away with it.
  if (u < -20 * k && press > 0.4 && dice.next() < 0.6) {
    g.clear(p);
    return true;
  }
  // A man right in front of him: round him with a skill move, if he has one.
  const foe = g.nearest(foes, here);
  if (foe && dist(foe.a.pos, here) < 2.3 && (foe.a.pos.x - here.x) * way.x + (foe.a.pos.z - here.z) * way.z > 0.4 && dice.next() < 0.08 + 0.3 * p.skill.touch) g.trick(p, dice.next() < 0.45 ? "spin" : dice.next() < 0.6 ? "step" : "knock");
  p.heading = way;
  return false;
}

/* -------------------------------------------------------------- restarts */

/** Who stands where at a restart (they have already taken up their usual places for it). */
export function restartBy(g: Game, kind: RestartKind, side: Side, spot: Vec, taker: Body) {
  const { L, W, pitch } = g, { box, cage } = pitch, d = taker.dir, z = spot.z >= 0 ? 1 : -1;
  const mates = g.outfield(side).filter((p) => p !== taker), foes = g.outfield(other(side));
  const put = (p: Body | undefined, x: number, zz: number) => {
    if (p) p.a.pos = { x: clamp(x, -L + 0.6, L - 0.6), z: clamp(zz, -W + 0.6, W - 0.6) };
  };
  const byDistance = (list: readonly Body[], p: Vec) => [...list].sort((a, b) => dist(a.a.pos, p) - dist(b.a.pos, p) || a.i - b.i);
  /** Each of these is marked by the nearest free opponent, on the side of the goal. */
  const mark = (list: Body[], gap: number) => {
    const free = [...foes];
    for (const m of list) {
      const o = byDistance(free, m.a.pos)[0];
      if (!o) return;
      free.splice(free.indexOf(o), 1);
      const u = unit(d * L - m.a.pos.x, -m.a.pos.z);
      put(o, m.a.pos.x + u.x * gap, m.a.pos.z + u.z * gap);
    }
  };

  if (kind === "throw") {
    // Two come short, one offers himself up the line.
    const near = byDistance(mates, spot);
    put(near[0], spot.x + d * 4.5, spot.z - z * 5);
    put(near[1], spot.x - d * 6.5, spot.z - z * 5.5);
    put(near[2], spot.x + d * 13, spot.z - z * 3.5);
    mark(near.slice(0, 3), 2.4);
  } else if (kind === "corner") {
    // The tall and strong men go into the box, two stay back, one comes short.
    const up = [...mates].sort((p, q) => q.line + q.skill.strength * 0.6 - (p.line + p.skill.strength * 0.6) || p.i - q.i);
    const at = [[47, 2.4], [45.5, -4.4], [42.5, -0.5], [41.5, 5], [40, -7], [33, 1], [45, 24]];
    at.forEach(([x, zz], i) => put(up[i], x * d, zz * z));
    put(up[7], 2 * d, 9 * z);
    put(up[8], 0, -9 * z);
    mark(up.slice(0, 5), 0.9);
  } else if (kind === "penalty") {
    // Everybody else waits outside the box, to the left and right of the taker.
    [...mates, ...foes].forEach((p, i) => put(p, d * (L - box.deep - 1.2 - (i % 3) * 0.9), (i % 2 ? 1 : -1) * (5.5 + Math.floor(i / 2) * 1.4)));
    const k = g.keeper(other(side));
    k.a.pos = { x: d * (L - 0.25), z: 0 };
  }

  // The rules' distance.
  const gap = kind === "throw" ? 2 : kind === "goalkick" ? 0 : pitch.gap;
  for (const p of foes) {
    const far = dist(p.a.pos, spot);
    if (far >= gap || kind === "penalty") continue;
    const u = far > 0.2 ? unit(p.a.pos.x - spot.x, p.a.pos.z - spot.z) : { x: d, z: 0 };
    put(p, spot.x + u.x * gap, spot.z + u.z * gap);
  }
  if (kind === "free") {
    const goal = { x: d * L, z: 0 }, far = dist(spot, goal);
    if (far < 38 && !cage) {
      // Three attackers wait at the edge of the box, each with his man.
      const up = [...mates].sort((p, q) => q.line - p.line || p.i - q.i), edge = Math.max(L - far + 6, L - 14);
      [[0, -5], [-1.5, -11], [-2, 7]].forEach(([x, zz], i) => put(up[i], (edge + x) * d, zz * z));
      mark(up.slice(0, 3), 1);
    }
    if (far < Math.min(32, 0.62 * L)) {
      // A wall on the way to the near post.
      const u = unit(goal.x - spot.x, z * 1.6 - spot.z), wall = byDistance(foes, spot).slice(0, cage ? foes.length >> 1 : far < 25 ? 4 : 3);
      wall.forEach((p, i) => {
        const s = (i - (wall.length - 1) / 2) * 0.72;
        put(p, spot.x + u.x * gap - u.z * s, spot.z + u.z * gap + u.x * s);
      });
    }
  }
  if (kind === "goalkick") {
    // Outside the box until the ball is played.
    for (const p of foes) if (-p.a.pos.x * d > L - box.deep - 1) put(p, -d * (L - box.deep - 2), p.a.pos.z);
  }
}
