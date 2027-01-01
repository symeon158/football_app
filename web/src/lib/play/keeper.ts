/**
 * The goalkeepers: where they stand, what they can reach, and what they do with the ball. Nothing is
 * drawn by lot beforehand: he needs a moment to read a shot, moves only so fast, and his arms are
 * only so long. What he reaches he holds or pushes away; what he does not reach goes in.
 */
import type { Vec } from "../match3d/director";
import { predict, TICK } from "./ball";
import type { Game } from "./game";
import { clamp, dist, len, mix, unit } from "./maths";
import { other, type Body } from "./team";

/** A diving goalkeeper's hands are this far from his feet, and nothing above this does he reach with both of them in the air (metres). */
const ARMS = 1.2, REACH = 2.65;

/** A goalkeeper going for a shot. */
export type Save = {
  /** Seconds since he moved, and from then until the ball is there. */
  t: number;
  eta: number;
  from: Vec;
  to: Vec;
  /** The way he dives along z (−1, 1); 0 = he stays on his feet. */
  side: number;
  will: "hold" | "parry" | "miss";
  /** The ball has come; he is up again this long after that. */
  met: boolean;
  down: number;
  /** He runs back to his line first: the arms only go up just before the ball is there. */
  back?: boolean;
};

const inBox = ({ L, pitch: { box } }: Game, k: Body, p: Vec) => p.x * -k.dir > L - box.deep && Math.abs(p.x) <= L && Math.abs(p.z) < box.half;

/** Seconds until he has read a shot: a good goalkeeper is quicker, and nobody is always equally quick. */
export function readTime(g: Game, k: Body) {
  return ((0.3 - 0.11 * k.skill.keep) * (0.75 + 0.5 * g.dice.next()) / g.mind(k).keep) * g.pitch.reading;
}

/** A cross comes in: does he come for it? */
export function readCross(g: Game, k: Body, at: Vec, t: number) {
  const far = len(at.x + k.dir * g.L, at.z);
  k.goTill = far < 8.5 && g.timeTo(k, at) < t - 0.15 && g.dice.next() < 0.3 + 0.5 * k.skill.keep ? g.now + t + 0.35 : 0;
}

/** His place: halfway between the ways to both posts, further out the further the ball is away. */
export function guard(g: Game, k: Body) {
  const { L, G } = g, b = g.ball, gx = -k.dir * L;
  // (A cross: he moves across to where he wants to be for the header.)
  const at = g.crossing && !g.unread(k.side) ? g.meeting : b.pos, far = len(at.x - gx, at.z);
  const dx = Math.max(0.6, (at.x - gx) * k.dir) * k.dir, near = unit(dx, at.z - G), wide = unit(dx, at.z + G);
  const to = unit(near.x + wide.x, near.z + wide.z), middle = clamp(at.z - (to.z / Math.abs(to.x)) * Math.abs(dx), -G + 0.5, G - 0.5);
  if (g.aerial && g.now < k.goTill) {
    k.spot = { x: g.meeting.x - k.dir * 0.3, z: g.meeting.z };
    k.pace = g.topSpeed(k);
    k.watch = true;
    return;
  }
  let out = g.pitch.cage ? clamp(0.8 + (far - 5) * 0.13, 0.7, 3.2) : far > 45 ? 8 : far > 20 ? mix(2.7, 8, (far - 20) / 25) : clamp(0.8 + (far - 5) * 0.13, 0.7, 2.7), hurry = false;
  const o = b.owner !== null ? g.bodies[b.owner] : null;
  if (o && o.side !== k.side && !b.held && far < Math.min(24, 0.55 * L) && Math.abs(b.pos.z) < 16) {
    // Through on goal with nobody left to beat? Then he comes out and makes the goal small.
    const cover = g.outfield(k.side).some((p) => {
      const rx = p.a.pos.x - b.pos.x, rz = p.a.pos.z - b.pos.z, along = -(rx * to.x + rz * to.z);
      return along > 0.3 && Math.abs(rx * to.z - rz * to.x) < 2.2;
    });
    if (!cover) {
      out = clamp(far * 0.38, 1.5, 6);
      hurry = true;
    }
  }
  if (!b.held && g.possession !== k.side && g.users.some((h) => h.side === k.side && g.now < h.rush)) {
    // "Come out!": right up to the ball, but not far beyond his box.
    out = clamp(far - 0.7, out, g.pitch.box.deep + 3 * g.k);
    hurry = true;
  }
  k.spot = { x: gx + k.dir * Math.max(0.5, Math.abs(to.x) * out), z: middle + to.z * out };
  k.pace = hurry ? g.topSpeed(k) * 0.85 : clamp(dist(k.a.pos, k.spot) * 2.5, 1.2, 5.6);
  k.watch = true;
}

/** One step of his game during open play. */
export function keepGoal(g: Game, k: Body) {
  const b = g.ball, a = k.a;
  if (k.save) return finishSave(g, k);
  if (b.held) {
    if (b.owner === k.i && g.now >= k.thinkAt && !g.busy) {
      // Out to a free man, or a long kick when nobody is free.
      const free = g.outfield(k.side).filter((m) => {
        const foe = g.nearest(g.outfield(other(k.side)), m.a.pos);
        return dist(m.a.pos, a.pos) < 30 && foe !== null && dist(foe.a.pos, m.a.pos) > 5 * Math.max(0.6, g.k);
      });
      const asked = g.asked(k)?.by ?? null, m = asked && free.includes(asked) ? asked : free[Math.floor(g.dice.next() * free.length)];
      if (m && (m === asked || g.dice.next() < 0.7)) g.fromTheHands(k, false, unit(m.a.pos.x - a.pos.x, m.a.pos.z - a.pos.z));
      else g.fromTheHands(k, true, unit(k.dir * 2, g.dice.error() * 0.6));
    }
    return;
  }
  if (b.netted || a.fall > 0) return;
  const shot = g.shot;
  if (shot && b.shot && g.bodies[shot.by].side !== k.side) {
    if (g.now >= shot.read) goFor(g, k);
    return;
  }
  if (!inBox(g, k, b.pos) || g.now < k.touchAt || g.now < k.slowTill) return;
  const near = dist(a.pos, b.pos);
  if (b.owner === null) {
    if (g.aerial && b.y > 1.5) {
      // A cross within his reach: into his arms, or away with both fists.
      if (near > 1.15 || b.y > 2.85) return;
      grab(k, b.y);
      if (g.dice.next() < 0.55 + 0.4 * k.skill.keep) return g.hold(k);
      return parry(g, k, unit(k.dir * 1.5, g.dice.error()), 10, 3.5);
    }
    if (near < 1.05 && b.y < 2.4) {
      grab(k, b.y);
      g.hold(k);
    }
    return;
  }
  // At the feet of an attacker: he throws himself at the ball.
  const o = g.bodies[b.owner];
  if (o.side === k.side || near > 1.25 || g.now < k.duelAt || g.shooting(o)) return;
  const gets = (0.5 + 0.35 * k.skill.keep - 0.3 * o.skill.touch) * g.mind(k).keep * (o.a.skill > 0 ? 0.5 : 1);
  if (g.dice.next() < gets) {
    grab(k, b.y);
    g.count(k, "saves");
    g.hold(k);
    o.slowTill = g.now + 0.5;
  } else {
    k.duelAt = g.now + 1;
    k.slowTill = g.now + 0.7;
  }
}

function grab(k: Body, y: number) {
  Object.assign(k.a, { catching: 0.95, contactIn: 0.12, reachY: y });
}

function parry(g: Game, k: Body, way: Vec, speed: number, up: number) {
  g.off(k, { x: way.x * speed, z: way.z * speed }, up);
  k.touchAt = g.now + 0.6;
}

/** He has read the shot: how far can he get before the ball is there? */
function goFor(g: Game, k: Body) {
  const { L, G } = g, H = g.pitch.goalHeight, b = g.ball, a = k.a, gx = -k.dir * L, shot = g.shot!, keep = k.skill.keep * g.mind(k).keep;
  const path = predict(b, 2.2, g.pitch);
  /** Where the ball crosses a line in front of the goal. */
  const crossing = (x: number) => {
    const i = path.findIndex((q) => (q.x - x) * k.dir <= 0);
    if (i < 1) return i === 0 ? path[0] : null;
    const p = path[i - 1], q = path[i], f = (p.x - x) / (p.x - q.x || 1);
    return { t: mix(p.t, q.t, f), z: mix(p.z, q.z, f), y: mix(p.y, q.y, f), v: q.v };
  };
  shot.read = Infinity; // decided
  let at = crossing(a.pos.x + k.dir * 0.3), back = 0;
  const line = crossing(gx);
  if (!at) return; // too weak to reach him: a loose ball
  const on = line !== null && Math.abs(line.z) < G + 0.3 && line.y < H + 0.25;
  if (!on && (line === null || Math.abs(line.z) > G + 1.1 || line.y > H + 0.9)) return; // he sees that it goes wide
  if (line !== null && at.y > REACH) {
    // Over his head: back to his line as fast as he can.
    const home = { x: gx + k.dir * 0.4, z: clamp(line.z, -G, G) }, need = (0.25 + dist(a.pos, home) / (4.4 + 1.3 * keep)) * (1 + 0.12 * g.dice.error()), part = Math.min(1, line.t / need);
    k.save = {
      t: 0, eta: line.t, side: 0, will: part < 1 || !on ? "miss" : g.dice.next() < 0.5 + 0.4 * keep ? "hold" : "parry", met: false, down: 0.45, back: true,
      from: { ...a.pos }, to: { x: mix(a.pos.x, home.x, part), z: mix(a.pos.z, home.z, part) },
    };
    a.reachY = line.y;
    return;
  }

  const pace = (3.3 + 1.5 * k.skill.keep) * g.mind(k).keep;
  if (b.curl) {
    // It bends in from outside: perhaps he gets to it better a little further back.
    const spare = (q: { t: number; z: number }, s: number) => clamp((q.t - 0.05) * pace, 0, 2.6) - len(q.z - a.pos.z, s);
    for (let s = 0.6; s < (a.pos.x - gx) * k.dir - 0.3; s += 0.6) {
      const q = crossing(a.pos.x + k.dir * (0.3 - s));
      if (q && spare(q, s) > spare(at, back)) [at, back] = [q, s];
    }
  }
  let eta = Math.max(0.05, at.t), side = at.z >= a.pos.z ? 1 : -1;
  const gap = len(at.z - a.pos.z, back);
  let move = clamp((eta - 0.05) * pace, 0, 2.6), wrong = false;
  if (shot.penalty) {
    // From eleven metres he has to choose a side before the ball is struck.
    const guess = g.guess ?? (g.dice.next() < 0.36 ? 1 : g.dice.next() < 0.56 ? -1 : 0);
    if (guess !== 0) {
      wrong = guess !== side;
      side = guess;
      move = 2.1;
    }
  }
  const stand = !wrong && at.y < 2.35 && gap < 0.55 + clamp((eta - 0.25) * 3.2, 0, 2.2);
  // (Nobody gets every take-off right.)
  const got = ARMS + move - gap - Math.max(0, at.y - 1.75) * 0.8 + g.dice.error() * 0.42;
  let will: Save["will"] = "miss";
  if (stand) will = at.v < 21 + 6 * keep || g.dice.next() < 0.5 * keep ? "hold" : "parry";
  else if (!wrong && got > 0) will = got > 0.4 && at.v < 20 && g.dice.next() < 0.25 + 0.5 * keep ? "hold" : "parry";
  else if (!wrong && got > -0.3 && g.dice.next() < 0.35 * keep) will = "parry"; // a fingertip
  if (!on && will !== "miss") will = g.dice.next() < 0.5 ? "miss" : "parry";
  eta = Math.max(0.09, eta);
  k.save = {
    t: 0, eta, side: stand ? 0 : side, will, met: false, down: stand ? (will === "hold" ? 0.45 : 0.2) : 0.95,
    from: { ...a.pos },
    to: { x: clamp(a.pos.x - k.dir * back, -L + 0.3, L - 0.3), z: stand ? at.z : will === "miss" ? a.pos.z + side * move : at.z - side * ARMS },
  };
  a.contactIn = eta;
  a.reachY = at.y;
  if (stand) a.catching = eta + k.save.down;
  else a.dive = side * k.dir;
}

/** Off he goes: across, the ball arrives, down and up again. Also runs on after the whistle. */
export function finishSave(g: Game, k: Body) {
  const s = k.save, a = k.a, b = g.ball;
  if (!s) return;
  s.t += TICK;
  // Most of the way is covered in the air.
  const f = clamp((s.t / s.eta - (s.side ? 0.12 : 0)) / 0.95, 0, 1), e = f * f * (3 - 2 * f);
  const x = mix(s.from.x, s.to.x, e), z = mix(s.from.z, s.to.z, e);
  a.vel = s.side ? { x: 0, z: 0 } : { x: (x - a.pos.x) / TICK, z: (z - a.pos.z) / TICK };
  a.pos.x = x;
  a.pos.z = z;
  if (s.back && s.eta - s.t < 0.5) {
    s.back = false;
    if (s.will !== "miss") Object.assign(a, { contactIn: s.eta - s.t, catching: s.eta - s.t + s.down });
  }
  if (!s.met) {
    if ((b.pos.x - a.pos.x) * k.dir > 0.35 && s.t < s.eta + 0.06) return;
    s.met = true;
    const hands = a.pos.z + s.side * ARMS;
    // (Somebody may have deflected it on the way: then he grasps at nothing.)
    if (s.will === "miss" || !b.shot || b.netted || b.owner !== null || Math.abs(b.pos.z - hands) > 0.75) return;
    g.count(k, "saves");
    if (s.will === "hold") {
      g.saved(k, "Saved!");
      return g.hold(k);
    }
    g.saved(k, "What a save!");
    // Pushed away to the side: often behind for a corner, sometimes back to somebody's feet.
    const out = s.side || (g.dice.next() < 0.5 ? 1 : -1), behind = Math.abs(b.pos.z) > 2.1 * (g.G / 3.66) && g.dice.next() < 0.55;
    parry(g, k, unit(behind ? -k.dir * 0.9 : k.dir * (0.4 + g.dice.next()), out * 1.5), 6 + 4 * g.dice.next(), 1.5 + 2 * g.dice.next());
    return;
  }
  if (s.t < s.eta + s.down) return;
  a.dive = 0;
  a.vel = { x: 0, z: 0 };
  k.save = null;
  k.slowTill = g.now + (s.side ? 0.35 : 0);
}
