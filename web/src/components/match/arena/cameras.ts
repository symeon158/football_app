/**
 * The TV cameras. Open play is filmed the way broadcasters do it: one camera high in the main
 * stand with a long lens, panning ahead of the ball and zooming in near goal. Around it: a walk
 * along the faces of the two teams before the match, a swoop down to the centre circle at
 * kick-off, a camera by the corner flag for celebrations and two replay angles. A match played by
 * hand has a higher, wider and calmer main camera, and one behind the taker of a penalty. On a small
 * pitch every camera is nearer, and those down at the grass stay inside the fence.
 */
import * as THREE from "three";

import type { Stage } from "@/lib/match3d/stage";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (t: number) => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** A number that follows its target like a camera on a good tripod: no jumps, no jerks. */
class Glide {
  private v = 0;
  constructor(public x: number) {}
  jump(x: number) {
    this.x = x;
    this.v = 0;
  }
  /** `time`: roughly how long it takes to catch up (seconds). */
  to(target: number, time: number, dt: number) {
    const w = 2 / time, e = Math.exp(-w * dt), d = this.x - target, k = (this.v + w * d) * dt;
    this.v = (this.v - w * k) * e;
    this.x = target + (d + k) * e;
    return this.x;
  }
}

/** Before the match: seconds of stadium view, then a walk along both teams, and round again. */
const WIDE = 5, WALK = 27;
/** The swoop to the centre circle at kick-off (seconds of scene time, as in the director). */
const SWOOP = 3.2;

export type Frame = {
  /** A small screen: players are shown bigger. */
  small: boolean;
  /** Part of the picture's width covered by a panel on the right (the teams are shown beside it). */
  aside: number;
  /** The viewer prefers less motion: no travelling or swooping cameras. */
  calm: boolean;
};

/** Somebody else moves the camera (a walk round the home ground): from where, at what, and how many degrees high the picture is. */
export type Guide = (dt: number, pos: THREE.Vector3, look: THREE.Vector3) => number;

export class CameraCrew {
  guide: Guide | null = null;
  /** How far out of focus the background is (0–1). */
  soft = 0;
  /** Metres around the point of interest that need crisp shadows. */
  reach = 28;
  /** What the picture is about (on the ground). */
  readonly at = new THREE.Vector3();
  /** Line-up: the player being shown (index in stage.agents, −1 = nobody). */
  face = -1;
  private mode = "";
  private cuts = 0;
  private t = 0;
  private replays = 0;
  private readonly px = new Glide(0);
  private readonly x = new Glide(0);
  private readonly y = new Glide(1);
  private readonly z = new Glide(0);
  private readonly size = new Glide(16);
  private readonly lead = new Glide(0);
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(private readonly stage: Stage, private readonly camera: THREE.PerspectiveCamera) {}

  /** Moves the cameras on by `dt` seconds. */
  update(dt: number, f: Frame) {
    const d = this.stage;
    if (this.guide) {
      const angle = this.guide(dt, this.pos, this.look);
      this.size.jump(2 * this.pos.distanceTo(this.look) * Math.tan(THREE.MathUtils.degToRad(angle / 2)));
      this.soft = 0;
      this.reach = 30;
      this.face = -1;
      return this.film(0);
    }
    const mode = d.camera === "shot" ? "broadcast" : d.camera; // the main camera stays on for the shot
    // A cut (another camera, or play that restarts somewhere else): the new picture starts settled.
    const cut = mode !== this.mode || (d.cuts !== this.cuts && mode !== "line-up");
    if (mode !== this.mode) {
      this.t = 0;
      if (mode === "replay") this.replays++;
    }
    this.mode = mode;
    this.cuts = d.cuts;
    this.t += dt;
    this.face = -1;
    let shift = 0;
    if (mode === "line-up") shift = this.lineUp(f);
    else if (mode === "kickoff") this.kickoff(f);
    else if (mode === "celebrate") this.celebrate(dt, cut);
    else if (mode === "replay") this.replay(dt, cut);
    else if (mode === "penalty") this.penalty(dt, cut);
    else if (mode === "card") this.card(f);
    else if (d.pointer !== undefined) this.play(dt, cut, f);
    else this.main(dt, cut, f);
    this.film(shift);
  }

  /** Points the camera: `size` metres of height are visible at the point of interest. */
  private film(shift: number) {
    const { camera: c, pos, look } = this;
    if (![pos.x, pos.y, pos.z, look.x, look.y, look.z, this.size.x].every(Number.isFinite)) return; // never fly off into the void
    c.position.copy(pos);
    c.lookAt(look);
    c.fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(this.size.x / 2 / Math.max(0.5, pos.distanceTo(look)))), 4, 70);
    if (Math.abs(shift) > 0.002) c.setViewOffset(1000 * c.aspect, 1000, shift * 1000 * c.aspect, 0, 1000 * c.aspect, 1000);
    else if (c.view?.enabled) c.clearViewOffset();
    c.updateProjectionMatrix();
    this.at.set(look.x, 0, look.z);
  }

  /** Metres of height to show, so that at least `wide` metres fit across too (phones held upright). */
  private tall(height: number, wide: number) {
    return Math.max(height, wide / this.camera.aspect);
  }

  /** Metres of height the picture shows at a point (for name tags and the like). */
  heightAt(p: THREE.Vector3) {
    return 2 * p.distanceTo(this.camera.position) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
  }

  /* --------------------------------------------------------- open play */

  private main(dt: number, cut: boolean, f: Frame) {
    const d = this.stage, { halfLength: L, halfWidth: W } = d.pitch, b = d.ball, dir = d.possession === "home" ? 1 : -1;
    // Follow the player and the ball together, so that touches on the ball do not shake the picture.
    const man = d.carrier();
    const bx = man ? (b.pos.x + man.pos.x) / 2 : b.pos.x, bz = man ? (b.pos.z + man.pos.z) / 2 : b.pos.z;
    const third = smooth((Math.abs(bx) - 16) / 26);
    const shot = d.camera === "shot";
    const lead = shot || d.inFocus ? 3.4 : 2.6 + third * 1.2;
    if (cut) this.lead.jump(dir * lead);
    else this.lead.to(dir * lead, 1.5, dt);
    const toGoal = dir * L - bx;
    const size = this.tall(
      (shot ? clamp(8.4 + Math.abs(toGoal) * 0.17, 10, 14) : d.inFocus ? 10.2 : 12.8 - third * 1.6) * (f.small ? 0.8 : 1),
      shot ? clamp(Math.abs(toGoal) * 0.95, 12, 17) : 13.5,
    );
    // Look ahead, at a shot as far as the goal: but the player stays well inside the picture.
    const most = Math.min(9, size * this.camera.aspect * 0.28), ahead = clamp(shot ? toGoal * 0.42 : this.lead.x, -most, most);
    const tx = clamp(bx + ahead, -L + 5.5, L - 5.5), tz = clamp(bz * (shot ? 0.75 : 0.94), -W + 4, W - 3);
    const ty = 0.9 + Math.max(0, b.y - 1) * 0.3;
    const px = clamp(tx * 0.66, -L * 0.6, L * 0.6);
    if (cut) {
      this.x.jump(tx);
      this.y.jump(ty);
      this.z.jump(tz);
      this.size.jump(size);
      this.px.jump(px);
    } else {
      this.x.to(tx, b.shot ? 0.35 : 0.62, dt);
      this.y.to(ty, 0.5, dt);
      this.z.to(tz, 0.9, dt);
      this.size.to(size, 1.3, dt);
      this.px.to(px, 1.4, dt);
    }
    this.pos.set(this.px.x, 17, W + 18);
    this.look.set(this.x.x, this.y.x, this.z.x);
    this.tremble();
    this.soft = 0;
    this.reach = 28;
  }

  /** The stand (and the camera in it) trembles when a goal goes in. */
  private tremble() {
    const t = this.stage.sinceGoal;
    if (t >= 0.8) return;
    const k = (1 - t / 0.8) * 0.09;
    this.look.x += Math.sin(this.t * 43) * k;
    this.look.y += Math.sin(this.t * 57) * k;
  }

  /**
   * A match played by hand: from higher up, with more of the pitch in the picture (where are my
   * team-mates?), and calm, so that a direction on the stick always means the same on the pitch.
   */
  private play(dt: number, cut: boolean, f: Frame) {
    const d = this.stage, { halfLength: L, halfWidth: W, cage } = d.pitch, b = d.ball, man = d.carrier(), me = d.pointer ? d.agents[d.pointer.player] : null;
    // A ball on its way is followed to where it is going, not from behind.
    const bx = man ? (b.pos.x + man.pos.x) / 2 : clamp(b.pos.x + clamp(b.vel.x * 0.4, -7, 7), -L, L);
    const bz = man ? (b.pos.z + man.pos.z) / 2 : clamp(b.pos.z + clamp(b.vel.z * 0.5, -7, 7), -W, W);
    const dir = d.possession === "home" ? 1 : -1;
    if (cut) this.lead.jump(dir * 3.5);
    else this.lead.to(dir * 3.5, 2.2, dt);
    // The player under control belongs in the picture too, as far as that is possible.
    // (Who plays one man for the whole match has to see him wherever the ball is.)
    const stays = Boolean(me && d.pointer?.stays), { aspect } = this.camera, most = stays ? 60 : 14;
    const mx = me ? clamp(me.pos.x - bx, -most, most) : 0, mz = me ? clamp(me.pos.z - bz, -most, most) : 0;
    // A corner is about what happens in front of goal, not about the man who takes it.
    const corner = !cage && Math.abs(b.pos.x) > L - 3 && Math.abs(b.pos.z) > W - 6;
    const wide = cage ? 18.5 : 21;
    const size = this.tall((f.small ? 14.5 : 17.5) * (cage ? 0.84 : 1) + (corner ? 3.5 : stays ? Math.min(6, Math.max(0, Math.abs(mz) - 8) * 0.3) : Math.max(0, Math.abs(mx) - 9) * 0.5 + Math.max(0, Math.abs(mz) - 8) * 0.3), corner ? 26 : stays ? clamp(Math.abs(mx) + 11, wide, aspect > 1.2 ? 50 : 27) : wide);
    let tx = corner ? Math.sign(bx) * (L - 11) : clamp(bx + this.lead.x + mx * (stays ? 0.45 : 0.3), -L + (cage ? 7.5 : 9), L - (cage ? 7.5 : 9));
    let tz = corner ? bz * 0.4 : cage ? clamp((bz + mz * 0.3) * 0.7 - 0.5, -W * 0.45, W * 0.4) : clamp((bz + mz * 0.3) * 0.9 - 1.5, -W + 9, W - 9);
    if (stays && me && !corner) {
      const x = Math.max(4, (size * aspect) / 2 - 3.5), z = size * 0.62;
      tx = clamp(tx, me.pos.x - x, me.pos.x + x);
      tz = clamp(tz, me.pos.z - z, me.pos.z + z * 0.8);
    }
    const px = clamp(tx * 0.78, -L * 0.72, L * 0.72), ty = 0.4 + Math.max(0, b.y - 3) * 0.25;
    if (cut) {
      this.x.jump(tx);
      this.y.jump(ty);
      this.z.jump(tz);
      this.size.jump(size);
      this.px.jump(px);
    } else {
      this.x.to(tx, b.shot ? 0.5 : 0.75, dt);
      this.y.to(ty, 0.6, dt);
      this.z.to(tz, 0.7, dt);
      this.size.to(size, 1.6, dt);
      this.px.to(px, 1.3, dt);
    }
    if (cage) this.pos.set(this.px.x, 18.5, W + 13);
    else this.pos.set(this.px.x, 23.5, W + 18);
    this.look.set(this.x.x, this.y.x, this.z.x);
    this.tremble();
    this.soft = 0;
    this.reach = 34;
  }

  /** A penalty: over the taker's shoulder, the whole goal in the picture. Right on the stick is right in the goal. */
  private penalty(dt: number, cut: boolean) {
    const { ball: b, pitch: { halfLength: L, penaltySpot, goalHalf, cage } } = this.stage, d = b.pos.x > 0 ? 1 : -1;
    const y = clamp(0.55 + b.y * 0.3, 0.6, 1.5);
    if (cut) this.y.jump(y);
    else this.y.to(y, 0.5, dt);
    this.pos.set(d * (penaltySpot - (cage ? 9 : 12)), 2.7, -d * 1.9);
    this.look.set(d * L, this.y.x, 0);
    this.size.jump(cage ? this.tall(5.6, goalHalf * 2 + 2.2) : this.tall(7.4, 9.6));
    this.x.jump(d * L);
    this.z.jump(0);
    this.soft = 0.15;
    this.reach = 18;
  }

  /** Over the shoulder of the man who is booked: the referee with the card, waist up. */
  private card(f: Frame) {
    const r = this.stage.referee.pos, k = f.calm ? 1 : smooth(this.t / 2.4);
    this.pos.set(r.x + 3.9, 1.62, r.z + mix(3.6, 3.1, k));
    this.look.set(r.x + 0.5, 1.5, r.z);
    this.size.jump(this.tall(mix(2.55, 2.2, k), 1.9));
    this.soft = 0.9;
    this.reach = 8;
  }

  /* -------------------------------------------------- before the match */

  private lineUp(f: Frame) {
    const { halfLength: L, halfWidth: W, lineUp, men, cage } = this.stage.pitch;
    const t = f.calm ? WIDE * 0.99 : this.t % (WIDE + WALK), round = Math.floor(this.t / (WIDE + WALK));
    if (t < WIDE) {
      // The whole stadium, coming down slowly towards the teams.
      const k = t / WIDE, side = round % 2 ? -1 : 1;
      if (cage) this.pos.set(side * mix(0.8, 0.5, k) * L, mix(12, 6, k), mix(W + 11, W + 4, k));
      else this.pos.set(side * mix(30, 21, k), mix(17, 9.5, k), mix(48, 38, k));
      this.look.set(side * mix(-5, -1, k), 1, mix(-4, lineUp - 3, k));
      this.size.jump(cage ? this.tall(mix(21, 10, k), mix(24, 15, k) / (1 - f.aside)) : this.tall(mix(30, 15, k), mix(28, 24, k) / (1 - f.aside)));
      this.soft = 0;
      this.reach = 26;
      return f.aside * 0.5;
    }
    // Along the faces, from the home goalkeeper's end of the line to the away side's.
    const k = (t - WIDE) / WALK, end = 1.5 + (men - 1) * 0.92 + 0.9, x = mix(-end, end, k);
    this.pos.set(x - 0.9, 1.62, lineUp + 4.4);
    this.look.set(x, 1.45, lineUp);
    this.size.jump(this.tall(f.small ? 1.5 : 1.95, 1.5 / (1 - f.aside)));
    this.soft = 0.8;
    this.reach = 8;
    let near = 0.55;
    this.stage.agents.forEach((a, i) => {
      const q = Math.abs(a.pos.x - x);
      if (q < near) [near, this.face] = [q, i];
    });
    return f.aside * 0.5;
  }

  private kickoff(f: Frame) {
    // Down from the roof to the feet of the player who starts the match.
    const { cage, halfWidth: W } = this.stage.pitch, k = f.calm ? 1 : smooth(this.t / SWOOP), arc = Math.sin(k * Math.PI);
    if (cage) this.pos.set(mix(-12, -4.6, k) - arc * 2, mix(15, 1.45, k), mix(W + 8, 6.6, k));
    else this.pos.set(mix(-20, -4.6, k) - arc * 5, mix(21, 1.45, k), mix(33, 7.4, k) + arc * 2);
    this.look.set(mix(6, 0.2, k), mix(0.5, 0.95, k), mix(-7, 0, k));
    this.size.jump(this.tall(mix(cage ? 24 : 34, 3.7, k), mix(cage ? 24 : 34, 4.4, k)));
    this.soft = k * 0.45;
    this.reach = mix(28, 12, k);
  }

  /* ----------------------------------------------- goals and replays */

  /** From beside the corner flag, with a long lens: the scorer comes running towards us. */
  private celebrate(dt: number, cut: boolean) {
    const d = this.stage, { halfLength: L, halfWidth: W, cage } = d.pitch, hero = d.hero, flag = d.party ?? { x: L - 4, z: W - 5 };
    const sx = Math.sign(flag.x), sz = Math.sign(flag.z);
    const p = hero?.pos ?? d.ball.pos;
    const near = Math.hypot(p.x - flag.x, p.z - flag.z);
    const tx = p.x, tz = p.z, ty = near < 4 ? 1.0 : 1.12, size = this.tall(near < 6 ? 3.3 : 3.0, 2.8);
    if (cut) {
      this.x.jump(tx);
      this.y.jump(ty);
      this.z.jump(tz);
      this.size.jump(size + 1.2);
    } else {
      this.x.to(tx, 0.22, dt);
      this.y.to(ty, 0.5, dt);
      this.z.to(tz, 0.22, dt);
      this.size.to(size, 0.9, dt);
    }
    const s = this.t;
    this.pos.set(flag.x + sx * 5.6 + Math.sin(s * 1.3) * 0.03, 1.4 + Math.sin(s * 1.9) * 0.02, flag.z + sz * 4.2);
    if (cage) this.pos.set(clamp(this.pos.x, -L + 0.5, L - 0.5), this.pos.y, clamp(this.pos.z, -W + 0.5, W - 0.5));
    this.look.set(this.x.x, this.y.x, this.z.x);
    this.soft = 1;
    this.reach = 11;
  }

  /** Slow motion: by turns from the touchline at grass height and from behind the goal. */
  private replay(dt: number, cut: boolean) {
    const d = this.stage, { halfLength: L, halfWidth: W, cage } = d.pitch, b = d.ball, dir = d.possession === "home" ? 1 : -1;
    const hero = d.hero;
    const low = this.replays % 2 === 1;
    const flying = b.shot || b.netted || !hero;
    const tx = flying ? b.pos.x : (b.pos.x + hero.pos.x) / 2, tz = flying ? b.pos.z : (b.pos.z + hero.pos.z) / 2;
    const ty = low ? clamp(b.y * 0.8, 0.95, 2.2) : clamp(b.y * 0.7, 0.8, 1.8);
    const size = this.tall(low ? (flying ? 5.2 : 3.6) : flying ? 5.4 : 5.8, flying ? 7.5 : 4.8);
    if (cut) {
      this.x.jump(tx);
      this.y.jump(ty);
      this.z.jump(tz);
      this.size.jump(size);
    } else {
      this.x.to(tx, 0.3, dt);
      this.y.to(ty, 0.4, dt);
      this.z.to(tz, 0.3, dt);
      this.size.to(size, 0.8, dt);
    }
    if (low) this.pos.set(dir * (L - (cage ? 7 : 9)), 1.15, cage ? W - 0.7 : W + 2.6);
    else if (cage) this.pos.set(dir * (L + 1.6), 5.2, 4.2); // over the fence
    else this.pos.set(dir * (L + 8.4), 4.9, 5.5);
    this.look.set(this.x.x, this.y.x, this.z.x);
    this.soft = low ? 0.9 : 0.3;
    this.reach = 14;
  }
}
