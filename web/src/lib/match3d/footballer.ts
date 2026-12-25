/**
 * One footballer's body language: turns what the match "director" says a player is doing (running
 * here, kicking, diving…) into a natural full-body pose, frame by frame.
 *
 *  - running, side-stepping and back-pedalling are blended by speed and direction, in step with the
 *    ground covered, so feet do not slide;
 *  - one-off movements (kicks, headers, tackles, saves) are timed so that the foot, head or hands
 *    meet the ball exactly when the match says so;
 *  - on top: leaning into turns, eyes on the ball, planted feet that stay put, a kicking foot that
 *    really reaches the ball.
 *
 * Pure TypeScript (no rendering), so it is unit-tested.
 */
import {
  axisAngle, B, blendPose, BONE_COUNT, copyPose, feetIn, Mixer, mul, newPose, normalise, Skeleton,
  type Clip, type Pose,
} from "./motion";
import type { Agent, Ball, KickKind } from "./director";

/** What the body needs to know about the match around it. */
export type Surroundings = {
  ball: Ball;
  /** This player has the ball. */
  onBall: boolean;
  /** A pass is on its way to this player; seconds until he meets it. */
  arrivalIn: number;
  /** Grows by one whenever the broadcast cuts (positions jump: no smoothing across it). */
  cuts: number;
  /** Before kick-off the teams stand in line; during play they are on their toes. */
  scene: "line-up" | "play";
  /** This player's team has just conceded. */
  dejected: boolean;
};

/** Which clips play a kind of kick, how fast, and how long the follow-through lasts (seconds). */
const KICKS: Record<KickKind, { clips: string[]; rate: number; after: number }> = {
  pass: { clips: ["pass1", "pass2", "pass3"], rate: 1.15, after: 0.3 },
  chip: { clips: ["chip"], rate: 1.1, after: 0.45 },
  shot: { clips: ["shot"], rate: 1.1, after: 0.6 },
  penalty: { clips: ["penalty"], rate: 1.05, after: 0.7 },
  header: { clips: ["head2", "head1", "head3"], rate: 1.05, after: 0.42 },
  volley: { clips: ["shot"], rate: 1.2, after: 0.6 },
  keeper: { clips: ["place"], rate: 1.1, after: 0.7 },
};

/** Forward gaits by speed, slowest first. */
const FORWARD = ["walk", "jog", "run", "sprint"] as const;
/** Sideways and backwards gaits, by direction (radians, + = left; the mirrored clip covers the other side). */
const SIDES = [
  { clip: "diag", at: Math.PI / 4 },
  { clip: "strafe", at: Math.PI / 2 },
  { clip: "back", at: (Math.PI * 3) / 4 },
] as const;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;
/** Height of the heel's edge when standing. */
const HEEL_Y = 0.012;
/** A small step on the spot (turning, shuffling): seconds. */
const STEP = 0.24;
const newFoot = () => ({ on: false, toe: false, x: 0, z: 0, dx: 0, dz: 0, step: 0, sx: 0, sz: 0 });

type Action = { kind: string; clip: Clip; t: number; rate: number; mirror: boolean; end: number; foot: "L" | "R" | null };
type Layer = { clip: Clip; t: number; w: number; mirror: boolean };

export class Footballer {
  /** The finished pose (bone rotations and pelvis position in the player's own space). */
  readonly pose: Pose = newPose();
  readonly skeleton: Skeleton;
  /** Where the body is and which way it faces (world; yaw = rotation about the vertical axis). */
  readonly root = { x: 0, z: 0, yaw: 0 };
  /** The movement being played (for tests and tuning). */
  get doing() {
    return this.action?.kind ?? (this.standing > 0.5 ? this.rest.name : "move");
  }

  private readonly mixer = new Mixer();
  private readonly target = newPose();
  private readonly layers: Layer[] = [];
  private action: Action | null = null;
  /** Full strides taken: drives every running clip in step. */
  private stride: number;
  private vf = 0;
  private vl = 0;
  private ax = 0;
  private az = 0;
  private lastV = { x: 0, z: 0 };
  /** 1 = standing still, 0 = on the move. */
  private standing = 1;
  private warp = 0;
  private side = 1;
  // Resting: which calm movement, and for how long.
  private rest!: Clip;
  private restT = 0;
  // Smooth hand-over between movements: the difference to the previous pose fades out.
  private readonly diff = new Float32Array(BONE_COUNT * 4);
  private readonly diffP = new Float32Array(3);
  private fade = 0;
  private fadeFor = 0.25;
  private started = false;
  /** Match time that has passed since the pose was last worked out. */
  private due = 0;
  private look = { yaw: 0, pitch: 0, w: 0 };
  /** Each foot's hold on the grass: which part carries it (heel, then ball), where, and the correction. */
  private feet = { L: newFoot(), R: newFoot() };
  /** While he pivots over a planted foot (a kick), the body stays with the foot, not with the run. */
  private shift = { x: 0, z: 0 };
  private seen = { kick: 0, tackle: 0, fall: 0, skill: 0, catching: 0, dive: 0, cuts: 0, star: false, celebrate: false, receiving: false, scene: "" };
  private uses: number;
  private armsOut = 0;
  /** A throw-in: how far the arms with the ball are above his head (0–1). */
  private overhead = 0;
  private kneel = 0;
  private hands: { x: number; y: number; z: number } | null = null;
  private leap = { x: 0, y: 0, z: 0 };
  /** Seconds left of a chest control, and how far into the movement he is (0–1). */
  private chest = 0;
  private chestW = 0;

  constructor(
    private readonly agent: Agent,
    private readonly clips: Map<string, Clip>,
    joints: number[][],
    /** Height relative to the model (1 = as built, about 1.8 m). */
    readonly size = 1,
  ) {
    this.skeleton = new Skeleton(joints);
    this.stride = agent.seed / TAU;
    // Everybody starts somewhere else in each list of movements (11 fits none of the lists' lengths).
    this.uses = agent.index * 11 + (agent.side === "home" ? 0 : 3);
    this.pickRest("play", true);
  }

  private clip(name: string): Clip {
    const c = this.clips.get(name);
    if (!c) throw new Error(`Missing movement "${name}"`);
    return c;
  }

  /** Where the ball sits when the goalkeeper holds it: between his hands (world), else null. */
  get handsAt() {
    return this.hands;
  }

  /* ---------------------------------------------------------------- frame */

  /**
   * `dt` seconds of match time pass. A slow device takes several small steps per picture; the pose
   * (the expensive part) is only worked out for the one that is `shown`, or at once when the player
   * is called into action, so that the foot still meets the ball to the split second.
   */
  step(dt: number, s: Surroundings, shown: boolean) {
    this.due += dt;
    if (!shown && !this.called) return;
    this.update(this.due, s);
    this.due = 0;
  }

  /** The director has just asked something new of him. */
  private get called() {
    const a = this.agent, L = this.seen;
    return a.kick > L.kick + 1e-4 || a.skill > L.skill + 1e-4 || a.tackle > L.tackle + 1e-4 || a.fall > L.fall + 1e-4 || a.catching > L.catching + 1e-4 || a.dive !== L.dive;
  }

  /** Advances the body by `dt` seconds of match time (0 while paused). */
  update(dt: number, s: Surroundings) {
    const a = this.agent;
    const cut = s.cuts !== this.seen.cuts || !this.started;
    if (cut) this.reset(s);
    this.velocity(dt, cut);
    const before = this.action;
    this.decide(s);

    // The base: standing or moving about; or the one-off movement in progress.
    this.layers.length = 0;
    if (this.action && this.action === before) { // (one that has only just begun starts its clock now)
      const act = this.action;
      act.t += dt * act.rate;
      if (act.t >= act.end) {
        this.action = null;
        this.handOver(act.kind === "kick" ? 0.32 : 0.35);
      }
    }
    if (this.action) this.layers.push({ clip: this.action.clip, t: this.action.t, w: 1, mirror: this.action.mirror });
    else this.moving(dt, s);
    this.mixer.begin();
    for (const l of this.layers) this.mixer.add(l.clip, l.t, l.w, l.mirror);
    copyPose(this.mixer.end(), this.target);
    if (!this.action) {
      this.warpHips();
      this.relaxArms();
    }
    this.celebration(dt, s);

    // Fade out the difference to the movement before.
    if (this.pendingHandOver) this.startFade();
    this.fade = Math.max(0, this.fade - dt / this.fadeFor);
    this.applyFade();

    this.lean();
    this.skeleton.solve(this.pose);
    const back = Math.exp(-dt * 7);
    this.shift.x *= back;
    this.shift.z *= back;
    this.root.x = a.pos.x + this.shift.x;
    this.root.z = a.pos.z + this.shift.z;
    this.root.yaw = a.facing + Math.PI / 2;
    this.gaze(dt, s);
    this.plantFeet(dt, cut);
    this.meetBall(s);
    this.hold(s);
    this.started = true;
  }

  /** After a cut: no smoothing from wherever the player was before. */
  private reset(s: Surroundings) {
    this.action = null;
    this.fade = 0;
    this.pendingHandOver = false;
    this.seen = { ...this.seen, kick: 0, tackle: 0, fall: 0, skill: 0, catching: 0, dive: 0, cuts: s.cuts, star: false, celebrate: false, receiving: false };
    this.lastV = { x: this.agent.vel.x, z: this.agent.vel.z };
    this.ax = this.az = 0;
    this.kneel = 0;
    this.overhead = s.ball.held && s.onBall && !this.agent.isKeeper ? 1 : 0;
    this.chest = this.chestW = 0;
    this.shift.x = this.shift.z = 0;
    for (const f of [this.feet.L, this.feet.R]) Object.assign(f, { on: false, dx: 0, dz: 0, step: 0 });
  }

  private velocity(dt: number, cut: boolean) {
    const { vel, facing } = this.agent;
    const c = Math.cos(facing), n = Math.sin(facing);
    const vf = vel.x * c - vel.z * n, vl = -vel.x * n - vel.z * c;
    if (cut) {
      this.vf = vf;
      this.vl = vl;
      return;
    }
    if (dt <= 0) return;
    const k = 1 - Math.exp(-dt * 10);
    this.vf += (vf - this.vf) * k;
    this.vl += (vl - this.vl) * k;
    const ka = 1 - Math.exp(-dt * 6);
    this.ax += (clamp((vel.x - this.lastV.x) / dt, -12, 12) - this.ax) * ka;
    this.az += (clamp((vel.z - this.lastV.z) / dt, -12, 12) - this.az) * ka;
    this.lastV = { x: vel.x, z: vel.z };
  }

  /* ------------------------------------------------------- one-off actions */

  private pendingHandOver = false;
  /** The next pose starts from the current one and settles over `seconds`. */
  private handOver(seconds: number) {
    this.pendingHandOver = this.started;
    this.fadeFor = seconds;
  }

  private startFade() {
    this.pendingHandOver = false;
    // diff = previous pose · new pose⁻¹, bone by bone.
    const { q } = this.target;
    for (let o = 0; o < q.length; o += 4) {
      const inv = [-q[o], -q[o + 1], -q[o + 2], q[o + 3]];
      mul(this.shown.q, o, inv, 0, this.diff, o);
      if (this.diff[o + 3] < 0) for (let k = 0; k < 4; k++) this.diff[o + k] *= -1;
    }
    for (let k = 0; k < 3; k++) this.diffP[k] = this.shown.p[k] - this.target.p[k];
    this.fade = 1;
  }

  private readonly shown: Pose = newPose();
  private applyFade() {
    const w = this.fade * this.fade * (3 - 2 * this.fade);
    if (w <= 0) copyPose(this.target, this.pose);
    else {
      const d = [0, 0, 0, 1];
      for (let o = 0; o < this.pose.q.length; o += 4) {
        const x = this.diff[o] * w, y = this.diff[o + 1] * w, z = this.diff[o + 2] * w, v = 1 - w + this.diff[o + 3] * w;
        const l = Math.hypot(x, y, z, v) || 1;
        d[0] = x / l; d[1] = y / l; d[2] = z / l; d[3] = v / l;
        mul(d, 0, this.target.q, o, this.pose.q, o);
      }
      for (let k = 0; k < 3; k++) this.pose.p[k] = this.target.p[k] + this.diffP[k] * w;
    }
    copyPose(this.pose, this.shown); // what the next hand-over starts from
  }

  /** Starts a one-off movement so that its contact moment comes `contactIn` seconds from now. */
  private begin(kind: string, name: string, o: { contactIn?: number; rate?: number; after?: number; mirror?: boolean; fade?: number; from?: number } = {}) {
    const clip = this.clip(name);
    let rate = o.rate ?? 1, t = o.from ?? 0;
    if (clip.contact !== undefined && o.contactIn !== undefined) {
      if (clip.contact < o.contactIn * rate) rate = Math.max(0.6, clip.contact / o.contactIn);
      t = Math.max(0, clip.contact - o.contactIn * rate);
    }
    const end = o.after !== undefined && clip.contact !== undefined ? Math.min(clip.duration, clip.contact + o.after * rate) : clip.duration;
    let foot: Action["foot"] = null;
    if (kind === "kick" && clip.contact !== undefined) {
      const planted = feetIn(clip, clip.contact, o.mirror);
      foot = planted === 2 ? "L" : "R";
    }
    this.action = { kind, clip, t, rate, mirror: Boolean(o.mirror), end, foot };
    this.handOver(o.fade ?? 0.14);
  }

  /** The ball in the player's own space (x = left, z = ahead). */
  private local(p: { x: number; z: number }) {
    const a = this.agent;
    const dx = p.x - a.pos.x, dz = p.z - a.pos.z, c = Math.cos(a.facing), n = Math.sin(a.facing);
    return { x: -dx * n - dz * c, z: dx * c - dz * n };
  }

  /** New orders from the director: start the matching movement. */
  private decide(s: Surroundings) {
    const a = this.agent, L = this.seen;
    if (a.kick > L.kick + 1e-4) {
      const k = KICKS[a.kickKind];
      const name = k.clips[this.uses++ % k.clips.length];
      const clip = this.clip(name);
      // The foot on the ball's side strikes it (mirroring the clip when it uses the other one).
      const right = feetIn(clip, clip.contact ?? 0) !== 2;
      const b = this.local(s.ball.pos);
      const useLeft = a.kickKind === "header" ? false : b.x > 0.08 || (Math.abs(b.x) <= 0.08 && this.leftFooted);
      this.begin("kick", name, { contactIn: a.contactIn, rate: k.rate, after: k.after, mirror: a.kickKind === "header" ? this.uses % 2 === 0 : right === useLeft, fade: Math.min(0.16, Math.max(0.06, a.contactIn * 0.6)) });
    } else if (a.skill > L.skill + 1e-4) {
      const c = this.clip("spin");
      this.begin("skill", "spin", { rate: c.duration / Math.max(0.5, a.skill), mirror: this.uses++ % 2 === 0 });
    } else if (a.tackle > L.tackle + 1e-4) {
      const b = this.local(s.ball.pos);
      this.begin("tackle", "tackle", { contactIn: 0.24, rate: 1.3, mirror: b.x > 0.15, fade: 0.12 });
    } else if (a.fall > L.fall + 1e-4) {
      const name = this.uses++ % 2 ? "fall1" : "fall2";
      this.begin("fall", name, { rate: clamp(this.clip(name).duration / a.fall, 0.9, 1.7), mirror: this.uses % 3 === 0, fade: 0.12 });
    } else if (a.isKeeper && a.dive && !L.dive) {
      this.begin("dive", "dive", { contactIn: a.contactIn, rate: 1.15, mirror: a.dive < 0, fade: 0.12 });
    } else if (a.catching > L.catching + 1e-4) {
      const y = a.reachY;
      const name = y < 0.7 ? "scoop" : y > 1.75 ? "catchHigh" : "catch";
      const b = this.local(s.ball.pos);
      this.begin("catch", name, { contactIn: a.contactIn, rate: 1.1, mirror: b.x > 0, fade: 0.14 });
    } else if (s.arrivalIn < 0.4 && !L.receiving && !this.action && Math.hypot(this.vf, this.vl) < 2.2 && !a.isKeeper) {
      const t = s.arrivalIn, y = s.ball.y + s.ball.vy * t - 4.9 * t * t;
      // On the ground: opens up and cushions it with the foot. In the air: takes it on the chest.
      if (y > 0.7) this.chest = 0.7;
      else this.begin("receive", "receive", { contactIn: Math.max(0.15, t), rate: 1.15, after: 0.3, mirror: this.local(s.ball.pos).x > 0 });
      L.receiving = true;
    }
    if (!Number.isFinite(s.arrivalIn)) L.receiving = false;
    // Things that end early: a dive or a tackle is over when the director moves on.
    if (this.action?.kind === "dive" && !a.dive) this.finish(0.4);
    if (this.action && a.star && !L.star) this.finish(0.3);
    if (a.celebrate && !L.celebrate && this.action) this.finish(0.3);
    L.kick = a.kick; L.skill = a.skill; L.tackle = a.tackle; L.fall = a.fall; L.catching = a.catching; L.dive = a.dive; L.star = a.star; L.celebrate = a.celebrate;
    if (s.scene !== L.scene) {
      this.pickRest(s.scene, true);
      L.scene = s.scene;
    }
  }

  private get leftFooted() {
    return this.agent.index % 4 === 3;
  }

  private finish(fade: number) {
    if (!this.action) return;
    this.action = null;
    this.handOver(fade);
  }

  /* ------------------------------------------------------ moving, standing */

  /** Picks the next calm movement; the `first` one of a scene is already under way (no two men in step). */
  private pickRest(scene: Surroundings["scene"], first = false) {
    const n = this.uses++;
    const names = scene === "line-up" ? ["idle1", "idle2", "idle3", "idle2", "rollHead", "idle3", "shakeLeg"] : this.agent.isKeeper ? ["idle1", "look", "idle3"] : ["ready"];
    this.rest = this.clip(names[n % names.length]);
    this.restT = scene === "line-up" && !first ? 0 : (this.agent.seed / TAU) * this.rest.duration;
  }

  private moving(dt: number, s: Surroundings) {
    const v = Math.hypot(this.vf, this.vl);
    const layers = this.layers;
    // Turning on the spot still needs small steps.
    const turning = 0;
    const go = smooth(0.12, 1.0, v + turning);
    this.standing += ((1 - go) - this.standing) * (1 - Math.exp(-dt * 12));

    // Which gaits, by direction and speed. Fast running always uses the forward gaits (the hips turn
    // towards the direction of travel); slower movement has its own side and back steps.
    const angle = v > 0.2 ? Math.atan2(this.vl, this.vf) : 0;
    const sideways = 1 - smooth(3.4, 4.6, v);
    const dir = angle * sideways;
    if (Math.abs(dir) > 0.3) this.side = Math.sign(dir);
    const abs = Math.abs(dir), mirror = (abs > 0.3 ? Math.sign(dir) : this.side) < 0;
    let strideLength = 0, weight = 0;
    let residual = angle - dir;
    const add = (name: string, w: number, flip: boolean) => {
      if (w <= 1e-3) return;
      const clip = this.clip(name);
      const f = this.stride + (flip ? 0.5 : 0); // the mirrored clip lands on the other foot
      layers.push({ clip, t: (f - Math.floor(f)) * clip.duration, w: w * go, mirror: flip });
      strideLength += (clip.stride ?? 1.8) * w;
      weight += w;
    };
    const forward = (w: number) => {
      let i = 0;
      while (i < FORWARD.length - 2 && v > (this.clip(FORWARD[i + 1]).speed ?? 0)) i++;
      const lo = this.clip(FORWARD[i]), hi = this.clip(FORWARD[i + 1]);
      const t = clamp((v - (lo.speed ?? 0)) / ((hi.speed ?? 1) - (lo.speed ?? 0)), 0, 1);
      add(FORWARD[i], w * (1 - t), false);
      add(FORWARD[i + 1], w * t, false);
    };
    if (abs < SIDES[0].at) {
      const t = abs / SIDES[0].at;
      forward(1 - t);
      add(SIDES[0].clip, t, mirror);
    } else if (abs < SIDES[2].at) {
      const i = abs < SIDES[1].at ? 0 : 1;
      const t = (abs - SIDES[i].at) / (SIDES[i + 1].at - SIDES[i].at);
      add(SIDES[i].clip, 1 - t, i === 1 ? mirror : mirror);
      // The back-pedal clip steps back to the RIGHT: it is the mirror image of the others.
      add(SIDES[i + 1].clip, t, i === 1 ? !mirror : mirror);
    } else {
      add("back", 1, !mirror);
      residual += wrap(dir - Math.sign(dir) * SIDES[2].at);
    }
    strideLength = weight ? strideLength / weight : 1.5;
    // Flat out, strides get longer more than quicker.
    const top = this.clip("sprint").speed ?? 6;
    if (v > top) strideLength *= Math.sqrt(v / top);
    // Slow steps are shorter steps.
    const short = clamp(0.5 + v / 2.4, 0.5, 1);
    this.stride += (dt * v) / (strideLength * short * this.size);
    const calm = 1 - go * short;
    if (calm > 1e-3) this.standStill(dt, s, calm);
    this.warp += (residual * go - this.warp) * (1 - Math.exp(-dt * 9));
  }

  /** Standing: on the toes during play, relaxed before kick-off, a goalkeeper set for a shot. */
  private standStill(dt: number, s: Surroundings, w: number) {
    this.restT += dt;
    if (s.scene === "line-up" && this.restT >= this.rest.duration && this.standing > 0.9) {
      this.pickRest(s.scene);
      this.handOver(0.45);
    }
    const a = this.agent;
    const far = Math.hypot(s.ball.pos.x - a.pos.x, s.ball.pos.z - a.pos.z);
    if (a.isKeeper && s.ball.held && s.onBall) this.layers.push({ clip: this.clip("keeperHold"), t: this.restT, w, mirror: false });
    else if (a.isKeeper && s.scene === "play" && far < 32) {
      const set = 1 - smooth(22, 32, far); // knees bent, hands ready
      this.layers.push({ clip: this.clip("catch"), t: 0, w: w * set, mirror: false });
      if (set < 1) this.layers.push({ clip: this.rest, t: this.restT, w: w * (1 - set), mirror: false });
    } else this.layers.push({ clip: this.rest, t: this.restT, w, mirror: false });
  }

  /** Runs one way while the chest faces another: the hips turn, the spine turns back. */
  private warpHips() {
    const w = clamp(this.warp, -1.2, 1.2);
    if (Math.abs(w) < 1e-3) return;
    const t = this.target.q;
    const turn = (bone: number, angle: number) => {
      const r = [0, 0, 0, 1];
      mul(axisAngle(0, 1, 0, angle), 0, t, bone * 4, r, 0);
      t.set(r, bone * 4);
    };
    turn(B.pelvis, w);
    for (const b of [B.spine, B.spine1, B.chest]) turn(b, -w * 0.27);
    const c = Math.cos(w), n = Math.sin(w), p = this.target.p;
    const x = p[0], z = p[2];
    p[0] = x * c + z * n;
    p[2] = z * c - x * n;
  }

  /** Standing at ease: the arms hang closer to the body than in the recordings. */
  private relaxArms() {
    const w = this.standing * (this.rest.name === "ready" ? 0.4 : 1) * (this.agent.isKeeper && this.seen.scene === "play" ? 0 : 1);
    if (w < 0.02) return;
    const t = this.target.q, r = [0, 0, 0, 1];
    for (const [bone, a] of [[B.armL, -0.17], [B.armR, 0.17]] as const) {
      mul(axisAngle(0, 0, 1, a * w), 0, t, bone * 4, r, 0);
      t.set(r, bone * 4);
    }
  }

  /* -------------------------------------------------------- celebrations */

  private celebration(dt: number, s: Surroundings) {
    const a = this.agent;
    const v = Math.hypot(this.vf, this.vl);
    const k = 1 - Math.exp(-dt * 6);
    const out = a.celebrate && !a.star && v > 2.2 && a.index % 3 !== 1 ? 1 : 0;
    this.armsOut += (out - this.armsOut) * k;
    this.kneel += ((a.star ? 1 : 0) - this.kneel) * (1 - Math.exp(-dt * 9));
    if (!this.action && a.celebrate && !a.star && v < 0.9 && this.standing > 0.6) this.begin("celebrate", ["armsUp", "fistPump", "party", "salute", "clap"][this.uses++ % 5], { fade: 0.3 });
    if (!this.action && s.dejected && v < 0.8 && this.standing > 0.8 && !a.celebrate) this.begin("dejected", this.uses++ % 2 ? "deny" : "shrug", { fade: 0.4 });
    // Off he runs again: nobody glides across the grass while standing.
    if ((this.action?.kind === "celebrate" && (!a.celebrate || v > 1.3)) || (this.action?.kind === "dejected" && v > 1.0)) this.finish(0.3);
    if (this.armsOut > 0.01) blendPose(this.target, wings(this.agent.seed + this.stride), this.armsOut, this.target, ARMS);
    if (this.kneel > 0.01) blendPose(this.target, KNEEL, this.kneel, this.target);
    // A throw-in: both hands on the ball, above and behind the head; he lets go and the arms swing down.
    const up = s.ball.held && s.onBall && !a.isKeeper ? 1 : 0;
    this.overhead += (up - this.overhead) * (1 - Math.exp(-dt * 8));
    if (this.overhead > 0.01) blendPose(this.target, OVERHEAD, this.overhead, this.target, ARMS);
    // Chest control: arms out, chest up, leaning back to cushion the ball.
    this.chest = Math.max(0, this.chest - dt);
    this.chestW += ((this.chest > 0 ? 1 : 0) - this.chestW) * (1 - Math.exp(-dt * 11));
    if (this.chestW > 0.01) {
      blendPose(this.target, WINGS_LOW, this.chestW * 0.7, this.target, ARMS);
      for (const [bone, x] of [[B.spine, -0.12], [B.spine1, -0.12], [B.chest, -0.1]] as const) {
        const r = [0, 0, 0, 1];
        mul(axisAngle(1, 0, 0, x * this.chestW), 0, this.target.q, bone * 4, r, 0);
        this.target.q.set(r, bone * 4);
      }
    }
  }

  /* --------------------------------------------------- finishing touches */

  /** Leans forward when speeding up, back when braking, and into the curve when turning. */
  private lean() {
    if (this.action && this.action.kind !== "kick") return;
    const { facing } = this.agent;
    const c = Math.cos(facing), n = Math.sin(facing);
    const af = this.ax * c - this.az * n, al = -this.ax * n - this.az * c;
    const k = (1 - this.kneel) * (this.action ? 0.4 : 1);
    const pitch = clamp(af * 0.024, -0.16, 0.2) * k, roll = clamp(al * 0.034, -0.26, 0.26) * k;
    const q = [0, 0, 0, 1];
    mul(axisAngle(1, 0, 0, pitch), 0, axisAngle(0, 0, 1, -roll), 0, q, 0);
    const { p } = this.pose;
    const r = [0, 0, 0, 1];
    mul(q, 0, this.pose.q, 0, r, 0);
    this.pose.q.set(r, 0);
    // About the feet, not the hips.
    const x = p[0], y = p[1], z = p[2];
    p[0] = x + Math.sin(roll) * y;
    p[2] = z + Math.sin(pitch) * y;
    p[1] = y * Math.cos(roll) * Math.cos(pitch);
  }

  /** Eyes on the ball: chest a little, then neck and head, as far as is comfortable. */
  private gaze(dt: number, s: Surroundings) {
    const a = this.agent;
    const b = this.local(s.ball.pos);
    const d = Math.hypot(b.x, b.z);
    let yaw = Math.atan2(b.x, b.z), w = s.scene === "line-up" ? 0 : 1;
    const eyes = 1.65;
    let pitch = -Math.atan2(s.ball.y - eyes, Math.max(0.6, d));
    if (Math.abs(yaw) > 1.9) w = 0; // behind him: looks where he is going
    if (this.action) w *= this.action.kind === "kick" || this.action.kind === "receive" ? 0.35 : this.action.kind === "tackle" || this.action.kind === "fall" || this.action.kind === "dive" ? 0 : 0.5;
    if (a.celebrate || this.kneel > 0.1 || s.dejected) w = 0;
    // The clip already looks somewhere: only the difference is added.
    const head = B.head * 4, q = this.skeleton.wq;
    const fx = 2 * (q[head] * q[head + 2] + q[head + 3] * q[head + 1]), fy = 2 * (q[head + 1] * q[head + 2] - q[head + 3] * q[head]), fz = 1 - 2 * (q[head] ** 2 + q[head + 1] ** 2);
    yaw = clamp(yaw, -1.25, 1.25) - Math.atan2(fx, fz);
    pitch = clamp(pitch, -0.5, 0.75) + Math.asin(clamp(fy, -1, 1));
    const k = 1 - Math.exp(-dt * 7);
    this.look.w += (w - this.look.w) * k;
    this.look.yaw += (clamp(yaw, -1.2, 1.2) - this.look.yaw) * k;
    this.look.pitch += (clamp(pitch, -0.6, 0.6) - this.look.pitch) * k;
    const y = this.look.yaw * this.look.w, p = this.look.pitch * this.look.w;
    if (Math.abs(y) + Math.abs(p) < 0.01) return;
    for (const [bone, part] of [[B.chest, 0.18], [B.neck, 0.32], [B.head, 0.5]] as const) {
      const r = [0, 0, 0, 1];
      mul(axisAngle(0, 1, 0, y * part), 0, axisAngle(1, 0, 0, p * part), 0, r, 0);
      this.skeleton.turn(this.pose, bone, r as [number, number, number, number]);
      this.skeleton.solve(this.pose, bone);
    }
  }

  private toWorld(x: number, z: number) {
    const c = Math.cos(this.root.yaw) * this.size, n = Math.sin(this.root.yaw) * this.size;
    return { x: this.root.x + x * c + z * n, z: this.root.z + z * c - x * n };
  }

  private toModel(x: number, z: number) {
    const c = Math.cos(this.root.yaw), n = Math.sin(this.root.yaw);
    const dx = (x - this.root.x) / this.size, dz = (z - this.root.z) / this.size;
    return { x: dx * c - dz * n, z: dz * c + dx * n };
  }

  /**
   * A foot that carries weight stays exactly where it landed until it lifts off (whatever the
   * blending does), and no foot goes into the ground.
   */
  private plantFeet(dt: number, cut: boolean) {
    if (this.kneel > 0.05 || ["tackle", "fall", "dive"].includes(this.action?.kind ?? "")) {
      for (const f of [this.feet.L, this.feet.R]) Object.assign(f, { on: false, dx: 0, dz: 0, step: 0 });
      this.liftOut();
      return;
    }
    let main = this.layers[0];
    for (const l of this.layers) if (l.w > main.w) main = l;
    const planted = feetIn(main.clip, main.t, main.mirror);
    const kicking = this.action?.kind === "kick";
    // How far a planted foot may trail before it has to let go (longer strides at speed).
    const hold = 0.24 + 0.012 * Math.hypot(this.vf, this.vl);
    const still = !kicking && (this.standing > 0.5 || (this.action !== null && this.action.kind !== "skill"));
    for (const S of ["L", "R"] as const) {
      const f = this.feet[S];
      const ankle = this.skeleton.position(S === "L" ? B.footL : B.footR);
      const heel = this.heel(S), ball = this.skeleton.ballOfFoot(S);
      const hh = heel[1] - HEEL_Y, bh = ball[1] - this.skeleton.joints[B.toeL][1];
      // The weight rolls from the heel to the ball of the foot; whichever carries it stays put.
      const toe = f.on ? (f.toe ? bh < hh + 0.012 : bh < hh - 0.012) : bh < hh;
      const p = toe ? ball : heel;
      const at = this.toWorld(p[0], p[2]);
      let lift = 0;
      if (f.step > 0) {
        // A small step to where the body wants the foot.
        f.step = Math.max(0, f.step - dt);
        const k = f.step / STEP, e = k * k * (3 - 2 * k);
        f.on = false;
        f.dx = f.sx * e;
        f.dz = f.sz * e;
        lift = Math.sin(Math.PI * k) * 0.05;
      } else if (Boolean(planted & (S === "L" ? 1 : 2)) && Math.min(hh, bh) < 0.06 && !cut) {
        if (!f.on || f.toe !== toe) {
          f.on = true;
          f.toe = toe;
          f.x = at.x + f.dx;
          f.z = at.z + f.dz;
        }
        f.dx = f.x - at.x;
        f.dz = f.z - at.z;
        const l = Math.hypot(f.dx, f.dz);
        if (still && l > 0.13 && this.feet[S === "L" ? "R" : "L"].step <= 0) {
          f.step = STEP;
          f.sx = f.dx;
          f.sz = f.dz;
        } else if (l > hold) {
          const ex = f.dx * (1 - hold / l), ez = f.dz * (1 - hold / l);
          f.dx -= ex;
          f.dz -= ez;
          if (kicking && Math.hypot(this.shift.x + ex, this.shift.z + ez) < 0.5) {
            // Planted for a kick: the body pivots over the foot.
            this.shift.x += ex;
            this.shift.z += ez;
            this.root.x += ex;
            this.root.z += ez;
          } else {
            // Too far from where the body wants it: let it slip along.
            f.x = at.x + f.dx;
            f.z = at.z + f.dz;
          }
        }
      } else {
        f.on = false;
        const k = Math.exp(-dt * 11);
        f.dx *= k;
        f.dz *= k;
      }
      const w = this.toWorld(ankle[0], ankle[2]);
      const m = this.toModel(w.x + f.dx, w.z + f.dz);
      const up = lift + Math.max(0, 0.002 - Math.min(heel[1], ball[1]));
      if (Math.abs(f.dx) + Math.abs(f.dz) + up > 0.002) this.skeleton.reach(this.pose, S, [m.x, ankle[1] + up, m.z]);
    }
  }

  /** The back edge of the heel, in the player's own space. */
  private heel(S: "L" | "R"): [number, number, number] {
    const { wq: q, wp } = this.skeleton, b = S === "L" ? B.footL : B.footR, o = b * 4;
    const x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3], hy = HEEL_Y - this.skeleton.ankle, hz = -0.05;
    return [
      wp[b * 3] + 2 * (x * y - z * w) * hy + 2 * (x * z + y * w) * hz,
      wp[b * 3 + 1] + (1 - 2 * (x * x + z * z)) * hy + 2 * (y * z - x * w) * hz,
      wp[b * 3 + 2] + 2 * (y * z + x * w) * hy + (1 - 2 * (x * x + y * y)) * hz,
    ];
  }

  /** The point a planted foot stands on (world), or null: for tests. */
  standingOn(S: "L" | "R") {
    const f = this.feet[S];
    if (!f.on) return null;
    const p = f.toe ? this.skeleton.ballOfFoot(S) : this.heel(S);
    return { ...this.toWorld(p[0], p[2]), toe: f.toe };
  }

  /** On the ground (slides, falls, dives): the whole body is lifted out of the pitch if needed. */
  private liftOut() {
    const { wp } = this.skeleton;
    let low = Infinity;
    for (const [b, r] of [[B.pelvis, 0.12], [B.chest, 0.11], [B.head, 0.02], [B.calfL, 0.06], [B.calfR, 0.06], [B.footL, 0.05], [B.footR, 0.05], [B.toeL, 0.02], [B.toeR, 0.02], [B.foreL, 0.04], [B.foreR, 0.04], [B.handL, 0.03], [B.handR, 0.03]] as const) low = Math.min(low, wp[b * 3 + 1] - r);
    if (low < 0) {
      this.pose.p[1] -= low;
      this.skeleton.solve(this.pose);
    }
  }

  /** The kicking foot goes to the ball for the strike. */
  private meetBall(s: Surroundings) {
    const act = this.action;
    if (act?.kind === "kick" && this.agent.kickKind === "header") return this.headBall(act, s);
    if (!act || !act.foot || act.clip.contact === undefined) return;
    const t = (act.t - act.clip.contact) / act.rate; // seconds from the strike
    const w = t < 0 ? smooth(-0.13, -0.015, t) : 1 - smooth(0.0, 0.1, t);
    if (w <= 0.01) return;
    const b = this.toModel(s.ball.pos.x, s.ball.pos.z);
    if (t >= 0.02) return; // the ball is on its way
    const toe = this.skeleton.ballOfFoot(act.foot);
    const foot = this.skeleton.position(act.foot === "L" ? B.footL : B.footR);
    let dx = b.x - toe[0], dy = Math.max(0.06, s.ball.y / this.size - 0.04) - toe[1], dz = b.z - 0.17 - toe[2];
    const l = Math.hypot(dx, dy, dz);
    if (l > 0.55) {
      dx *= 0.55 / l;
      dy *= 0.55 / l;
      dz *= 0.55 / l;
    }
    this.skeleton.reach(this.pose, act.foot, [foot[0] + dx * w, foot[1] + dy * w, foot[2] + dz * w]);
  }

  /** A header: he gets his forehead to the ball (a longer leap, a step across), then lands. */
  private headBall(act: Action, s: Surroundings) {
    const t = (act.t - (act.clip.contact ?? 0)) / act.rate;
    if (t < 0.02) {
      const h = this.skeleton.position(B.head);
      const b = this.toModel(s.ball.pos.x, s.ball.pos.z);
      // The forehead: in front of and above the head joint.
      let dx = b.x - h[0], dz = b.z - 0.2 - h[2];
      const l = Math.hypot(dx, dz);
      if (l > 0.7) {
        dx *= 0.7 / l;
        dz *= 0.7 / l;
      }
      this.leap.x = dx;
      this.leap.y = clamp(s.ball.y / this.size - 0.14 - h[1], -0.3, 0.35);
      this.leap.z = dz;
    }
    const w = t < 0 ? smooth(-0.28, 0, t) : 1 - smooth(0.05, 0.55, t);
    if (w <= 0) return;
    const { p } = this.pose;
    p[0] += this.leap.x * w;
    p[2] += this.leap.z * w;
    p[1] += this.leap.y * w * smooth(0.0, 0.12, Math.min(this.skeleton.wp[B.footL * 3 + 1], this.skeleton.wp[B.footR * 3 + 1]) - this.skeleton.ankle);
    this.skeleton.solve(this.pose);
  }

  /** Where the hands are, for a ball held by the goalkeeper or by the man who throws it in. */
  private hold(s: Surroundings) {
    if (!s.ball.held || !s.onBall) {
      this.hands = null;
      return;
    }
    const l = this.skeleton.position(B.handL), r = this.skeleton.position(B.handR);
    const q = this.skeleton.wq, o = B.chest * 4;
    const fz = 1 - 2 * (q[o] ** 2 + q[o + 1] ** 2), fx = 2 * (q[o] * q[o + 2] + q[o + 3] * q[o + 1]);
    const off = 0.1 * (1 - this.overhead); // in front of the chest, or on top of the hands
    const at = this.toWorld((l[0] + r[0]) / 2 + fx * off, (l[2] + r[2]) / 2 + fz * off);
    this.hands = { x: at.x, y: Math.max(0.11, ((l[1] + r[1]) / 2 - 0.02 + 0.09 * this.overhead) * this.size), z: at.z };
  }
}

/* --------------------------------------------------------- posed by hand */

const ARMS = new Float32Array(BONE_COUNT);
for (const b of [B.clavL, B.armL, B.foreL, B.handL, B.clavR, B.armR, B.foreR, B.handR]) ARMS[b] = 1;

function pose(turns: Partial<Record<keyof typeof B, [number, number, number]>>, height = 0.895): Pose {
  const p = newPose();
  p.p[1] = height;
  for (const [bone, [x, y, z]] of Object.entries(turns) as [keyof typeof B, [number, number, number]][]) {
    const o = B[bone] * 4;
    const t = [0, 0, 0, 1], u = [0, 0, 0, 1];
    mul(axisAngle(0, 1, 0, y), 0, axisAngle(1, 0, 0, x), 0, t, 0);
    mul(t, 0, axisAngle(0, 0, 1, z), 0, u, 0);
    p.q.set(u, o);
  }
  normalise(p);
  return p;
}

const OVERHEAD = pose({ clavL: [0, 0, 0.3], armL: [-0.15, 0, 1.95], foreL: [-0.5, 0, 0.55], clavR: [0, 0, -0.3], armR: [-0.15, 0, -1.95], foreR: [-0.5, 0, -0.55] });
const WINGS_LOW = pose({ armL: [-0.25, 0, 0.35], foreL: [-0.3, -0.5, 0.1], armR: [-0.25, 0, -0.35], foreR: [-0.3, 0.5, -0.1] });
const WINGS = pose({ clavL: [0, 0, 0.08], armL: [0, -0.1, 0.72], foreL: [0, -0.25, 0.1], clavR: [0, 0, -0.08], armR: [0, 0.1, -0.72], foreR: [0, 0.25, -0.1] });
/** Arms out like an aeroplane, tilting a little from side to side. */
function wings(phase: number): Pose {
  const tilt = Math.sin(phase * 1.7) * 0.22;
  const p = WINGS;
  const l = axisAngle(0, 0, 1, 0.72 + tilt), r = axisAngle(0, 0, 1, -0.72 + tilt);
  p.q.set(l, B.armL * 4);
  p.q.set(r, B.armR * 4);
  return p;
}

/** The goalscorer's knee slide: down on both knees, chest out, arms wide. */
const KNEEL = pose(
  {
    pelvis: [-0.12, 0, 0], spine: [-0.1, 0, 0], spine1: [-0.1, 0, 0], chest: [-0.12, 0, 0], neck: [-0.05, 0, 0], head: [-0.12, 0, 0],
    clavL: [0, 0, 0.15], armL: [0.2, 0, 1.0], foreL: [0, -0.3, 0.25], clavR: [0, 0, -0.15], armR: [0.2, 0, -1.0], foreR: [0, 0.3, -0.25],
    thighL: [-0.34, 0, 0.12], calfL: [2.02, 0, 0], footL: [0.75, 0, 0], thighR: [-0.34, 0, -0.12], calfR: [2.02, 0, 0], footR: [0.75, 0, 0],
  },
  0.47,
);
