/**
 * One footballer's body language: turns what the match "director" says a player is doing (running
 * here, kicking, diving…) into a natural full-body pose, frame by frame.
 *
 *  - running, side-stepping and back-pedalling are blended by speed and direction, in step with the
 *    ground covered, so feet do not slide;
 *  - one-off movements (kicks, headers, tackles, saves) are timed so that the foot, head or hands
 *    meet the ball exactly when the match says so;
 *  - from one movement to the next the body keeps its momentum;
 *  - on top: every player's own way of running, leaning into turns, sinking into the knees and
 *    using the arms to brake, breathing, eyes on the ball with glances around, planted feet that
 *    stay put, a kicking foot that really reaches the ball.
 *
 * Pure TypeScript (no rendering), so it is unit-tested.
 */
import {
  axisAngle, B, blendPose, BONE_COUNT, copyPose, feetIn, Follow, HandOver, Mixer, mul, newPose, normalise, Skeleton,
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
  /** His foot meets the ball in so many seconds and pushes it this way (a facing). */
  touch?: { in: number; way: number } | null;
};

/** A face: the eyes turned to his left and downwards from straight ahead (radians); how far the lids are closed and the mouth is open (0–1); a smile, raised eyebrows (−1…1). */
export type Face = { yaw: number; pitch: number; lid: number; mouth: number; smile: number; brow: number };

/** Which clips play a kind of kick, how fast, and how long the follow-through lasts (seconds). */
const KICKS: Record<KickKind, { clips: string[]; rate: number; after: number }> = {
  pass: { clips: ["pass1", "pass2", "pass3"], rate: 1.15, after: 0.3 },
  chip: { clips: ["chip"], rate: 1.1, after: 0.45 },
  shot: { clips: ["shot"], rate: 1.1, after: 0.6 },
  penalty: { clips: ["penalty"], rate: 1.05, after: 0.7 },
  header: { clips: ["head2", "head1", "head3"], rate: 1.05, after: 0.42 },
  volley: { clips: ["shot"], rate: 1.2, after: 0.6 },
  keeper: { clips: ["place"], rate: 1.1, after: 0.7 },
  punt: { clips: ["dropKick"], rate: 1.1, after: 0.6 },
  finesse: { clips: ["pass1"], rate: 1.25, after: 0.6 },
  power: { clips: ["penalty"], rate: 1.2, after: 0.75 },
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
/** A small step on the spot (turning, shuffling), and the quick one of a foot that cannot stay where it is in a sharp turn: seconds. */
const STEP = 0.24, QUICK = 0.15;
/** How briskly a foot that lifts off swings back into its own movement. */
const RELEASE = 17;
/** A foot does not stop dead as it touches the grass: seconds until it stands firm. */
const LANDING = 0.06;
/** As far as a foot rolls up onto its toes (radians). */
const ROLL = 0.75;
/** The leg starts reaching for the ball this long before the touch, and is back in its stride this long after it (seconds). */
const LEAD = 0.17, AFTER = 0.16;
/** Where in a stride a foot comes through in front of the body (the left one; the right one half a stride later). */
const THROUGH = 0.88;
/** From the middle of the ball to the middle of a boot that touches it (metres). */
const BOOT = 0.15;
const newFoot = () => ({ on: false, toe: false, x: 0, z: 0, dx: 0, dz: 0, vx: 0, vz: 0, step: 0, grip: 0, roll: 0, span: STEP, sx: 0, sz: 0 });

type Action = {
  kind: string; clip: Clip; t: number; rate: number; mirror: boolean; end: number; foot: "L" | "R" | null;
  /** A goalkeeper's movement: the moment the hands are at the ball (seconds into the clip), and where they are then (his own space). */
  met: number; hands: [number, number, number] | null;
};
/** A foot on its way to the ball: seconds from the contact (negative before it), how long he has been reaching for it by then, and how far it is led away from its own path. */
type Lead = { foot: "L" | "R"; t: number; from: number; way: number; act: Action | null; dx: number; dy: number; dz: number; w?: number };
/** `rate`: seconds of the clip that pass in a second. */
type Layer = { clip: Clip; t: number; w: number; mirror: boolean; rate: number };
/** Always the same number (0–1) for the same seed: differences between people, and the odd glance or blink. */
const chance = (seed: number) => {
  const v = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
};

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
  private layersBefore: Layer[] = [];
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
  /** How far he has got going (0–1): shuffling a hand's breadth is no reason to start running. */
  private readonly going = new Follow();
  private warp = 0;
  private side = 1;
  // Resting: which calm movement, and for how long.
  private rest!: Clip;
  private restT = 0;
  /** From one movement to the next; the last two poses on the screen, and the time between them. */
  private readonly settle = new HandOver();
  private readonly shown = newPose();
  private readonly shownBefore = newPose();
  private readonly earlier = newPose();
  private gap = 0;
  private pendingHandOver = false;
  private fadeFor = 0.25;
  private started = false;
  /** Match time that has passed since the pose was last worked out. */
  private due = 0;
  /** The head: how far it is turned from where the movement has it. */
  private readonly look = { yaw: new Follow(), pitch: new Follow(), w: new Follow() };
  readonly face: Face = { yaw: 0, pitch: 0, lid: 0, mouth: 0, smile: 0, brow: 0 };
  /** Seconds until the next glance around, blink, wandering of the eyes and call to a team-mate (negative while it lasts). */
  private readonly next = { glance: 2, to: 0, blink: 1, wander: 0, x: 0, y: 0, call: 5, n: 0 };
  /** Leaning forward and to the side, sinking into the knees, arms out for balance. */
  private readonly tilt = { pitch: new Follow(), roll: new Follow(), sink: new Follow(), arms: new Follow() };
  /** How tired he is (0–1), and where he is in a breath. */
  private tired = 0;
  private breath: number;
  /** His own way of running. */
  private readonly style: { arms: number; elbows: number; trunk: number; stride: number; chin: number };
  /** Each foot's hold on the grass: which part carries it (heel, then ball), where, and the correction. */
  private feet = { L: newFoot(), R: newFoot() };
  /** While he pivots over a planted foot (a kick), the body stays with the foot, not with the run. */
  private shift = { x: 0, z: 0 };
  private seen = { kick: 0, poke: 0, tackle: 0, fall: 0, skill: 0, catching: 0, dive: 0, cuts: 0, star: false, celebrate: false, receiving: false, scene: "" };
  private uses: number;
  private armsOut = 0;
  /** A throw-in: how far the arms with the ball are above his head (0–1). */
  private overhead = 0;
  private kneel = 0;
  /** The referee's arm with the card (0–1). */
  private card = 0;
  private hands: { x: number; y: number; z: number } | null = null;
  private leap = { x: 0, y: 0, z: 0 };
  private lead: Lead | null = null;
  /** Full strides per second right now. */
  private cadence = 0;
  /** A step-over on its way: how long it takes (seconds), and the foot that goes first. */
  private overs: { for: number; first: "L" | "R" } | null = null;
  /** What a match does to him: sweat and grass on the kit (0–1), and how far loose cloth and hair hang behind the body (metres, his own space). */
  readonly wear = { sweat: 0, grass: 0, sway: [0, 0, 0] };
  private hang: { at: number[]; was: number[]; v: number[] } | null = null;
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
    const own = (k: number) => chance(agent.seed + k) - 0.5;
    this.style = { arms: own(1) * 0.12, elbows: own(2) * 0.4, trunk: own(3) * 0.1, stride: 1 + own(4) * 0.08, chin: own(5) * 0.12 };
    this.breath = agent.seed;
    this.next.n = Math.floor(agent.seed * 100);
    this.next.glance = 1 + chance(agent.seed) * 5;
    this.next.blink = chance(agent.seed + 9) * 4;
    this.next.call = 2 + chance(agent.seed + 3) * 14;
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
    this.feel(dt, s);

    // The base: standing or moving about; or the one-off movement in progress.
    this.layersBefore = this.layers.splice(0);
    if (this.action && this.action === before) { // (one that has only just begun starts its clock now)
      const act = this.action;
      act.t += dt * act.rate;
      if (act.t >= act.end) {
        this.action = null;
        this.handOver(act.kind === "kick" ? 0.32 : 0.35);
      }
    }
    if (this.action) this.layers.push({ clip: this.action.clip, t: this.action.t, w: 1, mirror: this.action.mirror, rate: this.action.rate });
    else {
      this.moving(dt, s);
      // A sudden change of direction is a new movement as well: he carries his momentum into it.
      if (this.newSteps() > 0.3 && !this.pendingHandOver) this.handOver(0.2);
    }
    this.base(0, this.target);

    // What is left of the movement before.
    if (this.pendingHandOver) {
      this.base(dt, this.earlier);
      this.settle.start(this.shown, this.shownBefore, this.gap, this.target, this.earlier, dt, this.fadeFor);
      this.pendingHandOver = false;
    }
    this.settle.apply(this.target, this.pose, dt);
    if (dt > 0) {
      copyPose(this.shown, this.shownBefore);
      this.gap = cut ? 0 : dt;
    }
    copyPose(this.pose, this.shown); // what the next hand-over starts from

    this.lean(dt, cut);
    this.sinkIn();
    const back = Math.exp(-dt * 7);
    this.shift.x *= back;
    this.shift.z *= back;
    this.root.x = a.pos.x + this.shift.x;
    this.root.z = a.pos.z + this.shift.z;
    this.root.yaw = a.facing + Math.PI / 2;
    this.gaze(dt, s);
    this.express(dt, s);
    this.reachFor(dt, s);
    this.plantFeet(dt, cut);
    this.stepOver(s);
    this.meetBall(s);
    this.save(s);
    this.hold(s);
    this.wearOut(dt);
    this.started = true;
  }

  /**
   * Shirt, shorts and loose hair hang on the body and lag behind it: a weight on a spring that
   * follows the chest. And a match leaves its marks: sweat from running, grass from sliding.
   */
  private wearOut(dt: number) {
    const { wear, skeleton: { wp } } = this, o = B.chest * 3, at = this.toWorld(wp[o], wp[o + 2]);
    const to = [at.x, wp[o + 1] * this.size, at.z];
    if (!this.hang) this.hang = { at: [...to], was: to, v: [0, 0, 0] };
    const h = this.hang, n = Math.max(1, Math.ceil(dt * 60)), d = dt / n;
    if (dt > 0) {
      for (let k = 0; k < 3; k++) {
        const speed = (to[k] - h.was[k]) / dt;
        for (let i = 1; i <= n; i++) {
          const goal = h.was[k] + ((to[k] - h.was[k]) * i) / n;
          h.v[k] += ((goal - h.at[k]) * 260 + (speed - h.v[k]) * 11) * d;
          h.at[k] += h.v[k] * d;
        }
      }
      h.was = to;
      const run = Math.hypot(this.agent.vel.x, this.agent.vel.z) / 7;
      wear.sweat += (1 - wear.sweat) * (1 - Math.exp((-dt * run * run) / 130));
    }
    const x = h.at[0] - to[0], z = h.at[2] - to[2], c = Math.cos(this.root.yaw), s = Math.sin(this.root.yaw);
    const l = Math.max(1, Math.hypot(x, h.at[1] - to[1], z) / 0.06);
    wear.sway[0] = (x * c - z * s) / l;
    wear.sway[1] = (h.at[1] - to[1]) / l;
    wear.sway[2] = (z * c + x * s) / l;
    if (dt > 0 && wp[B.pelvis * 3 + 1] < 0.45) wear.grass = Math.min(1, wear.grass + dt * 0.55);
  }

  /** The movement as it is, or was `ago` seconds before, with everything that is added by hand. */
  private base(ago: number, out: Pose) {
    this.mixer.begin();
    for (const l of this.layers) this.mixer.add(l.clip, l.t - ago * l.rate, l.w, l.mirror);
    copyPose(this.mixer.end(), out);
    if (!this.action) {
      this.warpHips(out);
      this.arms(out);
    }
    this.breathe(out);
    this.gestures(out);
  }

  /** After a cut: no smoothing from wherever the player was before. */
  private reset(s: Surroundings) {
    this.action = this.lead = this.overs = null;
    this.settle.stop();
    this.gap = 0;
    this.pendingHandOver = false;
    this.seen = { ...this.seen, kick: 0, poke: 0, tackle: 0, fall: 0, skill: 0, catching: 0, dive: 0, cuts: s.cuts, star: false, celebrate: false, receiving: false };
    this.lastV = { x: this.agent.vel.x, z: this.agent.vel.z };
    this.ax = this.az = 0;
    this.kneel = 0;
    this.overhead = s.ball.held && s.onBall && !this.agent.isKeeper ? 1 : 0;
    this.chest = this.chestW = 0;
    this.shift.x = this.shift.z = 0;
    this.going.set(smooth(0.2, 1.1, Math.hypot(this.agent.vel.x, this.agent.vel.z)));
    this.hang = null;
    for (const f of [...Object.values(this.tilt), this.look.w, this.look.yaw, this.look.pitch]) f.set(0);
    for (const f of [this.feet.L, this.feet.R]) Object.assign(f, { on: false, dx: 0, dz: 0, vx: 0, vz: 0, step: 0, grip: 0, roll: 0 });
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
    const ka = 1 - Math.exp(-dt * 9);
    this.ax += (clamp((vel.x - this.lastV.x) / dt, -12, 12) - this.ax) * ka;
    this.az += (clamp((vel.z - this.lastV.z) / dt, -12, 12) - this.az) * ka;
    this.lastV = { x: vel.x, z: vel.z };
    // A run makes itself felt after some seconds, and for some time.
    this.tired += (Math.min(1, Math.hypot(vel.x, vel.z) / 7) - this.tired) * (1 - Math.exp(-dt / 9));
    this.breath += dt * (0.27 + 0.45 * this.tired);
  }

  /* ------------------------------------------------------- one-off actions */

  /** The next movement takes over from this one within about so many seconds. */
  private handOver(seconds: number) {
    this.pendingHandOver = this.started;
    this.fadeFor = seconds;
  }

  /** Starts a one-off movement so that its contact moment comes `contactIn` seconds from now. */
  private begin(kind: string, name: string, o: { late?: number; contactIn?: number; rate?: number; after?: number; mirror?: boolean; fade?: number; from?: number } = {}) {
    const clip = this.clip(name);
    let rate = o.rate ?? 1, t = o.from ?? 0;
    const met = (clip.contact ?? 0) + (o.late ?? 0);
    if (clip.contact !== undefined && o.contactIn !== undefined) {
      if (met < o.contactIn * rate) rate = Math.max(0.6, met / o.contactIn);
      t = Math.max(0, met - o.contactIn * rate);
    }
    const end = o.after !== undefined && clip.contact !== undefined ? Math.min(clip.duration, clip.contact + o.after * rate) : clip.duration;
    let foot: Action["foot"] = null;
    if (kind === "kick" && clip.contact !== undefined) {
      const planted = feetIn(clip, clip.contact, o.mirror);
      foot = planted === 2 ? "L" : "R";
    }
    this.action = { kind, clip, t, rate, mirror: Boolean(o.mirror), end, foot, met, hands: kind === "dive" || kind === "catch" ? this.handsIn(clip, met, Boolean(o.mirror)) : null };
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
      // (A short swing cannot be stretched to fill a long run-up.)
      const fit = k.clips.filter((c) => (this.clip(c).contact ?? 0) >= a.contactIn * 0.75), from = fit.length ? fit : k.clips;
      const name = from[this.uses++ % from.length];
      const clip = this.clip(name);
      // The foot on the ball's side strikes it (mirroring the clip when it uses the other one).
      const right = feetIn(clip, clip.contact ?? 0) !== 2;
      const b = this.local(s.ball.pos);
      const useLeft = a.kickKind === "header" ? false : a.foot ? a.foot > 0 : b.x > 0.08 || (Math.abs(b.x) <= 0.08 && this.leftFooted);
      this.begin("kick", name, { contactIn: a.contactIn, rate: k.rate, after: k.after, mirror: a.kickKind === "header" ? this.uses % 2 === 0 : right === useLeft, fade: Math.min(0.16, Math.max(0.06, a.contactIn * 0.6)) });
    } else if (a.skill > L.skill + 1e-4 && (a.move ?? "spin") !== "spin") {
      // The other moves are his own steps, only sharper: the turn, the lean and the touches do it.
      this.overs = a.move === "step" ? { for: a.skill, first: this.uses++ % 2 === 0 ? "L" : "R" } : null;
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
      // The lower the ball, the later in the dive the hands meet it: he is nearly down by then.
      this.begin("dive", "dive", { contactIn: a.contactIn, rate: 1.15, mirror: a.dive < 0, fade: 0.12, late: clamp((1.15 - a.reachY) * 0.3, 0, 0.3) });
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
    // Things that end early: a dive or a tackle is over when the director moves on; a kick when the ball is gone before it.
    if (this.action?.kind === "kick" && a.kick === 0 && L.kick > 0.2) this.finish(0.2);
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
    const go = clamp(this.going.to(smooth(0.2, 1.1, v), 16, dt), 0, 1);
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
      layers.push({ clip, t: (f - Math.floor(f)) * clip.duration, w: w * go, mirror: flip, rate: 0 });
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
    strideLength = (weight ? strideLength / weight : 1.5) * this.style.stride;
    // Flat out, strides get longer more than quicker.
    const top = this.clip("sprint").speed ?? 6;
    if (v > top) strideLength *= Math.sqrt(v / top);
    // Slow steps are shorter steps.
    const short = clamp(0.5 + v / 2.4, 0.5, 1);
    this.cadence = v / (strideLength * short * this.size);
    const pace = this.cadence * this.inTime(s);
    this.stride += dt * pace;
    for (const l of layers) l.rate = pace * l.clip.duration;
    const calm = 1 - go * short;
    if (calm > 1e-3) this.standStill(dt, s, calm);
    this.warp += (residual * go - this.warp) * (1 - Math.exp(-dt * 9));
  }

  /** How much of the way he moves is new since the last picture (0–1). */
  private newSteps() {
    let fresh = 0;
    for (const l of this.layers) {
      let w = l.w;
      for (const b of this.layersBefore) if (b.clip === l.clip && b.mirror === l.mirror) w -= b.w;
      fresh += Math.max(0, w);
    }
    return fresh;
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
    if (a.isKeeper && s.ball.held && s.onBall) this.layers.push({ clip: this.clip("keeperHold"), t: this.restT, w, mirror: false, rate: 1 });
    else if (a.isKeeper && s.scene === "play" && far < 32) {
      const set = 1 - smooth(22, 32, far); // knees bent, hands ready
      this.layers.push({ clip: this.clip("catch"), t: 0, w: w * set, mirror: false, rate: 0 });
      if (set < 1) this.layers.push({ clip: this.rest, t: this.restT, w: w * (1 - set), mirror: false, rate: 1 });
    } else this.layers.push({ clip: this.rest, t: this.restT, w, mirror: false, rate: 1 });
  }

  /** Runs one way while the chest faces another: the hips turn, the spine turns back. */
  private warpHips(out: Pose) {
    const w = clamp(this.warp, -1.2, 1.2);
    if (Math.abs(w) < 1e-3) return;
    turn(out, B.pelvis, 0, 1, 0, w);
    for (const b of [B.spine, B.spine1, B.chest]) turn(out, b, 0, 1, 0, -w * 0.27);
    const c = Math.cos(w), n = Math.sin(w), { p } = out;
    const x = p[0], z = p[2];
    p[0] = x * c + z * n;
    p[2] = z * c - x * n;
  }

  /**
   * Standing at ease, the arms hang closer to the body than in the recordings. On the move everybody
   * carries them (and himself) in his own way, and uses them for balance when he brakes or turns hard.
   */
  private arms(out: Pose) {
    const ease = this.standing * (this.rest.name === "ready" ? 0.4 : 1) * (this.agent.isKeeper && this.seen.scene === "play" ? 0 : 1);
    const go = 1 - this.standing, { style, tilt } = this, wide = -0.17 * ease + style.arms * go, out_ = tilt.arms.at * go, curve = clamp(tilt.roll.at * 1.6, -0.35, 0.35) * go;
    // In a curve the arm on the outside goes up, the other one down.
    turn(out, B.armL, 0, 0, 1, wide + Math.max(0, out_ + curve));
    turn(out, B.armR, 0, 0, 1, -wide - Math.max(0, out_ - curve));
    if (go < 0.02) return;
    // The recorded runners keep their arms far back; a sprinter drives them forward as well.
    const drive = -0.3 * go * smooth(2.5, 6.5, this.vf);
    turn(out, B.armL, 1, 0, 0, drive);
    turn(out, B.armR, 1, 0, 0, drive);
    for (const b of [B.foreL, B.foreR]) turn(out, b, 1, 0, 0, (style.elbows + out_ * 0.5) * go);
    for (const b of [B.spine, B.spine1]) turn(out, b, 1, 0, 0, style.trunk * 0.5 * go);
  }

  /** The chest rises and falls: hardly to be seen when he is fresh, hard work after a sprint. */
  private breathe(out: Pose) {
    const a = Math.sin(this.breath * TAU) * (0.35 + 0.65 * this.standing) * (0.35 + this.tired);
    turn(out, B.spine1, 1, 0, 0, a * -0.022);
    turn(out, B.neck, 1, 0, 0, a * 0.022);
    turn(out, B.clavL, 0, 0, 1, a * 0.03);
    turn(out, B.clavR, 0, 0, 1, a * -0.03);
  }

  /* -------------------------------------------------------- celebrations */

  /** What goes on in him: joy, disappointment, and what the hands and the chest are busy with. */
  private feel(dt: number, s: Surroundings) {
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
    const up = s.ball.held && s.onBall && !a.isKeeper ? 1 : 0;
    this.overhead += (up - this.overhead) * (1 - Math.exp(-dt * 8));
    this.card += ((a.card ? 1 : 0) - this.card) * (1 - Math.exp(-dt * 9));
    this.chest = Math.max(0, this.chest - dt);
    this.chestW += ((this.chest > 0 ? 1 : 0) - this.chestW) * (1 - Math.exp(-dt * 11));
  }

  private gestures(out: Pose) {
    if (this.armsOut > 0.01) blendPose(out, wings(this.agent.seed + this.stride), this.armsOut, out, ARMS);
    if (this.kneel > 0.01) blendPose(out, KNEEL, this.kneel, out);
    // A throw-in: both hands on the ball, above and behind the head; he lets go and the arms swing down.
    if (this.overhead > 0.01) blendPose(out, OVERHEAD, this.overhead, out, ARMS);
    if (this.card > 0.01) blendPose(out, CARD, this.card, out, RIGHT);
    // Chest control: arms out, chest up, leaning back to cushion the ball.
    if (this.chestW > 0.01) {
      blendPose(out, WINGS_LOW, this.chestW * 0.7, out, ARMS);
      for (const [bone, x] of [[B.spine, -0.12], [B.spine1, -0.12], [B.chest, -0.1]] as const) turn(out, bone, 1, 0, 0, x * this.chestW);
    }
  }

  /* --------------------------------------------------- finishing touches */

  /**
   * Leans forward when speeding up, back when braking, and into the curve when turning. The harder
   * the change, the deeper he sinks into his knees and the further out his arms go. All of it with
   * some weight: a body does not tilt from one moment to the next.
   */
  private lean(dt: number, cut: boolean) {
    const { facing } = this.agent, { tilt } = this;
    const c = Math.cos(facing), n = Math.sin(facing);
    const af = this.ax * c - this.az * n, al = -this.ax * n - this.az * c;
    const k = (1 - this.kneel) * (this.action ? (this.action.kind === "kick" ? 0.4 : 0) : 1);
    const hard = smooth(4, 12, Math.max(-af, Math.abs(al), af * 0.6)) * k * (this.action ? 0 : 1);
    if (!cut) {
      tilt.pitch.to(clamp(af * 0.024, -0.17, 0.2) * k, 13, dt);
      tilt.roll.to(clamp(al * 0.034, -0.27, 0.27) * k, 13, dt);
      tilt.sink.to(0.06 * hard, 12, dt);
      tilt.arms.to(0.34 * hard * hard, 9, dt);
    }
    const pitch = tilt.pitch.at, roll = tilt.roll.at;
    if (Math.abs(pitch) + Math.abs(roll) < 1e-3) return;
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

  /** Braking and turning hard, he sinks into his knees; the feet stay where they are. */
  private sinkIn() {
    const { skeleton: sk, pose } = this, deep = this.tilt.sink.at;
    sk.solve(pose);
    if (deep < 0.004) return;
    const l = sk.position(B.footL), r = sk.position(B.footR);
    pose.p[1] -= deep;
    sk.solve(pose);
    sk.reach(pose, "L", l);
    sk.reach(pose, "R", r);
  }

  /**
   * Eyes on the ball: they go first, then head and neck follow, then the chest a little. With the
   * ball at his feet he looks up and only glances down at it as he touches it; without it he looks
   * over his shoulder every few seconds. In a curve the head stays upright. In the line-up, with the
   * cameras on him, he keeps his chin up, whatever his hands are doing.
   */
  private gaze(dt: number, s: Surroundings) {
    const a = this.agent, { next, look, face } = this, waiting = s.scene === "line-up";
    const b = this.local(s.ball.pos), d = Math.hypot(b.x, b.z), from = this.facingOf(B.head);
    let yaw = Math.atan2(b.x, b.z), pitch = -Math.atan2(s.ball.y - 1.65, Math.max(0.6, d)), w = 1, brisk = 11;
    const doing = this.action?.kind;
    if (waiting) {
      yaw = from.yaw;
      pitch = Math.min(from.pitch, 0.12) - this.style.chin;
      brisk = 4;
    } else if (!doing && !s.ball.held) {
      if (s.onBall || (s.touch && s.touch.in < 0.4)) {
        // Down at the ball around every touch, up in between.
        const down = s.touch ? 1 - smooth(0.12, 0.42, s.touch.in) : 0.5 + 0.5 * Math.sin((this.stride + 0.1) * TAU);
        yaw *= 0.35 + 0.65 * down;
        pitch = 0.12 + (Math.min(pitch, 0.55) - 0.12) * down;
      } else if (d > 7 && s.arrivalIn > 1.2) {
        next.glance -= dt;
        if (next.glance < -0.7) next.glance = 2.2 + 5 * chance(++next.n);
        else if (next.glance < 0) {
          if (next.glance + dt >= 0) next.to = (chance(++next.n) < 0.5 ? -1 : 1) * (0.7 + 0.6 * chance(next.n + 0.5));
          yaw = next.to;
          pitch = 0.06;
          brisk = 15;
        }
      }
    }
    if (Math.abs(yaw) > 1.9) w = 0; // behind him: looks where he is going
    if (doing) w *= doing === "kick" || doing === "receive" ? 0.35 : doing === "tackle" || doing === "fall" || doing === "dive" ? 0 : 0.5;
    if (a.celebrate || this.kneel > 0.1 || s.dejected) w = 0;
    // The clip already looks somewhere: only the difference is added.
    const wants = { yaw: clamp(yaw, -1.25, 1.25), pitch: clamp(pitch + this.style.chin, -0.5, 0.6) };
    look.w.to(w, 8, dt);
    look.yaw.to(clamp(wants.yaw - from.yaw, -1.2, 1.2), brisk, dt);
    look.pitch.to(clamp(wants.pitch - from.pitch, -0.6, 0.6), brisk, dt);
    const y = look.yaw.at * look.w.at, p = look.pitch.at * look.w.at, up = -this.tilt.roll.at * 0.75;
    if (Math.abs(y) + Math.abs(p) + Math.abs(up) > 0.01) {
      const r = [0, 0, 0, 1], t: [number, number, number, number] = [0, 0, 0, 1];
      for (const [bone, part, level] of [[B.chest, 0.2, 0.1], [B.neck, 0.32, 0.45], [B.head, 0.48, 0.45]] as const) {
        mul(axisAngle(0, 1, 0, y * part), 0, axisAngle(1, 0, 0, p * part), 0, r, 0);
        mul(axisAngle(0, 0, 1, -up * level), 0, r, 0, t, 0);
        this.skeleton.turn(this.pose, bone, t);
        this.skeleton.solve(this.pose, bone);
      }
    }
    // The eyes make up for what the head has not done yet. With nothing to look at they wander a little.
    next.wander -= dt;
    if (next.wander < 0) {
      next.wander = 0.5 + 2.2 * chance(++next.n);
      next.x = (chance(next.n + 0.3) - 0.5) * 0.34;
      next.y = (chance(next.n + 0.6) - 0.5) * 0.14;
    }
    const is = this.facingOf(B.head), quick = 1 - Math.exp(-dt * 34), on = waiting ? 0 : w;
    face.yaw += (clamp((wants.yaw - is.yaw) * on + next.x * (1 - on), -0.5, 0.5) - face.yaw) * quick;
    face.pitch += (clamp((pitch - is.pitch) * on + next.y * (1 - on), -0.3, 0.38) - face.pitch) * quick;
    // A blink: down in 60 thousandths of a second, up again a little slower.
    next.blink -= dt;
    if (next.blink < -0.2) next.blink = 1.2 + 4.5 * chance(++next.n);
    const t = -next.blink;
    const rest = 0.13 + this.style.chin * 0.4 - 0.1 * face.brow;
    face.lid = rest + (1 - rest) * (t < 0 ? 0 : t < 0.06 ? t / 0.06 : t < 0.09 ? 1 : Math.max(0, 1 - (t - 0.09) / 0.11));
  }

  /** Joy, disappointment, effort, a call to a team-mate, or simply out of breath: it shows on his face. */
  private express(dt: number, s: Surroundings) {
    const a = this.agent, { next, face } = this, doing = this.action?.kind, beat = Math.sin(this.breath * TAU);
    let mouth = 0.4 * smooth(0.4, 0.9, this.tired) * (0.65 + 0.35 * beat), smile = 0, brow = -0.3 * (1 - this.standing), brisk = 9;
    if (s.scene === "play" && !doing) next.call -= dt;
    if (next.call < -0.9) next.call = 6 + 16 * chance(++next.n);
    if (a.celebrate || a.star) {
      // Shouts with joy.
      mouth = 0.62 + 0.38 * Math.sin(this.breath * 17 + a.seed);
      smile = 1;
      brow = 0.8;
    } else if (s.dejected) {
      mouth = 0.1;
      smile = -0.9;
      brow = 0.6;
    } else if (doing === "kick" || doing === "tackle" || doing === "dive" || doing === "fall") {
      mouth = 0.28;
      smile = 0.45; // teeth together
      brow = -1;
    } else if (next.call < 0 && !s.onBall) {
      mouth = 0.6 * Math.abs(Math.sin(next.call * 9));
      brow = 0.3;
      brisk = 22;
    }
    const k = 1 - Math.exp(-dt * brisk);
    face.mouth += (mouth - face.mouth) * k;
    face.smile += (smile - face.smile) * k;
    face.brow += (brow - face.brow) * k;
  }

  /** Which way a bone points forward in his own space: to his left, and downwards (radians). */
  private facingOf(bone: number) {
    const q = this.skeleton.wq, o = bone * 4, x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3];
    return { yaw: Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)), pitch: -Math.asin(clamp(2 * (y * z - w * x), -1, 1)) };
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
      for (const f of [this.feet.L, this.feet.R]) Object.assign(f, { on: false, dx: 0, dz: 0, vx: 0, vz: 0, step: 0, grip: 0, roll: 0 });
      this.liftOut();
      return;
    }
    let main = this.layers[0];
    for (const l of this.layers) if (l.w > main.w) main = l;
    const planted = feetIn(main.clip, main.t, main.mirror);
    const kicking = this.action?.kind === "kick", struck = kicking && this.action!.t >= (this.action!.clip.contact ?? 0);
    // How far a planted foot may trail before it has to let go (longer strides at speed).
    const hold = 0.24 + 0.012 * Math.hypot(this.vf, this.vl);
    const still = !kicking && (this.standing > 0.5 || (this.action !== null && this.action.kind !== "skill"));
    for (const S of ["L", "R"] as const) {
      const f = this.feet[S];
      if (this.lead?.foot === S && Math.abs(this.lead.t) < 0.1) {
        // On its way to the ball: it carries no weight now.
        Object.assign(f, { on: false, dx: 0, dz: 0, vx: 0, vz: 0, step: 0, grip: 0, roll: 0 });
        continue;
      }
      const ankle = this.skeleton.position(S === "L" ? B.footL : B.footR);
      const heel = this.heel(S), ball = this.skeleton.ballOfFoot(S);
      const hh = heel[1] - HEEL_Y, bh = ball[1] - this.skeleton.joints[B.toeL][1];
      // The weight rolls from the heel to the ball of the foot; whichever carries it stays put.
      const toe = f.on ? (f.toe ? bh < hh + 0.012 : bh < hh - 0.012) : bh < hh;
      const p = toe ? ball : heel;
      const at = this.toWorld(p[0], p[2]);
      let lift = 0;
      const wasX = f.dx, wasZ = f.dz;
      if (f.step > 0) {
        // A small step to where the body wants the foot.
        f.step = Math.max(0, f.step - dt);
        const k = f.step / f.span, e = k * k * (3 - 2 * k);
        f.on = false;
        f.dx = f.sx * e;
        f.dz = f.sz * e;
        lift = Math.sin(Math.PI * k) ** 2 * (f.span === STEP ? 0.05 : 0.07);
      } else if (Boolean(planted & (S === "L" ? 1 : 2)) && Math.min(hh, bh) < 0.06 && !cut) {
        if (!f.on) f.grip = still ? 1 : 0;
        else f.grip = Math.min(1, f.grip + dt / LANDING);
        if (f.on && f.grip < 1 && !kicking) {
          // Still landing: it comes to rest little by little.
          const slide = (1 - f.grip) ** 2;
          f.x += (at.x + f.dx - f.x) * slide;
          f.z += (at.z + f.dz - f.z) * slide;
        }
        if (!f.on || f.toe !== toe) {
          f.on = true;
          f.toe = toe;
          f.x = at.x + f.dx;
          f.z = at.z + f.dz;
          if (kicking && !struck) {
            // The last stride before a kick is a long one: the body arrives over the foot at the strike.
            const left = ((this.action!.clip.contact ?? 0) - this.action!.t) / this.action!.rate, { vel } = this.agent;
            const k = Math.min(0.5 * left, 0.22 / Math.max(1e-3, Math.hypot(vel.x, vel.z)));
            f.x += vel.x * k;
            f.z += vel.z * k;
          }
        }
        f.dx = f.x - at.x;
        f.dz = f.z - at.z;
        const l = Math.hypot(f.dx, f.dz);
        if (still && l > 0.13 && this.feet[S === "L" ? "R" : "L"].step <= 0) {
          f.step = f.span = STEP;
          f.sx = f.dx;
          f.sz = f.dz;
        } else if (l > hold && !kicking) {
          f.step = f.span = QUICK;
          f.sx = f.dx;
          f.sz = f.dz;
        } else if (l > hold) {
          const ex = f.dx * (1 - hold / l), ez = f.dz * (1 - hold / l);
          f.dx -= ex;
          f.dz -= ez;
          if (struck && Math.hypot(this.shift.x + ex, this.shift.z + ez) < 0.5) {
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
        // It leaves the ground with the speed it has, and only then hurries after the body.
        const e = Math.exp(-dt * RELEASE), px = f.vx + f.dx * RELEASE, pz = f.vz + f.dz * RELEASE;
        f.dx = (f.dx + px * dt) * e;
        f.dz = (f.dz + pz * dt) * e;
        f.vx = (f.vx - px * RELEASE * dt) * e;
        f.vz = (f.vz - pz * RELEASE * dt) * e;
      }
      if (f.on && dt > 0) {
        f.vx = clamp((f.dx - wasX) / dt, -3, 3);
        f.vz = clamp((f.dz - wasZ) / dt, -3, 3);
      } else if (f.step > 0) f.vx = f.vz = 0;
      const w = this.toWorld(ankle[0], ankle[2]);
      const m = this.toModel(w.x + f.dx, w.z + f.dz);
      const up = lift + Math.max(0, 0.002 - Math.min(heel[1], ball[1]));
      const goal: [number, number, number] = [m.x, ankle[1] + up, m.z];
      // Up on his toes when the leg gets too short; once in the air the foot comes level again.
      f.roll *= Math.exp(-dt * 13);
      f.roll = this.skeleton.rollUp(this.pose, S, goal, f.roll, f.on && f.toe ? Math.min(ROLL, f.roll + dt * 17) : f.roll);
      if (f.roll > 0 || Math.abs(f.dx) + Math.abs(f.dz) + up > 0.002) this.skeleton.reach(this.pose, S, goal);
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
    if (!f.on || f.grip < 1) return null;
    const p = f.toe ? this.skeleton.ballOfFoot(S) : this.heel(S);
    return { ...this.toWorld(p[0], p[2]), toe: f.toe };
  }

  /** On the ground (slides, falls, dives): the whole body is lifted out of the pitch if needed. On his knees he always rests on it. */
  private liftOut() {
    const { wp } = this.skeleton;
    let low = Infinity;
    for (const [b, r] of [[B.pelvis, 0.12], [B.chest, 0.11], [B.head, 0.02], [B.calfL, 0.06], [B.calfR, 0.06], [B.footL, 0.05], [B.footR, 0.05], [B.toeL, 0.02], [B.toeR, 0.02], [B.foreL, 0.04], [B.foreR, 0.04], [B.handL, 0.03], [B.handR, 0.03]] as const) low = Math.min(low, wp[b * 3 + 1] - r);
    if (low < 0 || this.kneel > 0.5) {
      this.pose.p[1] -= low + 0.012 * this.kneel; // (the knees sink into the blades)
      this.skeleton.solve(this.pose);
    }
  }

  /** Strides a little longer or shorter, so that a foot comes through just when the ball is there. */
  private inTime(s: Surroundings) {
    const left = s.touch?.in ?? 0;
    if (left < 0.04 || left > 0.75 || this.cadence < 0.7) return 1;
    // Half a stride takes the other foot through: which of the two is nearer?
    const at = (this.stride + this.cadence * left - THROUGH) * 2, off = (Math.round(at) - at) / 2;
    return clamp(1 + off / (this.cadence * left), 0.75, 1.3);
  }

  /** Which foot is best placed for a ball at this place (his own space), `left` seconds from now. */
  private footFor(x: number, left: number): "L" | "R" {
    const cost = (side: number) => {
      const p = this.stride + this.cadence * left - THROUGH - (side > 0 ? 0 : 0.5), off = Math.abs(p - Math.round(p));
      return Math.abs(x - side * 0.12) + (this.standing > 0.5 ? 0 : 1.6 * off);
    };
    return cost(1) <= cost(-1) ? "L" : "R";
  }

  /** Follows the match's plan for the next contact of foot and ball. */
  private reachFor(dt: number, s: Surroundings) {
    const a = this.agent, act = this.action, T = s.touch ?? null, L = this.seen;
    const jab = (a.poke ?? 0) > L.poke + 1e-4;
    L.poke = a.poke ?? 0;
    if (act?.kind === "kick") {
      if (!act.foot || act.clip.contact === undefined) {
        this.lead = null;
        return;
      }
      if (this.lead?.act !== act) this.lead = { foot: act.foot, t: 0, from: 0.2, way: 0, act, dx: 0, dy: 0, dz: 0 };
      this.lead.t = (act.t - act.clip.contact) / act.rate;
      if (this.lead.t <= 0) this.lead.way = T ? T.way : (a.aim ?? a.facing);
    } else if (act?.kind === "tackle") {
      // The leg stretched out in front goes for the ball while it is near.
      const foot = act.mirror ? "L" : "R", toe = this.skeleton.ballOfFoot(foot), b = this.toModel(s.ball.pos.x, s.ball.pos.z);
      const far = Math.hypot(b.x - toe[0], b.z - toe[2]), w = act.t < 0.12 || s.ball.held || s.ball.y > 0.8 || b.z < 0.2 ? 0 : 1 - smooth(0.5, 1.3, far);
      this.lead = w > 0.01 ? { foot, t: 0, from: 0.1, way: a.facing, act, dx: 0, dy: 0, dz: 0, w } : null;
    } else if (act && act.kind !== "receive" && act.kind !== "skill") this.lead = null;
    else {
      let l = this.lead;
      const at = T && T.in < LEAD ? T.in : jab ? a.contactIn : null, way = T ? T.way : Math.atan2(a.pos.z - s.ball.pos.z, s.ball.pos.x - a.pos.x);
      if (at !== null && (!l || l.t > 0.04 || l.act)) {
        const b = this.local(this.meeting(s, at));
        // (The foot that has just been there needs a moment to come back.)
        l = this.lead = { foot: this.footFor(b.x, at), t: -at, from: Math.max(at, 0.07), way, act: null, dx: 0, dy: 0, dz: 0 };
      } else if (at !== null && l) Object.assign(l, { t: -at, way });
      else if (l) l.t += dt;
    }
    if (this.lead && this.lead.t > AFTER + 0.06) this.lead = null;
  }

  /** Where the ball will be in `left` seconds, as seen from where he will be then. */
  private meeting(s: Surroundings, left: number) {
    const { vel } = this.agent, b = s.ball;
    return { x: b.pos.x + (b.vel.x - vel.x) * left, z: b.pos.z + (b.vel.z - vel.z) * left };
  }

  /** The foot goes to the ball, for a kick and for every touch on the run; then it swings back into its own movement. */
  private meetBall(s: Surroundings) {
    const act = this.action, l = this.lead;
    if (act?.kind === "kick" && this.agent.kickKind === "header") return this.headBall(act, s);
    if (!l) return;
    const w = l.w ?? (l.t < 0 ? smooth(-l.from, -0.012, l.t) : 1 - smooth(0.02, l.act ? AFTER + 0.06 : AFTER, l.t));
    if (w <= 0.01) return;
    const left = l.foot === "L", foot = left ? B.footL : B.footR, ankle = this.skeleton.position(foot);
    if (l.t < 0.5 / 60) {
      const m = this.meeting(s, Math.max(0, -l.t)), b = this.toModel(m.x, m.z), high = s.ball.y / this.size;
      const toe = this.skeleton.ballOfFoot(l.foot);
      const c = Math.cos(l.way - this.agent.facing), n = Math.sin(l.way - this.agent.facing); // the way the ball goes: n to his left, c ahead
      // The part of the foot that meets it: the tip of the boot straight on, the middle of the foot with the inside.
      const fx = toe[0] - ankle[0], fz = toe[2] - ankle[2], fl = Math.hypot(fx, fz) || 1, k = 0.5 + 0.8 * Math.abs((fx * n + fz * c) / fl);
      // Behind the ball; to stop it or drag it back the sole goes on top of it.
      const d = Math.hypot(b.x, b.z) || 1, back = l.act ? 0 : clamp(-(b.x * n + b.z * c) / d, 0, 1), off = BOOT * (1 - 0.75 * back);
      let dx = b.x - n * off - ankle[0] - fx * k, dz = b.z - c * off - ankle[2] - fz * k;
      let dy = Math.max(0.05, high - 0.03) + back * 0.13 - ankle[1] - (toe[1] - ankle[1]) * k;
      const far = Math.hypot(dx, dy, dz), most = l.act ? 0.6 : 0.75;
      if (far > most) {
        dx *= most / far;
        dy *= most / far;
        dz *= most / far;
      }
      l.dx = dx;
      l.dy = dy;
      l.dz = dz;
    }
    // (Never through the grass: the foot keeps the direction it points in.)
    const sole = Math.min(this.heel(l.foot)[1], this.skeleton.ballOfFoot(l.foot)[1] - 0.004);
    this.stretch(left, ankle[0] + l.dx * w, Math.max(ankle[1] + l.dy * w, ankle[1] - sole), ankle[2] + l.dz * w);
  }

  /** Leads an ankle to a point; when the leg is too short the hips go along, over the other foot. */
  private stretch(left: boolean, x: number, y: number, z: number) {
    const sk = this.skeleton, hip = left ? B.thighL : B.thighR, h = sk.position(hip), leg = 0.985 * (Math.hypot(...bone(sk, hip + 1)) + Math.hypot(...bone(sk, hip + 2)));
    const vx = x - h[0], vy = y - h[1], vz = z - h[2], far = Math.hypot(vx, vy, vz);
    if (far > leg) {
      const k = Math.min(far - leg, 0.14) / far, other = sk.position(left ? B.footR : B.footL), { p } = this.pose;
      p[0] += vx * k;
      p[1] += vy * k;
      p[2] += vz * k;
      sk.solve(this.pose);
      sk.reach(this.pose, left ? "R" : "L", other);
    }
    sk.reach(this.pose, left ? "L" : "R", [x, y, z]);
  }

  /** A step-over: one foot goes round the ball from the inside out, then the other one, and the shoulders sway along. */
  private stepOver(s: Surroundings) {
    const o = this.overs;
    if (!o) return;
    const t = o.for - this.agent.skill;
    if (t < 0 || t >= o.for || this.action || !s.onBall) {
      this.overs = null;
      return;
    }
    const half = o.for / 2, second = t >= half, k = (t % half) / half, foot = second === (o.first === "L") ? "R" : "L", side = foot === "L" ? 1 : -1;
    const sway = Math.sin((t / o.for) * TAU) * (o.first === "L" ? 1 : -1) * 0.2;
    for (const b of [B.spine, B.spine1]) this.skeleton.turn(this.pose, b, axisAngle(0, 0, 1, -sway * 0.5));
    this.skeleton.solve(this.pose);
    if (this.lead && this.lead.t < 0.04) return; // that foot has to play the ball
    this.lead = null;
    const w = Math.sin(Math.PI * k) ** 1.5, ankle = this.skeleton.position(foot === "L" ? B.footL : B.footR), b = this.toModel(s.ball.pos.x, s.ball.pos.z);
    // Half a circle around the front of the ball.
    const turn = Math.PI * k, x = b.x - side * Math.cos(turn) * 0.24, z = Math.min(b.z, 0.6) + Math.sin(turn) * 0.16 - 0.1;
    this.stretch(foot === "L", ankle[0] + (x - ankle[0]) * w, ankle[1] + Math.max(0, 0.3 - ankle[1]) * w, ankle[2] + (z - ankle[2]) * w);
  }

  /** Where the middle of the two hands is at a moment of a clip (his own space). */
  private handsIn(clip: Clip, t: number, mirror: boolean): [number, number, number] {
    this.mixer.begin();
    this.mixer.add(clip, t, 1, mirror);
    this.skeleton.solve(this.mixer.end());
    const l = this.skeleton.position(B.handL), r = this.skeleton.position(B.handR);
    return [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2, (l[2] + r[2]) / 2];
  }

  /** A goalkeeper gets his hands to the ball: he throws himself at it with the whole body, and the arms do the rest. */
  private save(s: Surroundings) {
    const act = this.action;
    if (!act?.hands) return;
    const t = (act.t - act.met) / act.rate, mine = s.ball.held && s.onBall;
    const near = t < 0 ? smooth(-0.3, 0, t) : 1 - smooth(0.25, 0.8, t);
    if (near <= 0.01) return;
    if (t < 0.5 / 60 && !mine) {
      const left = Math.max(0, -t), m = this.meeting(s, left), b = this.toModel(m.x, m.z), y = Math.max(0.12, s.ball.y + s.ball.vy * left - 4.9 * left * left) / this.size;
      const dx = b.x - act.hands[0], dy = y - act.hands[1], dz = b.z - 0.08 - act.hands[2], far = Math.hypot(dx, dy, dz), k = far > 0.75 ? 0.75 / far : 1;
      this.leap.x = dx * k;
      this.leap.y = dy * k;
      this.leap.z = dz * k;
    }
    const { p } = this.pose;
    p[0] += this.leap.x * near;
    p[2] += this.leap.z * near;
    p[1] = Math.max(0.2, p[1] + this.leap.y * near * (act.kind === "dive" ? 1 : 0.6));
    this.skeleton.solve(this.pose);
    if (act.kind === "dive") this.liftOut();
    else for (const S of ["L", "R"] as const) {
      // On his feet: they stay on the grass.
      const f = this.skeleton.position(S === "L" ? B.footL : B.footR);
      if (f[1] < this.skeleton.ankle) this.skeleton.reach(this.pose, S, [f[0], this.skeleton.ankle, f[2]]);
    }
    const w = mine ? 0 : t < 0 ? smooth(-0.2, -0.02, t) : 1 - smooth(0.02, 0.16, t);
    if (w <= 0.01) return;
    const m = this.meeting(s, Math.max(0, -t)), b = this.toModel(m.x, m.z), y = s.ball.y / this.size;
    for (const S of ["L", "R"] as const) {
      const h = this.skeleton.position(S === "L" ? B.handL : B.handR), side = S === "L" ? 0.1 : -0.1;
      const v = [b.x + side - h[0], y - h[1], b.z - 0.08 - h[2]], far = Math.hypot(...v), k = (far > 0.6 ? 0.6 / far : 1) * w;
      this.skeleton.grasp(this.pose, S, [h[0] + v[0] * k, h[1] + v[1] * k, h[2] + v[2] * k]);
    }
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

/** Turns one bone of a pose about an axis of the bone it hangs from. */
function turn(p: Pose, bone: number, x: number, y: number, z: number, angle: number) {
  if (Math.abs(angle) < 1e-4) return;
  const r = [0, 0, 0, 1];
  mul(axisAngle(x, y, z, angle), 0, p.q, bone * 4, r, 0);
  p.q.set(r, bone * 4);
}

/** A bone's length and direction in the rest pose. */
const bone = (sk: Skeleton, b: number) => [sk.offset[b * 3], sk.offset[b * 3 + 1], sk.offset[b * 3 + 2]] as const;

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
/** The right arm straight up. */
const CARD = pose({ clavR: [0, 0, -0.35], armR: [-0.1, 0, -2.25], foreR: [-0.12, 0, -0.08] });
const RIGHT = new Float32Array(BONE_COUNT);
for (const b of [B.clavR, B.armR, B.foreR, B.handR]) RIGHT[b] = 1;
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
    thighL: [-0.34, 0, 0.12], calfL: [1.96, 0, 0], footL: [0.88, 0, 0], thighR: [-0.34, 0, -0.12], calfR: [1.96, 0, 0], footR: [0.88, 0, 0],
  },
  0.4,
);
