/**
 * Match "director" for the 3D view: moves 22 players and the ball and stages each match event
 * (goal, save, miss, penalty) as a short choreographed scene. It only ACTS OUT results that the
 * server already decided — it never changes them. Pure TypeScript (no rendering), so it can be
 * unit-tested; the renderer reads its state every frame.
 *
 * World: x along the length (−52.5 … 52.5, home attacks +x), z across (−34 … 34), metres.
 */

export type Side = "home" | "away";
export type Vec = { x: number; z: number };
export type Slot = { x: number; y: number }; // formation grid 0–100 (x across, y from own goal)

/** What kind of kick a player is making (the renderer picks the matching animation). */
export type KickKind = "pass" | "chip" | "shot" | "penalty" | "header" | "volley" | "keeper";

export type Agent = {
  side: Side;
  index: number; // 0–10 within the side (formation slot order)
  number: number;
  name: string;
  isKeeper: boolean;
  base: Vec; // formation spot with the ball at the centre spot
  pos: Vec;
  vel: Vec;
  facing: number; // radians around the vertical axis (turns smoothly)
  dive: number; // keeper dive: −1 left, 0 none, 1 right (to the keeper's right)
  celebrate: boolean;
  /** The goalscorer during a celebration (gets the knee slide). */
  star: boolean;
  /** Seconds left of a kicking action (wind-up + strike). */
  kick: number;
  kickKind: KickKind;
  /** Seconds from the start of the current kick / dive / catch until the ball is met. */
  contactIn: number;
  /** Seconds left of a sliding tackle. */
  tackle: number;
  /** Seconds left of a skill move (a spin past the defender). */
  skill: number;
  /** Seconds left on the ground after being tackled (falling, then getting up). */
  fall: number;
  /** Seconds left of a goalkeeper catch. */
  catching: number;
  /** Personal rhythm so 22 players never move in lock-step. */
  seed: number;
};

export type Ball = { pos: Vec; y: number; owner: number | null; flight: Flight | null; spin: number };
type Flight = {
  from: Vec; to: Vec; fromY: number; toY: number;
  /** Negative while the kicker winds up (the ball has not been struck yet). */
  t: number;
  dur: number; height: number;
  then: "receive" | "stop" | "net";
  /** Ground passes slow down as they roll; shots fly at full speed. */
  roll: boolean;
  /** A shot (trail, camera); passes and clearances are not. */
  shot?: boolean;
  /** Struck the moment the button was pressed, before the result is known: it slows near goal. */
  pending?: boolean;
};

export type HighlightKind = "goal" | "save" | "miss" | "blocked";
export type Highlight = { kind: HighlightKind; side: Side; scorer: string | null; penalty: boolean };

export type CameraMode = "broadcast" | "shot" | "celebrate" | "replay";
export type SoundCue = "kick" | "whistle" | "whistle-long" | "roar" | "groan" | "save" | "net";

export const PITCH = { halfLength: 52.5, halfWidth: 34, goalHalf: 3.66, goalHeight: 2.44, penaltySpot: 41.5 } as const;
/** Follow-through after the ball is struck (seconds). */
export const KICK_TIME = 0.32;
export const TACKLE_TIME = 0.7;
export const FALL_TIME = 1.9;
/** Wind-up before the ball leaves the foot (seconds). */
const WINDUP = { pass: 0.22, chip: 0.25, shot: 0.26, penalty: 0.45, header: 0, volley: 0, keeper: 0.3 } as const;
/** Slow-motion factor for replays. */
const REPLAY_SLOW = 2.4;
/** Ball heights for headers and volleys (real-size players, about 1.9 m). */
const AERIAL_Y = { header: 1.85, volley: 1.2 } as const;

const dirOf = (s: Side) => (s === "home" ? 1 : -1);
const other = (s: Side): Side => (s === "home" ? "away" : "home");
const len = (x: number, z: number) => Math.sqrt(x * x + z * z);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const dist = (a: Vec, b: Vec) => len(a.x - b.x, a.z - b.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Formation spot on the pitch (kick-off shape), mirrored for the away side. */
export function basePosition(slot: Slot, side: Side): Vec {
  const depth = slot.y / 100; // 0 = own goal … 1 = opponent goal
  const x = -PITCH.halfLength + 3 + depth * 49; // keeper ≈ −46.5, striker ≈ −8
  const z = ((slot.x - 50) / 50) * (PITCH.halfWidth - 6);
  return side === "home" ? { x, z } : { x: -x, z: -z };
}

/** Small seeded generator so a scene looks the same every time it is replayed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Target = { x: number; y: number; z: number };
type Snapshot = { agents: { pos: Vec; vel: Vec; facing: number }[]; ball: { pos: Vec; y: number; owner: number | null } };
type Aerial = "header" | "volley" | null;

type Phase =
  | { kind: "play" }
  | { kind: "scene"; h: Highlight; step: number; t: number; shooter: number; target: Target; replay: boolean; aerial: Aerial; snap: Snapshot | null; snapStep: number }
  | { kind: "celebrate"; h: Highlight; t: number; shooter: number; target: Target; aerial: Aerial; snap: Snapshot | null; snapStep: number }
  | { kind: "reset"; t: number; kickoff: Side; hold: boolean } // hold: part of a goal sequence (the clock waits)
  | {
      kind: "focus"; side: Side; carrier: number; mate: number; marker: number; t: number;
      penalty: boolean; defend: boolean; action: string | null; power: boolean;
    };

/**
 * A key moment waiting for the player's button (see Director.focus). `side` is the attacking side:
 * the home side for chances and penalties, the away side for a defending moment.
 */
export type Focus = { side: Side; player?: string; mate?: string; defender?: string; penalty: boolean; defend?: boolean; action?: string | null };

/** Scene timings (seconds of scene time). Kept short so the match flows. */
const T = { penaltyWalk: 1.0, touches: 0.4, sinkGoal: 0.45, sinkOther: 0.65, blocked: 0.8, celebrate: 2.2, celebrateEnd: 2.6, reset: 1.2 };

export class Director {
  agents: Agent[] = [];
  ball: Ball = { pos: { x: 0, z: 0 }, y: 0.11, owner: null, flight: null, spin: 0 };
  camera: CameraMode = "broadcast";
  /** Seconds since the last goal (drives confetti); large when none. */
  sinceGoal = 999;
  /** How many scenes have reached their outcome (the screen reveals each event only then — no spoilers). */
  outcomes = 0;
  /** True while a scene, celebration or replay is playing (the match clock waits). */
  busy = false;
  possession: Side = "home";
  /** Scene time, for off-the-ball rhythms. */
  time = 0;
  /** Playback rate of the action right now (below 1 during slow-motion replays); animations follow it. */
  timeScale = 1;
  /** The player a pass is travelling to (−1 when none). */
  receiver = -1;
  private phase: Phase = { kind: "play" };
  private passTimer = 1;
  /** After a restart the side with the ball keeps it for a moment, whatever the feed says. */
  private grace = 0;
  private steal: { agent: number; t: number } | null = null;
  private cues: SoundCue[] = [];
  private queue: Highlight[] = [];
  private r = rng(7);

  constructor(homeSlots: Slot[], awaySlots: Slot[], homeNames: string[], awayNames: string[]) {
    const make = (side: Side, slots: Slot[], names: string[]) =>
      slots.map((slot, i): Agent => {
        const base = basePosition(slot, side);
        return {
          side, index: i, number: i === 0 ? 1 : i + 1, name: names[i] ?? `Player ${i + 1}`, isKeeper: i === 0,
          base, pos: { ...base }, vel: { x: 0, z: 0 }, facing: side === "home" ? 0 : Math.PI, dive: 0, celebrate: false,
          star: false, kick: 0, kickKind: "pass", contactIn: 0, tackle: 0, skill: 0, fall: 0, catching: 0,
          seed: ((i + 1) * 2.399 + (side === "home" ? 0 : 1.3)) % (Math.PI * 2),
        };
      });
    this.agents = [...make("home", homeSlots, homeNames), ...make("away", awaySlots, awayNames)];
    this.kickoffShape("home");
  }

  /** Sound effects requested since the last call. */
  takeCues(): SoundCue[] {
    const c = this.cues;
    this.cues = [];
    return c;
  }

  /** Queue an event to act out (goal / save / miss…). */
  play(h: Highlight) {
    this.queue.push(h);
  }

  /**
   * A key moment is waiting for the player's button: cut to the attack. The player on the ball
   * drives at goal (or the penalty is set up) and keeps going until a button is pressed — nothing
   * is decided here. `commit` then acts the choice out at once; the result follows from the server.
   */
  focus(m: Focus) {
    if (this.phase.kind === "focus") return;
    const d = dirOf(m.side);
    const gx = d * PITCH.halfLength;
    const attackers = this.team(m.side).filter((a) => !a.isKeeper);
    const defenders = this.team(other(m.side)).filter((a) => !a.isKeeper);
    const byDepth = [...attackers].sort((p, q) => q.base.x * d - p.base.x * d);
    const carrier = attackers.find((a) => a.name === m.player) ?? byDepth[0];
    const mate = attackers.find((a) => a.name === m.mate && a !== carrier) ?? byDepth.find((a) => a !== carrier) ?? carrier;
    const keeper = this.team(other(m.side)).find((a) => a.isKeeper)!;
    for (const a of this.agents) this.resetActions(a);
    const side = Math.sign(carrier.base.z) || 1;
    if (m.penalty) {
      const spot = gx - d * (PITCH.halfLength - PITCH.penaltySpot);
      for (const a of this.agents) {
        if (a === carrier || a === keeper) continue;
        a.pos = { x: gx - d * (19 + (a.index % 4) * 2), z: ((a.index % 6) - 2.5) * 5 + (a.side === m.side ? 1.5 : -1.5) };
        a.vel = { x: 0, z: 0 };
      }
      carrier.pos = { x: spot - d * 1.6, z: -0.3 * d };
      carrier.facing = d > 0 ? 0 : Math.PI;
      keeper.pos = { x: gx - d * 0.4, z: 0 };
      this.ball = { pos: { x: spot, z: 0 }, y: 0.11, owner: null, flight: null, spin: 0 };
      this.cues.push("whistle");
    } else {
      // Cut to the attack: the carrier 28 m out, a defender coming across, the team-mate making a run.
      carrier.pos = { x: gx - d * 28, z: clamp(carrier.base.z * 0.6, -14, 14) };
      carrier.facing = d > 0 ? 0 : Math.PI;
      mate.pos = { x: gx - d * 24, z: -side * 9 };
      for (const a of this.agents) {
        if (a === carrier || a === mate) continue;
        const t = a.side === m.side ? this.sceneShape(a, m.side) : { x: gx - d * (6 + (a.index % 5) * 3), z: a.base.z * 0.45 };
        a.pos = { ...t };
        a.vel = { x: 0, z: 0 };
      }
      keeper.pos = { x: gx - d * 1.5, z: 0 };
      this.ball = { pos: { x: carrier.pos.x + d * 0.5, z: carrier.pos.z }, y: 0.11, owner: this.agents.indexOf(carrier), flight: null, spin: 0 };
    }
    // The defender in the duel: named (our player, when defending) or the nearest one.
    const marker = (m.defender ? defenders.find((a) => a.name === m.defender) : undefined) ?? this.nearest(defenders, carrier.pos)!;
    if (!m.penalty) marker.pos = { x: carrier.pos.x + d * 6, z: carrier.pos.z * 0.9 };
    this.phase = {
      kind: "focus", side: m.side, carrier: this.agents.indexOf(carrier), mate: this.agents.indexOf(mate), marker: this.agents.indexOf(marker),
      t: 0, penalty: m.penalty, defend: Boolean(m.defend), action: null, power: false,
    };
    this.possession = m.side;
    this.steal = null;
    this.camera = "shot";
  }

  /**
   * The button was pressed: act it out NOW (the server's result arrives a moment later and the
   * scene carries on from here). Shots fly towards goal and slow down near it until the result
   * says goal, save or miss.
   *  chance:  shoot · power · pass · dribble · late (too slow)   penalty: left · centre · right
   *  defend:  tackle · jockey
   */
  commit(action: string, power = false) {
    const ph = this.phase;
    if (ph.kind !== "focus" || ph.action) return;
    ph.action = action;
    ph.power = power || action === "power";
    const d = dirOf(ph.side);
    const gx = d * PITCH.halfLength;
    const carrier = this.agents[ph.carrier], mate = this.agents[ph.mate], marker = this.agents[ph.marker];
    const shootAt = (z: number) => {
      const windup = 0.12;
      if (ph.penalty) carrier.pos = { x: this.ball.pos.x - d * 0.55, z: this.ball.pos.z - 0.2 * d }; // step up to the ball
      carrier.facing = Math.atan2(-(z - this.ball.pos.z), gx - this.ball.pos.x);
      carrier.kick = windup + KICK_TIME;
      carrier.kickKind = ph.penalty ? "penalty" : "shot";
      carrier.contactIn = windup;
      this.ball.owner = null;
      this.ball.flight = {
        from: { ...this.ball.pos }, to: { x: gx - d * 0.6, z }, fromY: 0.11, toY: 1.0, t: -windup, dur: 2.6,
        height: 0.25, then: "stop", roll: false, shot: true, pending: true,
      };
      this.cues.push("kick");
    };
    switch (action) {
      case "shoot":
      case "power":
        shootAt(clamp(this.ball.pos.z * 0.15, -1.5, 1.5));
        break;
      case "left":
      case "centre":
      case "right":
        // Shooter's left/right (facing the goal): for the home side, right is +z.
        shootAt(action === "centre" ? 0 : (action === "right" ? 1 : -1) * d * 2.6);
        break;
      case "pass":
        if (this.ball.owner === ph.carrier) this.pass(mate, 0.6 + dist(mate.pos, carrier.pos) / 26, 0.05, true, "pass");
        break;
      case "dribble":
        carrier.skill = 0.8; // a spin past him…
        marker.tackle = TACKLE_TIME; // …as he dives in
        marker.vel = { x: (carrier.pos.x - marker.pos.x) * 3, z: (carrier.pos.z - marker.pos.z) * 3 };
        break;
      case "late":
        // Too slow: the defender gets there first.
        marker.tackle = TACKLE_TIME;
        this.ball.owner = ph.marker;
        this.cues.push("kick");
        break;
      case "tackle": {
        // Our defender slides in at the ball right away.
        const to = this.ball.pos;
        const k = 9 / Math.max(0.5, dist(to, marker.pos));
        marker.vel = { x: (to.x - marker.pos.x) * k, z: (to.z - marker.pos.z) * k };
        marker.facing = Math.atan2(-(to.z - marker.pos.z), to.x - marker.pos.x);
        marker.tackle = TACKLE_TIME;
        break;
      }
      // "jockey": the defender backs off and stays goal-side (focusStep).
    }
  }

  /** The key moment ended without a scene to play (nothing to act out): back to open play. */
  release() {
    if (this.phase.kind !== "focus" || this.queue.length) return;
    this.phase = { kind: "play" };
    this.camera = "broadcast";
    this.grace = 1.5;
  }

  get inFocus() {
    return this.phase.kind === "focus";
  }

  /** Back to kick-off shape (start of a half). */
  kickoff(side: Side) {
    this.phase = { kind: "reset", t: 0, kickoff: side, hold: false };
    this.cues.push("whistle");
  }

  /** The player on the ball (for the name tag). */
  carrier(): Agent | null {
    return this.ball.owner === null ? null : this.agents[this.ball.owner];
  }

  /** True while the ball is flying fast (shots): the renderer draws a trail. */
  get ballFast() {
    const f = this.ball.flight;
    return Boolean(f && f.t >= 0 && f.shot);
  }

  /** Seconds until the ball in flight reaches its target (Infinity when none). */
  get arrivalIn() {
    const f = this.ball.flight;
    return f ? f.dur - f.t : Infinity;
  }

  private team(side: Side) {
    return this.agents.filter((a) => a.side === side);
  }

  private nearest(list: Agent[], p: Vec) {
    let best: Agent | null = null, bd = Infinity;
    for (const a of list) {
      const d = dist(a.pos, p);
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  private resetActions(a: Agent) {
    a.dive = 0;
    a.celebrate = false;
    a.star = false;
    a.kick = 0;
    a.tackle = 0;
    a.fall = 0;
    a.catching = 0;
    a.skill = 0;
  }

  private kickoffShape(side: Side) {
    for (const a of this.agents) {
      const half = a.side === "home" ? Math.min(a.base.x, -1.5) : Math.max(a.base.x, 1.5);
      a.pos = { x: half, z: a.base.z };
      a.vel = { x: 0, z: 0 };
      a.facing = a.side === "home" ? 0 : Math.PI;
      this.resetActions(a);
    }
    const taker = this.team(side).filter((a) => !a.isKeeper).sort((p, q) => Math.abs(p.pos.x) - Math.abs(q.pos.x))[0];
    taker.pos = { x: -dirOf(side) * 0.8, z: 0 };
    this.ball = { pos: { x: 0, z: 0 }, y: 0.11, owner: this.agents.indexOf(taker), flight: null, spin: 0 };
    this.possession = side;
    this.passTimer = 0.5;
    this.grace = 2.5;
    this.steal = null;
  }

  /** Advance the simulation by `dt` seconds (already scaled for playback speed). */
  step(dtIn: number, possession: Side) {
    this.sinceGoal += dtIn;
    this.timeScale = this.phase.kind === "scene" && this.phase.replay ? 1 / REPLAY_SLOW : 1;
    const dt = dtIn * this.timeScale;
    this.time += dt;
    this.grace -= dt;
    for (const a of this.agents) {
      a.kick = Math.max(0, a.kick - dt);
      a.tackle = Math.max(0, a.tackle - dt);
      a.fall = Math.max(0, a.fall - dt);
      a.catching = Math.max(0, a.catching - dt);
      a.skill = Math.max(0, a.skill - dt);
    }
    if ((this.phase.kind === "play" || this.phase.kind === "focus") && this.queue.length) this.startScene(this.queue.shift()!);
    this.busy = this.isBusy();
    if (this.phase.kind === "play" && this.grace <= 0) this.possession = possession;

    switch (this.phase.kind) {
      case "play":
        this.ambient(dt);
        break;
      case "scene":
        this.scene(dt, this.phase);
        break;
      case "celebrate":
        this.celebrateStep(dt, this.phase);
        break;
      case "focus":
        this.focusStep(dt, this.phase);
        break;
      case "reset":
        this.phase.t += dt;
        this.moveAll(dt, (a) => {
          const half = a.side === "home" ? Math.min(a.base.x, -1.5) : Math.max(a.base.x, 1.5);
          return { x: half, z: a.base.z };
        }, 1.4);
        if (this.phase.t > T.reset) {
          this.kickoffShape(this.phase.kickoff);
          this.phase = { kind: "play" };
          this.camera = "broadcast";
        }
        break;
    }
    this.moveBall(dt);
    this.sanitize();
    this.busy = this.isBusy();
  }

  /**
   * The match clock waits while something is being acted out. The walk back to positions at
   * half-time is only scenery (it must not hide the half-time team talk); after a goal it is part
   * of the goal sequence.
   */
  private isBusy() {
    const ph = this.phase;
    return this.queue.length > 0 || ph.kind === "scene" || ph.kind === "celebrate" || (ph.kind === "reset" && ph.hold);
  }

  /** Safety net: a bad number must never send a player, the ball or the camera off into the void. */
  private sanitize() {
    for (const a of this.agents) {
      if (!Number.isFinite(a.pos.x) || !Number.isFinite(a.pos.z)) a.pos = { ...a.base };
      if (!Number.isFinite(a.vel.x) || !Number.isFinite(a.vel.z)) a.vel = { x: 0, z: 0 };
      if (!Number.isFinite(a.facing)) a.facing = a.side === "home" ? 0 : Math.PI;
    }
    const b = this.ball;
    if (!Number.isFinite(b.pos.x) || !Number.isFinite(b.pos.z) || !Number.isFinite(b.y)) {
      b.flight = null;
      b.y = 0.11;
      b.pos = b.owner !== null ? { ...this.agents[b.owner].pos } : { x: 0, z: 0 };
    }
  }

  /* ----------------------------------------------------------- open play */

  /** Where a player wants to be off the ball: the team shape slides with the ball, attackers make runs. */
  private shapeTarget(a: Agent): Vec {
    const d = dirOf(a.side);
    const attacking = a.side === this.possession;
    const bx = this.ball.pos.x, bz = this.ball.pos.z;
    if (a.isKeeper) {
      const gx = -d * (PITCH.halfLength - 1.5);
      return { x: gx + d * clamp(Math.abs(bx - gx) * 0.07, 0, 5), z: clamp(bz * 0.22, -3, 3) };
    }
    const depth = (a.base.x * d + PITCH.halfLength) / 50; // 0.1 defender … 0.9 striker
    const shift = bx * 0.6 + (attacking ? 9 : -4) * d;
    let x = a.base.x + shift;
    let z = a.base.z + (bz - a.base.z) * (attacking ? 0.12 : 0.32); // defenders squeeze towards the ball
    if (attacking) {
      // Runs: forwards and wide players surge forward and check back in waves; full-backs overlap.
      const wave = Math.sin(this.time * 0.9 + a.seed * 3);
      x += d * (depth > 0.55 ? 5 + 6 * wave : depth < 0.3 ? 2 + 3 * Math.max(0, wave) : 3 * wave);
      z += Math.sin(this.time * 0.6 + a.seed * 5) * (depth > 0.55 ? 4 : 2);
    } else {
      // Defending: hold a compact line goal-side of the ball.
      x = Math.min(x * d, bx * d - 2 - (1 - depth) * 12) * d;
      z += Math.sin(this.time * 0.5 + a.seed) * 1.2;
    }
    return { x: clamp(x, -PITCH.halfLength + 4, PITCH.halfLength - 4), z: clamp(z, -PITCH.halfWidth + 2, PITCH.halfWidth - 2) };
  }

  private ambient(dt: number) {
    const owner = this.carrier();
    const team = this.team(this.possession).filter((a) => !a.isKeeper && a.fall === 0);

    // Winning the ball back: the nearest opponent closes down and tackles.
    if (!this.ball.flight && owner && owner.side !== this.possession) {
      if (!this.steal && team.length) this.steal = { agent: this.agents.indexOf(this.nearest(team, this.ball.pos)!), t: 0 };
    } else if (!this.ball.flight && !owner) {
      // Loose ball: the nearest player of the side in possession collects it.
      const n = this.nearest(team, this.ball.pos);
      if (n && dist(n.pos, this.ball.pos) < 0.8) this.ball.owner = this.agents.indexOf(n);
    } else {
      this.steal = null;
    }

    const carrier = this.carrier();
    const stealer = this.steal ? this.agents[this.steal.agent] : null;
    const opponents = carrier ? this.team(other(carrier.side)).filter((a) => !a.isKeeper) : [];
    const presser = carrier && !stealer ? this.nearest(opponents, carrier.pos) : null;
    const loose = !carrier && !this.ball.flight ? this.nearest(team, this.ball.pos) : null;
    const receiver = this.ball.flight && this.receiver >= 0 ? this.agents[this.receiver] : null;

    this.moveAll(dt, (a) => {
      if (a === stealer) return this.ball.pos;
      if (a === loose) return this.ball.pos;
      if (a === receiver && this.ball.flight) return this.ball.flight.to; // move to meet the pass
      if (carrier && a === carrier && !a.isKeeper) {
        // Dribble towards goal, weaving away from the nearest opponent; stay out of the box in open play.
        const d = dirOf(a.side);
        const threat = this.nearest(opponents, a.pos);
        let dz = Math.sin(this.time * 1.7 + a.seed) * 2.5;
        if (threat && dist(threat.pos, a.pos) < 7) dz += Math.sign(a.pos.z - threat.pos.z || 1) * 4;
        return { x: clamp(a.pos.x + d * 5, -PITCH.halfLength + 19, PITCH.halfLength - 19), z: clamp(a.pos.z + dz, -PITCH.halfWidth + 3, PITCH.halfWidth - 3) };
      }
      if (a === presser) return { x: carrier!.pos.x - dirOf(carrier!.side) * 2.2, z: carrier!.pos.z };
      return this.shapeTarget(a);
    }, 1, (a) => (a === stealer ? 1.45 : a === carrier ? 0.82 : a === receiver ? 1.1 : 1));

    if (this.steal && stealer && carrier) {
      this.steal.t += dt;
      const gap = dist(stealer.pos, this.ball.pos);
      if (gap < 0.9) {
        // Tackle won: a slide when coming in fast (sometimes taking the man down), otherwise a nip in.
        const slide = (Math.hypot(stealer.vel.x, stealer.vel.z) > 6 || this.steal.t > 1.1) && this.r() < 0.55;
        if (slide) {
          stealer.tackle = TACKLE_TIME;
          if (this.r() < 0.35) carrier.fall = FALL_TIME;
        }
        carrier.vel.x *= 0.2;
        carrier.vel.z *= 0.2;
        this.ball.owner = this.steal.agent;
        this.cues.push("kick");
        this.steal = null;
        this.passTimer = 0.9 + this.r() * 0.6;
      } else if (this.steal.t > 2.2) {
        // Couldn't catch them: the pass gets intercepted instead.
        this.pass(stealer, 0.7);
        this.steal = null;
      }
    }

    // Keep the passes flowing (not while someone is going in for the tackle).
    const c = this.carrier();
    if (c && !this.ball.flight && !this.steal && c.fall === 0 && (this.passTimer -= dt) <= 0) {
      const d = dirOf(c.side);
      const mates = this.team(c.side).filter((a) => a !== c && !a.isKeeper && a.fall === 0);
      const foes = this.team(other(c.side));
      // Score each option: forward is good, being free of markers is good, very long is risky.
      let best: Agent | null = null, bestScore = -Infinity;
      for (const m of mates) {
        const range = dist(m.pos, c.pos);
        if (range < 6 || range > 38) continue;
        if ((m.pos.x - c.pos.x) * d < -10) continue; // no long balls back towards our own goal
        const marker = this.nearest(foes, m.pos)!;
        const free = Math.min(8, dist(marker.pos, m.pos));
        const score = (m.pos.x - c.pos.x) * d * 0.35 + free * 0.9 - range * 0.08 + this.r() * 3;
        if (score > bestScore) { bestScore = score; best = m; }
      }
      const pick = best ?? mates[Math.floor(this.r() * mates.length)];
      if (pick) {
        const range = dist(pick.pos, c.pos);
        const lofted = range > 26 && (c.isKeeper || this.r() < 0.6);
        this.pass(pick, lofted ? (c.isKeeper ? 1.4 : 0.9) + range / 40 : 0.35 + range / 22, lofted ? 2.2 : 0.05, !lofted, c.isKeeper && lofted ? "keeper" : lofted ? "chip" : "pass");
      }
      this.passTimer = (c.isKeeper ? 0.6 : 0.9) + this.r() * 1.3;
    }
  }

  /* -------------------------------------------------------------- scenes */

  /** Waiting for (or acting out) the player's button: the carrier drives on, jinks, the defence reacts. */
  private focusStep(dt: number, ph: Extract<Phase, { kind: "focus" }>) {
    ph.t += dt;
    const d = dirOf(ph.side);
    const gx = d * PITCH.halfLength;
    const carrier = this.agents[ph.carrier], mate = this.agents[ph.mate], marker = this.agents[ph.marker];
    const keeper = this.team(other(ph.side)).find((a) => a.isKeeper)!;
    if (ph.penalty) {
      // The taker waits behind the ball; the keeper bounces on the line.
      this.moveAll(dt, (a) => (a === keeper ? { x: gx - d * 0.4, z: ph.action ? keeper.pos.z : Math.sin(ph.t * 2.2) * 0.7 } : a.pos), 0.6);
      if (!ph.action) carrier.facing = d > 0 ? 0 : Math.PI;
      return;
    }
    const edge = { x: gx - d * 18, z: carrier.base.z * 0.35 };
    const dribbling = ph.action === "dribble";
    this.moveAll(dt, (a) => {
      if (a === carrier) {
        if (dribbling) return { x: marker.pos.x + d * 4, z: marker.pos.z + (carrier.pos.z >= marker.pos.z ? 2.5 : -2.5) }; // round him
        if (ph.action === "late") return carrier.pos;
        // Drive to the edge of the box, then jink left and right, waiting for the call.
        const there = Math.abs(carrier.pos.x - edge.x) < 2;
        return there ? { x: edge.x + d * Math.sin(ph.t * 1.3), z: edge.z + Math.sin(ph.t * 2.1) * 2.2 } : edge;
      }
      if (a === mate) return { x: gx - d * 13, z: -Math.sign(edge.z || 1) * 7 + Math.sin(ph.t * 1.1) * 2 };
      if (a === marker) {
        if (ph.action === "jockey") return { x: carrier.pos.x + d * 3.5, z: carrier.pos.z * 0.8 }; // goal-side, on his feet
        return { x: carrier.pos.x + d * 2.4, z: carrier.pos.z * 0.9 };
      }
      if (a === keeper) return { x: gx - d * 1.6, z: clamp(this.ball.pos.z * 0.2, -2, 2) };
      return a.side === ph.side ? this.sceneShape(a, ph.side) : { x: gx - d * (7 + (a.index % 5) * 3), z: a.base.z * 0.45 + carrier.pos.z * 0.2 };
    }, 1, (a) => (a === carrier ? (dribbling ? 1.3 : 0.55) : a === marker ? 0.6 : 0.8));
  }

  private startScene(h: Highlight) {
    const focus = this.phase.kind === "focus" ? this.phase : null;
    const fromFocus = Boolean(focus);
    const d = dirOf(h.side);
    const attackers = this.team(h.side).filter((a) => !a.isKeeper);
    const named = h.scorer ? attackers.find((a) => a.name === h.scorer) : undefined;
    const shooter = named ?? [...attackers].sort((p, q) => q.base.x * d - p.base.x * d)[0];
    const r = rng(Math.floor((shooter.base.z + 100) * 1000) ^ this.agents.indexOf(shooter));
    const gx = d * PITCH.halfLength;
    const corner = r() < 0.5 ? -1 : 1;
    const target =
      h.kind === "goal"
        ? { x: gx + d * 0.6, y: 0.3 + r() * 1.7, z: corner * (1.2 + r() * 2.1) }
        : h.kind === "save"
          ? { x: gx - d * 0.9, y: 0.4 + r() * 1.3, z: corner * (0.5 + r() * 2.1) }
          : h.kind === "miss"
            ? { x: gx + d * 3, y: r() < 0.4 ? 3.4 : 0.6, z: corner * (4.6 + r() * 3) }
            : { x: gx - d * 14, y: 0.1, z: corner * 4 };
    // Some chances come from crosses and are headed in (or at goal).
    const roll = r();
    // (Not when the player just made the call on the ball — then the move goes as they chose.)
    const aerial: Aerial = h.penalty || h.kind === "blocked" || fromFocus ? null : roll < 0.33 ? "header" : null;
    this.phase = { kind: "scene", h, step: 0, t: 0, shooter: this.agents.indexOf(shooter), target, replay: false, aerial, snap: null, snapStep: 2 };
    this.possession = h.side;
    this.steal = null;
    this.busy = true;
    if (focus?.action) this.carryOn(focus, this.phase, h, shooter);
  }

  /**
   * The result arrived for a move the player already started: carry it on instead of restarting.
   * A shot in flight is steered to its outcome; a lost ball goes to the defender.
   */
  private carryOn(focus: Extract<Phase, { kind: "focus" }>, ph: Extract<Phase, { kind: "scene" }>, h: Highlight, shooter: Agent) {
    const marker = this.agents[focus.marker];
    const keeper = this.team(other(h.side)).find((a) => a.isKeeper)!;
    const f = this.ball.flight;
    if (h.kind === "blocked") {
      // Intercepted / tackled / too slow: the defender comes away with it.
      if (f && !f.shot) {
        f.to = { ...marker.pos };
        this.receiver = focus.marker;
      } else {
        if (f) this.ball.flight = null;
        marker.tackle = Math.max(marker.tackle, 0.4);
        this.ball.owner = focus.marker;
      }
      this.cues.push("groan");
      this.outcomes++;
      ph.step = 5;
      ph.t = 0;
      return;
    }
    if (f?.pending) {
      // The shot is already on its way: steer it to the result (keep the corner the player chose).
      const side = Math.sign(f.to.z) || Math.sign(ph.target.z) || 1;
      ph.target.z = side * Math.abs(ph.target.z);
      const from = { ...this.ball.pos };
      const speed = focus.power ? 34 : 26;
      const dur = Math.max(0.18, dist(from, ph.target) / speed);
      this.ball.flight = {
        from, to: { x: ph.target.x, z: ph.target.z }, fromY: this.ball.y, toY: ph.target.y, t: 0, dur,
        height: 0.2, then: h.kind === "goal" ? "net" : "stop", roll: false, shot: true,
      };
      const kSide = Math.sign(ph.target.z - keeper.pos.z) || 1;
      const d = dirOf(h.side);
      if (h.kind === "save" && Math.abs(ph.target.z - keeper.pos.z) < 1.3 && ph.target.y < 1.8) {
        keeper.catching = dur + 0.8;
      } else {
        keeper.dive = h.kind === "save" ? kSide * -d : h.kind === "goal" ? -kSide * -d : 0;
      }
      keeper.contactIn = dur;
      ph.snap = null; // replays start from the strike
      ph.step = 3;
      ph.t = 0;
      return;
    }
    // A pass on its way to the scorer, or a dribble that got through: the scene takes it from here.
    void shooter;
  }

  private snapshot(): Snapshot {
    return {
      agents: this.agents.map((a) => ({ pos: { ...a.pos }, vel: { ...a.vel }, facing: a.facing })),
      ball: { pos: { ...this.ball.pos }, y: this.ball.y, owner: this.ball.owner },
    };
  }

  private restore(s: Snapshot) {
    s.agents.forEach((v, i) => {
      const a = this.agents[i];
      a.pos = { ...v.pos };
      a.vel = { ...v.vel };
      a.facing = v.facing;
      this.resetActions(a);
    });
    this.ball = { pos: { ...s.ball.pos }, y: s.ball.y, owner: s.ball.owner, flight: null, spin: 0 };
  }

  private scene(dt: number, ph: Extract<Phase, { kind: "scene" }>) {
    ph.t += dt;
    const h = ph.h;
    const d = dirOf(h.side);
    const shooter = this.agents[ph.shooter];
    const keeper = this.team(other(h.side)).find((a) => a.isKeeper)!;
    const gx = d * PITCH.halfLength;
    const spot = h.penalty
      ? { x: gx - d * (PITCH.halfLength - PITCH.penaltySpot), z: 0 }
      : { x: gx - d * (ph.aerial ? 9 : 17), z: clamp(shooter.base.z * (ph.aerial ? 0.25 : 0.5), -12, 12) };
    const camera = (c: CameraMode) => {
      if (!ph.replay) this.camera = c;
    };

    if (ph.step === 0) {
      // Build-up: everyone surges forward; a through ball (or a cross) into the shooter's run.
      camera("broadcast");
      if (h.penalty) {
        this.moveAll(dt, (a) => (a === shooter ? spot : a === keeper ? { x: gx - d * 0.4, z: 0 } : { x: gx - d * (19 + (a.index % 4) * 2), z: ((a.index % 6) - 2.5) * 5 }), 1.6);
        if (ph.t > T.penaltyWalk) {
          shooter.pos = { x: spot.x - d * 1.2, z: 0 };
          shooter.vel = { x: 0, z: 0 };
          shooter.facing = d > 0 ? 0 : Math.PI;
          keeper.pos = { x: gx - d * 0.4, z: 0 };
          this.ball = { ...this.ball, pos: { x: spot.x, z: 0 }, y: 0.11, owner: ph.shooter, flight: null };
          ph.step = 2;
          ph.t = 0;
          this.cues.push("whistle");
        }
        return;
      }
      this.moveAll(dt, (a) => (a === shooter ? spot : a === keeper ? { x: gx - d * 1.2, z: 0 } : this.sceneShape(a, h.side)), 1.4);
      if (ph.t > 0.2 && this.ball.owner !== ph.shooter && !this.ball.flight) {
        if (ph.aerial) {
          if (!ph.replay) {
            ph.snap = this.snapshot();
            ph.snapStep = 0;
          }
          this.pass(shooter, 1.05, 2.2, false, "chip", AERIAL_Y[ph.aerial]);
        } else {
          this.pass(shooter, 0.85, 0.6, true);
        }
      }
      // A header or volley: the shooter launches into it just before the cross arrives…
      if (ph.aerial && this.ball.flight && this.receiver === ph.shooter && shooter.kick === 0 && this.arrivalIn < 0.4) {
        shooter.kick = this.arrivalIn + KICK_TIME;
        shooter.kickKind = ph.aerial;
        shooter.contactIn = this.arrivalIn;
        shooter.facing = Math.atan2(-(ph.target.z - shooter.pos.z), ph.target.x - shooter.pos.x);
      }
      if (this.ball.owner === ph.shooter) {
        if (ph.aerial) {
          // …and meets it in the air.
          camera("shot");
          this.strike(ph, shooter, keeper);
          return;
        }
        // Only shoot from shooting range: carry the ball to the spot first.
        if (dist(shooter.pos, spot) < 4 || ph.t > 6) {
          ph.step = 1;
          ph.t = 0;
        }
      }
      return;
    }
    if (ph.step === 1) {
      // A touch towards goal, the camera tightens.
      camera("shot");
      this.moveAll(dt, (a) => (a === shooter ? { x: shooter.pos.x + d * 3, z: shooter.pos.z * 0.9 } : a === keeper ? { x: gx - d * 1.4, z: shooter.pos.z * 0.15 } : this.sceneShape(a, h.side)), 1.15);
      if (ph.t > T.touches) {
        ph.step = 2;
        ph.t = 0;
      }
      return;
    }
    if (ph.step === 2) {
      camera("shot");
      if (!ph.replay) {
        ph.snap = this.snapshot();
        ph.snapStep = 2;
      }
      this.strike(ph, shooter, keeper);
      return;
    }
    if (ph.step === 3) {
      // Ball in the air; the keeper flies across (or gets behind it).
      if (h.kind === "save" || h.kind === "goal") {
        const reach = h.kind === "save" ? ph.target.z : -ph.target.z * 0.7;
        if (!this.ball.flight || this.ball.flight.t >= 0) keeper.pos.z += (reach - keeper.pos.z) * Math.min(1, dt * 7);
      }
      this.moveAll(dt, (a) => (a === keeper ? keeper.pos : a === shooter ? shooter.pos : this.sceneShape(a, h.side)), 0.8);
      if (!this.ball.flight) {
        if (h.kind === "goal") {
          this.cues.push("net", "roar");
          if (!ph.replay) this.sinceGoal = 0;
        } else if (h.kind === "save") {
          this.ball.owner = this.agents.indexOf(keeper);
          this.cues.push("save");
        } else {
          this.cues.push("groan");
        }
        if (!ph.replay) this.outcomes++;
        ph.step = 4;
        ph.t = 0;
      }
      return;
    }
    if (ph.step === 5) {
      // Blocked: the defender comes away with it.
      this.moveAll(dt, (a) => this.shapeTarget(a), 0.9);
      this.end(ph, T.blocked);
      return;
    }
    // step 4: the moment sinks in
    if (ph.t > (h.kind === "goal" ? T.sinkGoal : T.sinkOther)) {
      if (h.kind === "goal") {
        if (!ph.replay) {
          this.phase = { kind: "celebrate", h, t: 0, shooter: ph.shooter, target: ph.target, aerial: ph.aerial, snap: ph.snap, snapStep: ph.snapStep };
          return;
        }
        // After the replay: back to the centre circle.
        keeper.dive = 0;
        this.camera = "broadcast";
        this.phase = { kind: "reset", t: 0, kickoff: other(h.side), hold: true };
        return;
      }
      keeper.dive = 0;
      this.end(ph, 0);
    }
  }

  /** The shot itself: wind-up, the ball leaves the foot (or head), the keeper reacts. */
  private strike(ph: Extract<Phase, { kind: "scene" }>, shooter: Agent, keeper: Agent) {
    const h = ph.h;
    const d = dirOf(h.side);
    shooter.facing = Math.atan2(-(ph.target.z - shooter.pos.z), ph.target.x - shooter.pos.x);
    if (h.kind === "blocked") {
      const defender = this.nearest(this.team(other(h.side)).filter((a) => !a.isKeeper), shooter.pos)!;
      defender.tackle = TACKLE_TIME;
      shooter.fall = FALL_TIME;
      this.pass(defender, 0.45, 0.3);
      this.cues.push("groan");
      this.outcomes++;
      ph.step = 5;
      ph.t = 0;
      return;
    }
    const kind: KickKind = ph.aerial ?? (h.penalty ? "penalty" : "shot");
    const windup = WINDUP[kind];
    if (!ph.aerial) {
      shooter.kick = windup + KICK_TIME;
      shooter.kickKind = kind;
      shooter.contactIn = windup;
    }
    const dur = h.penalty ? 0.42 : ph.aerial ? 0.5 : 0.55;
    this.cues.push("kick");
    this.ball.owner = null;
    this.ball.flight = {
      from: { ...this.ball.pos }, to: { x: ph.target.x, z: ph.target.z }, fromY: this.ball.y, toY: ph.target.y,
      t: -windup, dur, height: ph.aerial ? 0.2 : ph.target.y > 2 ? 1.5 : 0.5,
      then: h.kind === "goal" ? "net" : "stop", roll: false, shot: true,
    };
    // The keeper reads it (save) or guesses wrong (goal); shots straight at him are caught.
    const side = Math.sign(ph.target.z - keeper.pos.z) || 1;
    if (h.kind === "save" && Math.abs(ph.target.z - keeper.pos.z) < 1.3 && ph.target.y < 1.8) {
      keeper.dive = 0;
      keeper.catching = windup + dur + 0.8;
    } else {
      keeper.dive = h.kind === "save" ? side * -d : h.kind === "goal" ? -side * -d : 0;
    }
    keeper.contactIn = windup + dur;
    ph.step = 3;
    ph.t = 0;
  }

  private end(ph: Extract<Phase, { kind: "scene" }>, after: number) {
    if (ph.t < after) return;
    for (const a of this.agents) a.dive = 0;
    const defending = other(ph.h.side);
    if (ph.h.kind === "save" || ph.h.kind === "miss") {
      // The keeper has it (a save) or restarts with a goal kick (a miss).
      const keeper = this.team(defending).find((a) => a.isKeeper)!;
      keeper.pos = { x: -dirOf(defending) * (PITCH.halfLength - 5), z: 0 };
      keeper.catching = 0;
      this.ball = { pos: { ...keeper.pos }, y: 0.11, owner: this.agents.indexOf(keeper), flight: null, spin: 0 };
      this.passTimer = 0.7;
    }
    this.phase = { kind: "play" };
    this.camera = "broadcast";
    this.possession = defending;
    this.grace = 2;
    this.steal = null;
  }

  private celebrateStep(dt: number, ph: Extract<Phase, { kind: "celebrate" }>) {
    ph.t += dt;
    this.camera = "celebrate";
    const d = dirOf(ph.h.side);
    const flag = { x: d * (PITCH.halfLength - 4), z: (ph.target.z >= 0 ? 1 : -1) * (PITCH.halfWidth - 5) };
    const scorer = this.agents[ph.shooter];
    for (const a of this.agents) {
      a.celebrate = a.side === ph.h.side && ph.t < T.celebrate;
      a.star = a === scorer && ph.t > 0.9 && ph.t < T.celebrate;
    }
    this.moveAll(dt, (a) => {
      if (a === scorer) return flag;
      if (a.side === ph.h.side && !a.isKeeper) {
        // Team-mates chase the scorer to the corner flag and pile around them.
        const ring = (a.index / 10) * Math.PI * 2;
        return { x: scorer.pos.x - d * (1.5 + Math.cos(ring) * 1.4), z: scorer.pos.z + Math.sin(ring) * 2 - Math.sign(flag.z) * 0.5 };
      }
      return this.shapeTarget(a);
    }, 1.5);
    if (ph.t > T.celebrateEnd) {
      // Slow-motion replay: everyone back where they were, the move again.
      this.camera = "replay";
      if (ph.snap) this.restore(ph.snap);
      else for (const a of this.agents) this.resetActions(a);
      const step = ph.snap ? ph.snapStep : 2;
      this.phase = { kind: "scene", h: ph.h, step, t: step === 0 ? 0.2 : 0, shooter: ph.shooter, target: ph.target, replay: true, aerial: ph.aerial, snap: ph.snap, snapStep: ph.snapStep };
    }
  }

  private sceneShape(a: Agent, attacking: Side): Vec {
    const d = dirOf(a.side);
    const push = a.side === attacking ? 22 : 12;
    return {
      x: clamp(a.base.x + d * push * (a.side === attacking ? 1 : -0.3) + (attacking === "home" ? 8 : -8), -PITCH.halfLength + 3, PITCH.halfLength - 3),
      z: a.base.z * 0.75 + Math.sin(this.time * 0.8 + a.seed) * 1.5,
    };
  }

  /* ------------------------------------------------------------- physics */

  /**
   * Steering: each player accelerates towards their target (arriving gently), keeps a little
   * space from everyone else and turns smoothly. Runners face where they run; defenders jogging
   * into position keep their eyes on the ball (back-pedalling and side-stepping).
   */
  private moveAll(dt: number, target: (a: Agent) => Vec, pace = 1, boost: (a: Agent) => number = () => 1) {
    if (dt <= 0) return;
    const n = this.agents.length;
    const push = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = this.agents[i], b = this.agents[j];
        const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z;
        const dd = len(dx, dz);
        if (dd < 1.1 && dd > 1e-4 && !a.celebrate && !b.celebrate) {
          const f = (1.1 - dd) * 3;
          push[i * 2] += (dx / dd) * f; push[i * 2 + 1] += (dz / dd) * f;
          push[j * 2] -= (dx / dd) * f; push[j * 2 + 1] -= (dz / dd) * f;
        }
      }
    }
    const inPlay = this.phase.kind === "play";
    for (let i = 0; i < n; i++) {
      const a = this.agents[i];
      if (a.tackle > 0 || a.fall > 0 || a.catching > 0) {
        // Sliding, on the ground or catching: keep gliding, slowing down.
        a.vel.x *= Math.max(0, 1 - dt * 2.5);
        a.vel.z *= Math.max(0, 1 - dt * 2.5);
      } else {
        const t = target(a);
        const dx = t.x - a.pos.x, dz = t.z - a.pos.z;
        const dd = len(dx, dz);
        const max = (a.isKeeper ? 5.5 : 8) * pace * boost(a) * (a.kick > KICK_TIME ? 0.08 : a.kick > 0 ? 0.35 : 1);
        const speed = Math.min(max, dd * 1.9);
        const tvx = (dd > 0.05 ? (dx / dd) * speed : 0) + push[i * 2];
        const tvz = (dd > 0.05 ? (dz / dd) * speed : 0) + push[i * 2 + 1];
        const accel = Math.min(1, dt * 4.2);
        a.vel.x += (tvx - a.vel.x) * accel;
        a.vel.z += (tvz - a.vel.z) * accel;
      }
      a.pos.x = clamp(a.pos.x + a.vel.x * dt, -PITCH.halfLength - 1, PITCH.halfLength + 1);
      a.pos.z = clamp(a.pos.z + a.vel.z * dt, -PITCH.halfWidth - 1, PITCH.halfWidth + 1);
      if (a.kick > 0 || a.tackle > 0 || a.fall > 0 || a.dive || a.catching > 0) continue; // keep facing the action
      const v = len(a.vel.x, a.vel.z);
      const watching = inPlay && !a.isKeeper && a.side !== this.possession && v < 5.5 && this.ball.owner !== i;
      const toBall = Math.atan2(-(this.ball.pos.z - a.pos.z), this.ball.pos.x - a.pos.x);
      const want = v > 0.8 && !watching ? Math.atan2(-a.vel.z, a.vel.x) : toBall;
      const turn = wrap(want - a.facing);
      const rate = (v > 0.8 ? 7 : 3.5) * dt;
      a.facing = wrap(a.facing + clamp(turn, -rate, rate));
    }
  }

  private pass(to: Agent, dur: number, height = 0.4, roll = false, kind: KickKind = "pass", toY = 0.11) {
    const from = { ...this.ball.pos };
    const kicker = this.carrier();
    const windup = kicker ? WINDUP[kind] : 0;
    if (kicker) {
      kicker.kick = windup + KICK_TIME;
      kicker.kickKind = kind;
      kicker.contactIn = windup;
      kicker.facing = Math.atan2(-(to.pos.z - from.z), to.pos.x - from.x);
    }
    const lead = { x: to.pos.x + to.vel.x * (dur + windup) * 0.8, z: to.pos.z + to.vel.z * (dur + windup) * 0.8 };
    this.ball.owner = null;
    this.ball.flight = {
      from, to: lead, fromY: this.ball.y, toY, t: -windup, dur,
      height: roll ? 0 : Math.min(4, height + len(lead.x - from.x, lead.z - from.z) / 25), then: "receive", roll,
    };
    this.receiver = this.agents.indexOf(to);
    this.cues.push("kick");
  }

  private moveBall(dt: number) {
    const b = this.ball;
    if (b.flight) {
      const f = b.flight;
      f.t += dt;
      if (f.t < 0) return; // still winding up: the ball waits at the kicker's feet
      const lin = Math.min(1, f.t / f.dur);
      const k = f.pending
        ? 1 - Math.pow(1 - lin, 5) // struck before the result is known: fast off the foot, then slow motion
        : f.roll ? 1 - (1 - lin) * (1 - lin) * 0.6 - (1 - lin) * 0.4 : lin; // rolling passes slow down
      const prev = { ...b.pos };
      b.pos = { x: f.from.x + (f.to.x - f.from.x) * k, z: f.from.z + (f.to.z - f.from.z) * k };
      b.y = f.fromY + (f.toY - f.fromY) * lin + 4 * f.height * lin * (1 - lin);
      b.spin += dist(prev, b.pos) * 2.6;
      if (lin >= 1) {
        b.flight = null;
        if (f.then === "receive" && this.receiver >= 0) {
          const r = this.agents[this.receiver];
          const gap = dist(r.pos, b.pos);
          if (gap > 1.1 && gap < 25) {
            // Not quite at their feet: the ball rolls on to them (it never jumps to a player).
            const lead = { x: r.pos.x + r.vel.x * 0.25, z: r.pos.z + r.vel.z * 0.25 };
            b.flight = { from: { ...b.pos }, to: lead, fromY: b.y, toY: 0.11, t: 0, dur: Math.max(0.15, dist(lead, b.pos) / 9), height: 0, then: "receive", roll: true };
            return;
          }
          b.owner = this.receiver;
        }
        this.receiver = -1;
        if (f.then === "net") {
          // Into the net: carry on a little, then drop.
          b.pos = { x: f.to.x + Math.sign(f.to.x) * 1.2, z: f.to.z * 0.95 };
          b.y = Math.max(0.11, f.toY * 0.4);
        }
      }
      return;
    }
    if (b.owner !== null) {
      const a = this.agents[b.owner];
      const holding = a.isKeeper && this.phase.kind !== "play";
      // Close control: the ball is pushed ahead a touch at a time while running.
      const v = len(a.vel.x, a.vel.z);
      const ahead = holding ? 0.2 : 0.35 + (v > 1 ? 0.3 * Math.abs(Math.sin(this.time * 5 + a.seed)) : 0);
      const prev = { ...b.pos };
      const want = { x: a.pos.x + Math.cos(a.facing) * ahead, z: a.pos.z - Math.sin(a.facing) * ahead };
      const k = Math.min(1, dt * 14);
      b.pos = { x: prev.x + (want.x - prev.x) * k, z: prev.z + (want.z - prev.z) * k };
      b.y = holding ? 0.95 : 0.11;
      b.spin += dist(prev, b.pos) * 2.6;
    }
  }
}

/** Which scene an event should become. */
export function highlightFor(e: { type: string; side: Side | null; player: string | null; detail: string | null }): Highlight | null {
  if (!e.side) return null;
  const detail = e.detail ?? "";
  if (e.type === "goal") return { kind: "goal", side: e.side, scorer: e.player, penalty: detail.includes("(pen)") };
  if (e.type === "save") {
    const m = /Denies (.+)$/.exec(detail) ?? /Saves (.+)'s penalty/.exec(detail);
    return { kind: "save", side: other(e.side), scorer: m?.[1] ?? null, penalty: detail.includes("penalty") };
  }
  if (e.type === "chance") {
    if (detail === "Pass intercepted" || detail === "Tackled" || detail === "Dispossessed") return { kind: "blocked", side: e.side, scorer: e.player, penalty: false };
    return { kind: "miss", side: e.side, scorer: e.player, penalty: detail === "Penalty missed" };
  }
  return null;
}
