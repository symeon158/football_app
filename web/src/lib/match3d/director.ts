/**
 * Match "director" for the 3D view: moves 22 players and the ball and stages each match event
 * (goal, save, miss, penalty) as a short scene. It only ACTS OUT results that the server already
 * decided — it never changes them. Pure TypeScript (no rendering), so it can be unit-tested; the
 * renderer reads its state every frame.
 *
 * The ball is a physical object (see `stepBall`): gravity, air drag, bounces, grass friction, the
 * net and the advertising boards. It only ever moves because something touched it — a kick, a
 * dribble touch, a header, a save — or because the broadcast cuts away (a restart, a replay),
 * which the renderer covers with a wipe. Every touch and cut is counted (`touches`, `cuts`).
 *
 * World: x along the length (−52.5 … 52.5, home attacks +x), z across (−34 … 34), metres.
 */
import type { Look } from "./look";
import { PITCH, type Pitch } from "./pitch";

export type Side = "home" | "away";
export type Vec = { x: number; z: number };
export type Slot = { x: number; y: number }; // formation grid 0–100 (x across, y from own goal)

/** What kind of kick a player is making (the renderer picks the matching animation). */
export type KickKind = "pass" | "chip" | "shot" | "penalty" | "header" | "volley" | "keeper" | "punt" | "finesse" | "power";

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
  /** Where the body turns to for a kick (a facing in radians), or null. */
  aim: number | null;
  /** Seconds from the start of the current kick / dive / catch until the ball is met. */
  contactIn: number;
  /** The foot he kicks with: 1 = left, −1 = right (left out: the one on the ball's side). */
  foot?: 1 | -1;
  /** Seconds left of a jab at the ball at an opponent's feet that does not come off. */
  poke?: number;
  /** Seconds left of a sliding tackle. */
  tackle: number;
  /** Seconds left of a skill move, and which one (left out: a spin past the defender). */
  skill: number;
  move?: SkillMove;
  /** Seconds left on the ground after being tackled (falling, then getting up). */
  fall: number;
  /** Seconds left of a goalkeeper catch. */
  catching: number;
  /** Height at which the goalkeeper meets the shot (metres). */
  reachY: number;
  /** Sent off: no longer in the picture. */
  off?: boolean;
  /** The referee holds this card up. */
  card?: "yellow" | "red" | null;
  /** Personal rhythm so 22 players never move in lock-step. */
  seed: number;
  /** Made by a user, who has chosen his looks. */
  look?: Look;
};

/**
 * spin: turns round once with the ball. cut: a sharp turn to the side. drag: pulls the ball back and
 * turns round. knock: plays it far ahead and sprints after it. step: the foot goes over the ball, a feint.
 */
export const SKILL_MOVES = ["spin", "cut", "drag", "knock", "step"] as const;
export type SkillMove = (typeof SKILL_MOVES)[number];

/** The ball. `y` is the height of its centre (BALL_REST when lying on the grass). */
export type Ball = {
  pos: Vec;
  y: number;
  vel: Vec;
  vy: number;
  /** The player in control (dribbling or holding). The ball is NOT attached to them — they touch it on. */
  owner: number | null;
  /** In the goalkeeper's hands. */
  held: boolean;
  spin: number;
  /** Struck at goal: only the goalkeeper may touch it until it stops or the scene ends. */
  shot: boolean;
  /** Struck at goal with side spin: how fast its way bends in the air (radians a second; positive = towards +z for a ball that flies towards +x). */
  curl?: number;
  /** Went in between the posts: the net holds it. */
  netted: boolean;
};

export type HighlightKind = "goal" | "save" | "miss" | "blocked";
/** `how`: in which way the ball was lost ("blocked"). */
export type Highlight = { kind: HighlightKind; side: Side; scorer: string | null; penalty: boolean; how?: string };
const LOST: Record<string, string> = { "Pass intercepted": "Intercepted!", Tackled: "Tackled!", Dispossessed: "Too late!" };

/**
 * "line-up": the teams side by side before the match; "kickoff": the first whistle, seen from the
 * centre circle; "penalty": from behind the taker, "card": the referee and the man he books (only in a
 * match played by hand).
 */
export type CameraMode = "broadcast" | "shot" | "celebrate" | "replay" | "line-up" | "kickoff" | "penalty" | "card";
export type SoundCue = "kick" | "whistle" | "whistle-long" | "roar" | "groan" | "save" | "net" | "post" | "wall";

export { PITCH };
export const BALL_REST = 0.11;
const BALL_RADIUS = 0.11;
/** Ball physics (SI units). */
export const BALL_PHYSICS = { gravity: 9.81, airDrag: 0.05, rollFriction: 1.8, rollDrag: 0.3, bounce: 0.45, grip: 0.82, boards: 4.6, wall: 0.62, fence: 0.4, wallHeight: 1.1 } as const;
/** Follow-through after the ball is struck (seconds). */
export const KICK_TIME = 0.32;
/** A sliding tackle: the slide itself, then getting back up. */
export const TACKLE_TIME = 1.3;
const SLIDE_TIME = 0.65;
export const FALL_TIME = 1.9;
/** Wind-up before the foot meets the ball (seconds). */
const WINDUP = { pass: 0.22, chip: 0.25, shot: 0.26, penalty: 0.3, header: 0, volley: 0, keeper: 0.3, punt: 0.3, finesse: 0.26, power: 0.3 } as const;
/** Slow-motion factor for replays. */
const REPLAY_SLOW = 2.4;
/** Slow motion while the result of a pressed button is on its way from the server. */
const AWAIT_SLOW = 0.25;
/** Ball heights for headers and volleys (real-size players, about 1.9 m). */
const AERIAL_Y = { header: 1.85, volley: 1.2 } as const;
/** The forehead of a player who jumps for a header. */
const HEAD_Y = 2.0;
/** How close the foot must be to play the ball (metres). */
const REACH = 0.6;
const RUN = 8; // top running speed (m/s)
const TOP = 9.2; // nobody is faster than this, however urgent
/** Up to this speed defenders move facing the ball (side-steps, back-pedalling); above it they turn and run. */
const WATCH = 3.4;
/** Where the teams line up before the match (towards the main stand). */
export const LINE_UP_Z = 9;
/** A diving goalkeeper's hands are this far from his feet (metres). */
const DIVE_REACH = 1.2;

const dirOf = (s: Side) => (s === "home" ? 1 : -1);
const other = (s: Side): Side => (s === "home" ? "away" : "home");
const len = (x: number, z: number) => Math.sqrt(x * x + z * z);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const dist = (a: Vec, b: Vec) => len(a.x - b.x, a.z - b.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const unit = (x: number, z: number): Vec => {
  const l = len(x, z);
  return l > 1e-6 ? { x: x / l, z: z / l } : { x: 1, z: 0 };
};

/** Formation spot on the pitch (kick-off shape), mirrored for the away side. */
export function basePosition(slot: Slot, side: Side, pitch: Pitch = PITCH): Vec {
  const depth = slot.y / 100; // 0 = own goal … 1 = opponent goal
  const x = -pitch.halfLength + 3 + depth * (pitch.halfLength - 3.5); // keeper ≈ −46.5, striker ≈ −8
  const z = ((slot.x - 50) / 50) * (pitch.halfWidth - 6);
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

export const restingBall = (pos: Vec, owner: number | null = null): Ball => ({
  pos: { ...pos }, y: BALL_REST, vel: { x: 0, z: 0 }, vy: 0, owner, held: false, spin: 0, shot: false, netted: false,
});

/**
 * Advances the ball by `dt` seconds with physics only — nothing else ever moves it. A ball in the
 * goalkeeper's hands goes where the hands go (handled by the director). Returns true when it came off
 * the boards of a small pitch.
 */
export function stepBall(b: Ball, dt: number, pitch: Pitch = PITCH): boolean {
  if (b.held || dt <= 0) return false;
  const P = BALL_PHYSICS;
  const px = b.pos.x, pz = b.pos.z;
  const airborne = b.y > BALL_REST + 1e-4 || b.vy > 0;
  if (airborne) {
    const k = Math.max(0, 1 - P.airDrag * dt);
    b.vel.x *= k;
    b.vel.z *= k;
    if (b.shot && b.curl) {
      // (It turns, and gets no faster.)
      const w = b.curl * dt, n = 1 / Math.sqrt(1 + w * w), x = b.vel.x;
      b.vel.x = (x - b.vel.z * w) * n;
      b.vel.z = (b.vel.z + x * w) * n;
    }
    b.vy = b.vy * k - P.gravity * dt;
    b.pos.x += b.vel.x * dt;
    b.pos.z += b.vel.z * dt;
    b.y += b.vy * dt;
    if (b.y <= BALL_REST) {
      b.y = BALL_REST;
      if (b.vy < -1.6) {
        b.vy = -b.vy * P.bounce;
        b.vel.x *= P.grip;
        b.vel.z *= P.grip;
      } else b.vy = 0;
    }
  } else {
    const s = len(b.vel.x, b.vel.z);
    if (s > 0) {
      const ns = Math.max(0, s - (P.rollFriction + P.rollDrag * s) * dt);
      b.vel.x *= ns / s;
      b.vel.z *= ns / s;
    }
    b.pos.x += b.vel.x * dt;
    b.pos.z += b.vel.z * dt;
  }
  // The goal mouth: in between the posts and under the bar, the net holds it.
  const L = pitch.halfLength, W = pitch.halfWidth, G = pitch.goalHalf, H = pitch.goalHeight;
  const ax = Math.abs(b.pos.x), s = Math.sign(b.pos.x) || 1;
  if (!b.netted && Math.abs(px) <= L && ax > L && Math.abs(b.pos.z) < G && b.y < H) b.netted = true;
  if (b.netted) {
    if (ax > L + pitch.goalDepth) {
      b.pos.x = s * (L + pitch.goalDepth);
      b.vel.x *= -0.1;
      b.vel.z *= 0.5;
      b.vy *= 0.5;
    }
    if (ax < L + 0.15) {
      b.pos.x = s * (L + 0.15);
      b.vel.x = Math.abs(b.vel.x) * 0.1 * s;
    }
    if (Math.abs(b.pos.z) > G - 0.1) {
      b.pos.z = Math.sign(b.pos.z) * (G - 0.1);
      b.vel.z *= -0.2;
    }
    if (b.y > H - 0.1) {
      b.y = H - 0.1;
      b.vy = -Math.abs(b.vy) * 0.2;
    }
  }
  let off = false;
  if (pitch.cage && !b.netted) {
    // Boards along the lines, a fence above them: whatever comes there comes back.
    const back = b.y < P.wallHeight ? P.wall : P.fence;
    if (Math.abs(b.pos.x) > L - BALL_RADIUS && !(Math.abs(b.pos.z) < G && b.y < H)) {
      const side = Math.sign(b.pos.x);
      b.pos.x = side * (L - BALL_RADIUS);
      if (b.vel.x * side > 0) {
        off = true;
        b.vel.x *= -back;
        b.vel.z *= 0.9;
      }
    }
    if (Math.abs(b.pos.z) > W - BALL_RADIUS) {
      const side = Math.sign(b.pos.z);
      b.pos.z = side * (W - BALL_RADIUS);
      if (b.vel.z * side > 0) {
        off = true;
        b.vel.z *= -back;
        b.vel.x *= 0.9;
      }
    }
  }
  // The advertising boards stop anything that goes out.
  if (Math.abs(b.pos.x) > L + P.boards) {
    b.pos.x = Math.sign(b.pos.x) * (L + P.boards);
    b.vel.x *= -0.3;
  }
  if (Math.abs(b.pos.z) > W + P.boards) {
    b.pos.z = Math.sign(b.pos.z) * (W + P.boards);
    b.vel.z *= -0.3;
  }
  b.spin += len(b.pos.x - px, b.pos.z - pz) / BALL_RADIUS;
  return off;
}

/** Distance a rolling ball travels while slowing from `v0` to `v1` (grass friction + drag). */
function rollDistance(v0: number, v1: number) {
  const a = BALL_PHYSICS.rollFriction, k = BALL_PHYSICS.rollDrag;
  return (v0 - v1) / k - (a / (k * k)) * Math.log((a + k * v0) / (a + k * v1));
}

/** Kick speed for a ground pass that is still rolling at `arrive` m/s after `d` metres. */
export function groundSpeedFor(d: number, arrive: number) {
  let lo = arrive, hi = 45;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (rollDistance(mid, arrive) < d) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

type Target = { x: number; y: number; z: number };
type Snapshot = { agents: { pos: Vec; vel: Vec; facing: number }[]; ball: Ball };
type Aerial = "header" | "volley" | null;
type PathPoint = { t: number; x: number; z: number; y: number };
/** A kick about to happen: the kicker gets to the ball, winds up, and strikes when the foot meets it. */
type KickPlan = { kicker: number; kind: KickKind; at: number; started: boolean; made: number; toward: () => Vec; strike: () => void };

type Phase =
  | { kind: "line-up" }
  | { kind: "kickoff"; t: number; side: Side }
  | { kind: "play" }
  | {
      kind: "scene"; h: Highlight; step: number; t: number; shooter: number; target: Target; replay: boolean; aerial: Aerial;
      snap: Snapshot | null; snapStep: number; done: boolean; power: boolean; dive: { from: number; to: number } | null;
      wait: number; // the pass or cross is played after this long (seconds)
    }
  | { kind: "celebrate"; h: Highlight; t: number; shooter: number; target: Target; aerial: Aerial; snap: Snapshot | null; snapStep: number; power: boolean }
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
const T = { penaltyWalk: 1.0, touches: 0.4, sinkGoal: 0.45, sinkOther: 0.65, blocked: 0.8, celebrate: 2.2, celebrateEnd: 2.6, reset: 1.2, whistle: 3.1, kickoff: 3.7 };

export class Director {
  readonly pitch = PITCH;
  agents: Agent[] = [];
  /** The referee: follows the play, never touches the ball. */
  readonly referee: Agent;
  ball: Ball = restingBall({ x: 0, z: 0 });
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
  /** Playback rate of the action right now (slow motion in replays and while a result is awaited). */
  timeScale = 1;
  /** The player a pass is travelling to (−1 when none). */
  receiver = -1;
  /** Every time a player touched the ball (kick, dribble touch, trap, save, carrying it in the hands). */
  touches = 0;
  /** Every time the broadcast cut away and the ball was put somewhere (restarts, replays) — covered by a wipe. */
  cuts = 0;
  private phase: Phase = { kind: "play" };
  private passTimer = 1;
  /** After a restart the side with the ball keeps it for a moment, whatever the feed says. */
  private grace = 0;
  private steal: { agent: number; t: number } | null = null;
  private plan: KickPlan | null = null;
  /** Where the receiver of a pass meets the ball, and when. */
  private passTo: { agent: number; point: Vec; eta: number; at: number; header: boolean } | null = null;
  /** Players allowed to win the ball this step (besides the receiver of a pass). */
  private chasers: number[] = [];
  private touchCooldown = 0;
  /** Whoever has just kicked the ball lets it go: he cannot win it straight back. */
  private released = { agent: -1, until: 0 };
  /** Where the player on the ball wants to go (his touches steer the ball that way). */
  private ownerAim: Vec | null = null;
  /** A pressed button is waiting for the server's result (slow motion). */
  private awaiting = false;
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
          star: false, kick: 0, kickKind: "pass", aim: null, contactIn: 0, tackle: 0, skill: 0, fall: 0, catching: 0, reachY: 1.1,
          seed: ((i + 1) * 2.399 + (side === "home" ? 0 : 1.3)) % (Math.PI * 2),
        };
      });
    this.agents = [...make("home", homeSlots, homeNames), ...make("away", awaySlots, awayNames)];
    this.referee = { ...make("home", [{ x: 50, y: 50 }, { x: 50, y: 50 }], ["Referee", "Referee"])[1], index: 99, number: 0, pos: { x: -3, z: -7 } };
    this.kickoffShape("home");
    this.cuts = 0; // the opening shot is not a cut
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

  /** The player on the ball (for the name tag). */
  carrier(): Agent | null {
    return this.ball.owner === null ? null : this.agents[this.ball.owner];
  }

  /** True while a shot is flying fast: the renderer draws a trail. */
  get ballFast() {
    return this.ball.shot && len(this.ball.vel.x, this.ball.vel.z) > 10;
  }

  /** Seconds until the receiver of a pass meets the ball (Infinity when none). */
  get arrivalIn() {
    return this.passTo ? Math.max(0, this.passTo.eta - (this.time - this.passTo.at)) : Infinity;
  }

  get inFocus() {
    return this.phase.kind === "focus";
  }

  /** The player the pictures are about: whoever takes the shot, the scorer, or the man on the ball. */
  get hero(): Agent | null {
    const ph = this.phase;
    return (ph.kind === "scene" || ph.kind === "celebrate" ? this.agents[ph.shooter] : null) ?? this.carrier();
  }

  /** The corner flag the scorer runs to while celebrating. */
  get party(): Vec | null {
    return this.phase.kind === "celebrate" ? this.flagFor(this.phase) : null;
  }

  private flagFor(ph: Extract<Phase, { kind: "celebrate" }>): Vec {
    return { x: dirOf(ph.h.side) * (PITCH.halfLength - 4), z: (ph.target.z >= 0 ? 1 : -1) * (PITCH.halfWidth - 5) };
  }

  /** A substitute takes over a position. Returns false when nothing changed. */
  substitute(index: number, name: string, number: number): boolean {
    const a = this.agents[index];
    if (!a || a.name === name) return false;
    a.name = name;
    a.number = number;
    return true;
  }

  /* ------------------------------------------------------------ key moments */

  /**
   * A key moment is waiting for the player's button: cut to the attack (behind a wipe). The player
   * on the ball drives at goal (or the penalty is set up) until a button is pressed — nothing is
   * decided here. `commit` starts the move at once; the result from the server finishes it.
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
    this.clearBallPlans();
    const side = Math.sign(carrier.base.z) || 1;
    if (m.penalty) {
      const spot = gx - d * (PITCH.halfLength - PITCH.penaltySpot);
      for (const a of this.agents) {
        if (a === carrier || a === keeper) continue;
        a.pos = { x: gx - d * (19 + (a.index % 4) * 2), z: ((a.index % 6) - 2.5) * 5 + (a.side === m.side ? 1.5 : -1.5) };
        a.vel = { x: 0, z: 0 };
      }
      carrier.pos = { x: spot - d * 2.2, z: -0.5 * d };
      carrier.vel = { x: 0, z: 0 };
      carrier.facing = d > 0 ? 0 : Math.PI;
      keeper.pos = { x: gx - d * 0.4, z: 0 };
      this.placeBall({ x: spot, z: 0 }, null);
      this.cues.push("whistle");
    } else {
      carrier.pos = { x: gx - d * 28, z: clamp(carrier.base.z * 0.6, -14, 14) };
      carrier.vel = { x: d * 4, z: 0 };
      carrier.facing = d > 0 ? 0 : Math.PI;
      mate.pos = { x: gx - d * 24, z: -side * 9 };
      for (const a of this.agents) {
        if (a === carrier || a === mate) continue;
        a.pos = a.side === m.side ? this.sceneShape(a, m.side) : { x: gx - d * (6 + (a.index % 5) * 3), z: a.base.z * 0.45 };
        a.vel = { x: 0, z: 0 };
      }
      keeper.pos = { x: gx - d * 1.5, z: 0 };
      this.placeBall({ x: carrier.pos.x + d * 0.45, z: carrier.pos.z }, this.agents.indexOf(carrier));
    }
    // The defender in the duel: named (our player, when defending) or the nearest one.
    const marker = (m.defender ? defenders.find((a) => a.name === m.defender) : undefined) ?? this.nearest(defenders, carrier.pos)!;
    if (!m.penalty) marker.pos = { x: carrier.pos.x + d * 6, z: carrier.pos.z * 0.9 };
    this.phase = {
      kind: "focus", side: m.side, carrier: this.agents.indexOf(carrier), mate: this.agents.indexOf(mate), marker: this.agents.indexOf(marker),
      t: 0, penalty: m.penalty, defend: Boolean(m.defend), action: null, power: false,
    };
    this.possession = m.side;
    this.camera = "shot";
  }

  /**
   * The button was pressed: the move starts NOW, in slow motion — the ball is set up for the kick,
   * the spin, the slide — and it is finished when the server's result arrives. The leg swings only
   * then (`carryOn`): nobody kicks the air, and the ball never has to change course in flight.
   *  chance:  shoot · power · pass · dribble · late (too slow)   penalty: left · centre · right
   *  defend:  tackle · jockey
   */
  commit(action: string, power = false) {
    const ph = this.phase;
    if (ph.kind !== "focus" || ph.action) return;
    ph.action = action;
    ph.power = power || action === "power";
    const carrier = this.agents[ph.carrier], marker = this.agents[ph.marker];
    switch (action) {
      case "shoot":
      case "power":
      case "left":
      case "centre":
      case "right":
      case "pass":
        // The last touch before the kick: the ball is set at his feet (a real touch).
        if (this.ball.owner === ph.carrier && !ph.penalty) {
          this.ball.vel = { x: carrier.vel.x * 0.5, z: carrier.vel.z * 0.5 };
          this.touches++;
        }
        this.awaiting = true;
        break;
      case "dribble":
        carrier.skill = 0.8; // a spin past him…
        this.slide(marker); // …as he dives in
        this.awaiting = true;
        break;
      case "tackle": {
        this.slide(marker);
        this.awaiting = true;
        break;
      }
      // "late": the defender goes in and wins it with his feet (focusStep);
      // "jockey": the defender backs off and stays goal-side.
    }
  }

  /** The key moment ended without a scene to play (nothing to act out): back to open play. */
  release() {
    if (this.phase.kind !== "focus" || this.queue.length) return;
    this.phase = { kind: "play" };
    this.awaiting = false;
    this.camera = "broadcast";
    this.grace = 1.5;
  }

  /** Before the match: both teams side by side with the referee, facing the main stand. */
  lineUp() {
    for (const a of this.agents) {
      this.resetActions(a);
      // Goalkeepers (captains) stand next to the referee, then by shirt number.
      a.pos = { x: dirOf(a.side) * -(1.5 + a.index * 0.92), z: LINE_UP_Z };
      a.vel = { x: 0, z: 0 };
      a.facing = -Math.PI / 2;
    }
    Object.assign(this.referee, { pos: { x: 0, z: LINE_UP_Z }, vel: { x: 0, z: 0 }, facing: -Math.PI / 2 });
    this.ball = restingBall({ x: 0.32, z: LINE_UP_Z + 0.25 });
    this.phase = { kind: "line-up" };
    this.camera = "line-up";
  }

  get liningUp() {
    return this.phase.kind === "line-up";
  }

  /** The match begins: to the centre circle, the whistle, and the first touch. */
  start(side: Side) {
    this.kickoffShape(side);
    this.phase = { kind: "kickoff", t: 0, side };
    this.camera = "kickoff";
  }

  /** Back to kick-off shape (start of a half). */
  kickoff(side: Side) {
    this.phase = { kind: "reset", t: 0, kickoff: side, hold: false };
    this.cues.push("whistle");
  }

  /* ------------------------------------------------------------ helpers */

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
    a.aim = null;
    a.tackle = 0;
    a.fall = 0;
    a.catching = 0;
    a.skill = 0;
  }

  /** Goes to ground for the ball: the slide carries him to it. */
  private slide(a: Agent) {
    const to = this.ball.pos, far = dist(to, a.pos), v = clamp(far * 2.6, 4, 7.5);
    a.vel = { x: ((to.x - a.pos.x) / Math.max(0.3, far)) * v, z: ((to.z - a.pos.z) / Math.max(0.3, far)) * v };
    a.aim = Math.atan2(-(to.z - a.pos.z), to.x - a.pos.x);
    a.tackle = TACKLE_TIME;
  }

  /** Where the player's kicking foot is. */
  private foot(a: Agent): Vec {
    return { x: a.pos.x + Math.cos(a.facing) * 0.32, z: a.pos.z - Math.sin(a.facing) * 0.32 };
  }

  private gap(a: Agent) {
    return this.ball.y > 1.0 ? Infinity : dist(this.foot(a), this.ball.pos);
  }

  /** Puts the ball somewhere as the broadcast cuts away (a restart, a replay): the renderer wipes. */
  private placeBall(pos: Vec, owner: number | null, held = false) {
    this.ball = { ...restingBall(pos, owner), held, y: held ? 0.95 : BALL_REST };
    this.clearBallPlans();
    this.cuts++;
  }

  private clearBallPlans() {
    this.plan = null;
    this.passTo = null;
    this.receiver = -1;
    this.steal = null;
    this.awaiting = false;
  }

  /** A player takes the ball with a first touch: it is cushioned at his feet (a real touch). */
  private takeBall(a: Agent) {
    const b = this.ball;
    const i = this.agents.indexOf(a);
    if (b.owner === i) return;
    b.owner = i;
    b.held = false;
    b.shot = false;
    b.vel = { x: a.vel.x * 0.9, z: a.vel.z * 0.9 };
    b.vy = Math.min(b.vy, 0) * 0.2;
    this.passTo = null;
    this.receiver = -1;
    this.touchCooldown = 0.25;
    this.touches++;
  }

  /** Strikes the ball with a velocity (a kick, a header, a clearance). */
  private strikeBall(vel: Vec, vy: number, shot = false) {
    const b = this.ball;
    b.vel = { ...vel };
    b.vy = vy;
    b.owner = null;
    b.held = false;
    b.shot = shot;
    b.netted = false;
    if (b.y < BALL_REST) b.y = BALL_REST;
    this.touches++;
    this.cues.push("kick");
  }

  /** Velocity that sends the ball through the air from where it is to `to` in `t` seconds. */
  private loft(to: Target, t: number) {
    const b = this.ball;
    const c = 1 + BALL_PHYSICS.airDrag * t * 0.5;
    return {
      vel: { x: ((to.x - b.pos.x) / t) * c, z: ((to.z - b.pos.z) / t) * c },
      vy: ((to.y - b.y + 0.5 * BALL_PHYSICS.gravity * t * t) / t) * c,
    };
  }

  /** Where the ball will be over the next few seconds if nobody touches it. */
  private predict(seconds = 4): PathPoint[] {
    const sim: Ball = { ...this.ball, pos: { ...this.ball.pos }, vel: { ...this.ball.vel }, owner: null, held: false };
    const out: PathPoint[] = [];
    for (let t = 0; t <= seconds; t += 0.05) {
      out.push({ t, x: sim.pos.x, z: sim.pos.z, y: sim.y });
      stepBall(sim, 0.05);
    }
    return out;
  }

  /** The first point on the ball's path a player can run to in time (and play at that height). */
  private interceptFor(a: Agent, path: PathPoint[], maxY = 1.0) {
    for (const p of path) {
      if (p.y > maxY) continue;
      if (dist(a.pos, p) <= RUN * 0.9 * p.t + REACH) return p;
    }
    return path[path.length - 1];
  }

  /** A pass from the player on the ball to a team-mate: on the ground, lofted, or a cross. */
  private planPass(kicker: Agent, to: Agent, style: "ground" | "lofted" | "cross" = "ground", kind: KickKind = "pass", runTo: Vec | null = null) {
    this.plan = {
      kicker: this.agents.indexOf(kicker), kind, at: Infinity, started: false, made: this.time, toward: () => to.pos,
      strike: () => {
        const b = this.ball;
        const d0 = dist(b.pos, to.pos);
        const lead = (t: number) => ({ x: to.pos.x + to.vel.x * t * 0.7, z: to.pos.z + to.vel.z * t * 0.7 });
        // A through ball: into the space he is running to, where he and the ball arrive together.
        const through = (): Vec => {
          const u = unit(runTo!.x - to.pos.x, runTo!.z - to.pos.z), far = dist(to.pos, runTo!);
          for (let t = 0.4; t < 4; t += 0.1) {
            const run = Math.min(far, RUN * Math.max(0.2, t - 0.35));
            const p = { x: to.pos.x + u.x * run, z: to.pos.z + u.z * run };
            if (dist(p, b.pos) / 13 <= t || run === far) return p;
          }
          return runTo!;
        };
        if (style === "ground") {
          const p = runTo ? through() : lead(d0 / 14);
          const u = unit(p.x - b.pos.x, p.z - b.pos.z);
          const v = Math.min(27, groundSpeedFor(dist(b.pos, p), runTo ? 5 : 3.5));
          this.strikeBall({ x: u.x * v, z: u.z * v }, 0);
        } else {
          const t = style === "cross" ? clamp(dist(b.pos, runTo ?? to.pos) / 18, 0.95, 1.5) : 0.9 + d0 / 40;
          const p = runTo ?? lead(t);
          const k = this.loft({ x: p.x, z: p.z, y: style === "cross" ? AERIAL_Y.header : 0.6 }, t);
          this.strikeBall(k.vel, k.vy);
        }
        const path = this.predict();
        // A cross is met where it comes down to head height; anything else as soon as he can get to it.
        const top = path.reduce((m, p, i) => (p.y > path[m].y ? i : m), 0);
        const meet = style === "cross" ? path.find((p, i) => i > top && p.y <= HEAD_Y) ?? path[path.length - 1] : this.interceptFor(to, path);
        this.passTo = { agent: this.agents.indexOf(to), point: { x: meet.x, z: meet.z }, eta: meet.t, at: this.time, header: style === "cross" };
        this.receiver = this.passTo.agent;
      },
    };
  }

  /** A strike at goal towards `target`, arriving in `t` seconds. */
  private planShot(kicker: Agent, target: Target, t: number, kind: KickKind) {
    this.plan = {
      kicker: this.agents.indexOf(kicker), kind, at: Infinity, started: false, made: this.time, toward: () => target,
      strike: () => {
        const k = this.loft(target, t);
        this.strikeBall(k.vel, k.vy, true);
      },
    };
  }

  /* ------------------------------------------------------------ the frame */

  /** Advance the simulation by `dt` seconds (already scaled for playback speed). */
  step(dtIn: number, possession: Side) {
    this.sinceGoal += dtIn;
    const ph0 = this.phase;
    this.timeScale = ph0.kind === "scene" && ph0.replay ? 1 / REPLAY_SLOW : this.awaiting && ph0.kind === "focus" ? AWAIT_SLOW : 1;
    const dt = dtIn * this.timeScale;
    this.time += dt;
    this.grace -= dt;
    this.touchCooldown -= dt;
    for (const a of this.agents) {
      a.kick = Math.max(0, a.kick - dt);
      a.tackle = Math.max(0, a.tackle - dt);
      a.fall = Math.max(0, a.fall - dt);
      a.catching = Math.max(0, a.catching - dt);
      a.skill = this.awaiting && a.skill > 0 ? Math.max(0.15, a.skill - dt) : Math.max(0, a.skill - dt);
      if (a.kick === 0 && a.tackle < TACKLE_TIME - 0.3) a.aim = null;
    }
    if ((this.phase.kind === "play" || this.phase.kind === "focus") && this.queue.length) this.startScene(this.queue.shift()!);
    this.busy = this.isBusy();
    if (this.phase.kind === "play" && this.grace <= 0) this.possession = possession;
    this.chasers = [];

    switch (this.phase.kind) {
      case "line-up":
        return; // standing for the cameras
      case "kickoff": {
        // Everyone is in place; the referee blows, the taker plays it.
        const t = (this.phase.t += dt);
        if (t >= T.whistle && t - dt < T.whistle) this.cues.push("whistle");
        this.moveAll(dt, (a) => a.pos, 1);
        if (t > T.kickoff) {
          this.phase = { kind: "play" };
          this.camera = "broadcast";
          this.passTimer = 0;
        }
        break;
      }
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
    this.moveReferee(dt);
    this.ballControl();
    stepBall(this.ball, dt);
    // A pass that went past its man, or stopped, is a loose ball for whoever gets there.
    const pt = this.passTo;
    if (pt && this.ball.owner === null && ((this.time - pt.at > pt.eta + 1.2) || (this.time - pt.at > 0.5 && len(this.ball.vel.x, this.ball.vel.z) < 0.3 && this.ball.y <= BALL_REST + 0.01))) {
      this.passTo = null;
      this.receiver = -1;
    }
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
    return this.queue.length > 0 || ph.kind === "scene" || ph.kind === "celebrate" || (ph.kind === "reset" && ph.hold) || ph.kind === "kickoff";
  }

  /**
   * Who touches the ball this frame: a planned kick when the foot meets it, a first touch by
   * whoever is allowed to win it, the dribbler pushing it on, the keeper carrying it in his hands.
   */
  private ballControl() {
    const b = this.ball;
    // A planned kick: the kicker gets to the ball and turns to where he will play it, winds up, and
    // strikes when the foot meets it.
    const plan = this.plan;
    if (plan && !this.awaiting) {
      const k = this.agents[plan.kicker];
      const g = b.held && b.owner === plan.kicker ? 0 : this.gap(k);
      const to = plan.toward(), waited = this.time - plan.made;
      k.aim = Math.atan2(-(to.z - b.pos.z), to.x - b.pos.x);
      // Will the ball be at his foot when the swing comes through?
      const W = WINDUP[plan.kind], foot = this.foot(k);
      const then = len(b.pos.x + b.vel.x * W * 0.9 - foot.x - k.vel.x * W, b.pos.z + b.vel.z * W * 0.9 - foot.z - k.vel.z * W);
      if (!plan.started && g < 1.3 && (g === 0 || then < 0.4 || waited > 2) && (Math.abs(wrap(k.aim - k.facing)) < 0.8 || waited > 1.2)) {
        plan.started = true;
        plan.at = this.time + WINDUP[plan.kind];
        k.kick = WINDUP[plan.kind] + KICK_TIME;
        k.kickKind = plan.kind;
        k.contactIn = WINDUP[plan.kind];
      }
      if (plan.started && this.time >= plan.at && g < (this.time > plan.at + 0.2 ? REACH + 0.25 : 0.45)) {
        this.plan = null;
        this.released = { agent: plan.kicker, until: this.time + 0.7 };
        plan.strike();
        k.aim = Math.atan2(-b.vel.z, b.vel.x); // follow through where the ball went
        return;
      }
      if (waited > 3) this.plan = null; // couldn't get to it: forget the kick
    }
    // In the keeper's hands: the ball goes where the hands go.
    if (b.held && b.owner !== null) {
      const kp = this.agents[b.owner];
      b.pos = { x: kp.pos.x + Math.cos(kp.facing) * 0.25, z: kp.pos.z - Math.sin(kp.facing) * 0.25 };
      b.y = 0.95;
      b.vel = { x: 0, z: 0 };
      b.vy = 0;
      this.touches++;
      return;
    }
    // Winning the ball: the receiver of a pass, and whoever the play allows (never a shot).
    if (!b.shot) {
      const allowed = [...(this.passTo ? [this.passTo.agent] : []), ...this.chasers];
      for (const i of allowed) {
        if (i === b.owner || (i === this.released.agent && this.time < this.released.until)) continue;
        const a = this.agents[i];
        if (a.fall > 0) continue;
        // The receiver of a pass can bring it down with the chest or thigh; others need a foot on it.
        const receiving = this.passTo?.agent === i && b.y < 1.45 && dist(a.pos, b.pos) < 0.62;
        if (receiving || this.gap(a) < REACH + (a.tackle > TACKLE_TIME - SLIDE_TIME ? 0.35 : 0)) {
          const prev = b.owner;
          this.takeBall(a);
          if (prev !== null && this.agents[prev].side !== a.side) {
            this.cues.push("kick");
            const loser = this.agents[prev];
            loser.vel.x *= 0.3;
            loser.vel.z *= 0.3;
          }
          return;
        }
      }
    }
    // Dribbling: the player on the ball pushes it ahead a touch at a time.
    if (b.owner !== null && !(this.plan && this.plan.kicker === b.owner)) {
      const a = this.agents[b.owner];
      if (dist(a.pos, b.pos) > 4 || b.y > 2.5) {
        b.owner = null; // lost it: a loose ball
        return;
      }
      if (this.gap(a) < REACH && this.touchCooldown <= 0 && a.kick === 0) {
        const speed = len(a.vel.x, a.vel.z);
        const aim = this.ownerAim;
        const going = aim ? dist(aim, a.pos) > 1.2 : speed > 0.6;
        if (going) {
          // Close control: a touch just ahead of his stride, towards where he is going.
          const dir = aim ? unit(aim.x - b.pos.x, aim.z - b.pos.z) : unit(a.vel.x, a.vel.z);
          const push = clamp(Math.max(speed, 2.5) * 1.12 + 0.6, 2, 10);
          b.vel = { x: dir.x * push, z: dir.z * push };
        } else {
          b.vel = { x: a.vel.x * 0.8, z: a.vel.z * 0.8 }; // standing: keep it at the feet
        }
        b.vy = 0;
        this.touchCooldown = speed > 5 ? 0.3 : 0.45;
        this.touches++;
      }
    }
  }

  /** Safety net: a bad number must never send a player, the ball or the camera off into the void. */
  private sanitize() {
    for (const a of this.agents) {
      if (!Number.isFinite(a.pos.x) || !Number.isFinite(a.pos.z)) a.pos = { ...a.base };
      if (!Number.isFinite(a.vel.x) || !Number.isFinite(a.vel.z)) a.vel = { x: 0, z: 0 };
      if (!Number.isFinite(a.facing)) a.facing = a.side === "home" ? 0 : Math.PI;
    }
    const b = this.ball;
    if (![b.pos.x, b.pos.z, b.y, b.vel.x, b.vel.z, b.vy].every(Number.isFinite)) {
      this.placeBall(b.owner !== null ? { ...this.agents[b.owner].pos } : { x: 0, z: 0 }, b.owner);
    }
  }

  /* ----------------------------------------------------------- restarts */

  private kickoffShape(side: Side) {
    for (const a of this.agents) {
      const half = a.side === "home" ? Math.min(a.base.x, -1.5) : Math.max(a.base.x, 1.5);
      a.pos = { x: half, z: a.base.z };
      a.vel = { x: 0, z: 0 };
      a.facing = a.side === "home" ? 0 : Math.PI;
      this.resetActions(a);
    }
    const taker = this.team(side).filter((a) => !a.isKeeper).sort((p, q) => Math.abs(p.pos.x) - Math.abs(q.pos.x))[0];
    taker.pos = { x: -dirOf(side) * 0.6, z: 0 };
    this.placeBall({ x: 0, z: 0 }, this.agents.indexOf(taker));
    Object.assign(this.referee, { pos: { x: -dirOf(side) * 3.5, z: -7.5 }, vel: { x: 0, z: 0 }, facing: -Math.PI / 2 });
    this.possession = side;
    this.passTimer = 0.5;
    this.grace = 2.5;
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

  /** Where the dribbler is heading in open play: towards goal, away from the nearest opponent. */
  private dribbleDestination(a: Agent): Vec {
    const d = dirOf(a.side);
    const threat = this.nearest(this.team(other(a.side)).filter((o) => !o.isKeeper), a.pos);
    let dz = Math.sin(this.time * 1.7 + a.seed) * 2.5;
    if (threat && dist(threat.pos, a.pos) < 7) dz += Math.sign(a.pos.z - threat.pos.z || 1) * 4;
    return { x: clamp(a.pos.x + d * 5, -PITCH.halfLength + 19, PITCH.halfLength - 19), z: clamp(a.pos.z + dz, -PITCH.halfWidth + 3, PITCH.halfWidth - 3) };
  }

  private ambient(dt: number) {
    const b = this.ball;
    const owner = this.carrier();
    const team = this.team(this.possession).filter((a) => !a.isKeeper && a.fall === 0);
    const travelling = len(b.vel.x, b.vel.z) > 1 && b.owner === null;

    // Winning the ball back: the nearest opponent goes for the ball (it has to reach it).
    const wrongSide = owner ? owner.side !== this.possession : this.passTo ? this.agents[this.passTo.agent].side !== this.possession : false;
    if (wrongSide && team.length) {
      if (!this.steal) this.steal = { agent: this.agents.indexOf(this.nearest(team, b.pos)!), t: 0 };
    } else this.steal = null;
    const stealer = this.steal ? this.agents[this.steal.agent] : null;
    if (stealer) {
      this.steal!.t += dt;
      this.chasers.push(this.steal!.agent);
      if (this.gap(stealer) < 2.5 && len(stealer.vel.x, stealer.vel.z) > 5.5 && stealer.tackle === 0 && this.r() < 0.02) this.slide(stealer);
    }
    // A loose ball: the nearest player of the side in possession goes to collect it.
    const loose = !owner && !this.passTo && !stealer && team.length ? this.nearest(team, b.pos) : null;
    if (loose) this.chasers.push(this.agents.indexOf(loose));

    const carrier = this.carrier();
    const opponents = carrier ? this.team(other(carrier.side)).filter((a) => !a.isKeeper) : [];
    const presser = carrier && !stealer ? this.nearest(opponents, carrier.pos) : null;
    this.moveAll(dt, (a) => {
      if (a === stealer || a === loose) return this.ballAhead(travelling ? 0.4 : 0.1);
      if (carrier && a === carrier && !a.isKeeper) return this.dribbleDestination(a);
      if (a === presser) return { x: carrier!.pos.x - dirOf(carrier!.side) * 2.2, z: carrier!.pos.z };
      return this.shapeTarget(a);
    }, 1, (a) => (a === stealer ? 1.45 : a === carrier ? (stealer ? 0.6 : 0.82) : 1)); // closed down, he slows and shields it

    // Keep the passes flowing (not while someone is going in for the tackle).
    const c = this.carrier();
    if (c && c.side === this.possession && !this.plan && !stealer && c.fall === 0 && (this.passTimer -= dt) <= 0 && (c.isKeeper || this.gap(c) < 0.8)) {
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
        this.planPass(c, pick, lofted ? "lofted" : "ground", c.isKeeper && lofted ? "keeper" : lofted ? "chip" : "pass");
      }
      this.passTimer = (c.isKeeper ? 0.6 : 0.9) + this.r() * 1.3;
    }
  }

  /** Just ahead of where the ball is going (players run onto a moving ball, not at it). */
  private ballAhead(t: number): Vec {
    return { x: this.ball.pos.x + this.ball.vel.x * t, z: this.ball.pos.z + this.ball.vel.z * t };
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
      // The taker waits behind the ball (and runs up once A is pressed); the keeper bounces on the line.
      const runUp = ph.action ? { x: this.ball.pos.x - d * 0.45, z: this.ball.pos.z - 0.25 * d } : carrier.pos;
      this.moveAll(dt, (a) => (a === keeper ? { x: gx - d * 0.4, z: ph.action ? keeper.pos.z : Math.sin(ph.t * 2.2) * 0.7 } : a === carrier ? runUp : a.pos), 0.6, (a) => (a === carrier ? 0.5 : 1));
      if (!ph.action) carrier.facing = d > 0 ? 0 : Math.PI;
      return;
    }
    const edge = { x: gx - d * 18, z: carrier.base.z * 0.35 };
    if (ph.action === "late") this.chasers.push(ph.marker); // too slow: the defender gets to the ball
    this.moveAll(dt, (a) => {
      if (a === carrier) {
        if (ph.action === "late") return carrier.pos;
        // Drive to the edge of the box, then jink left and right, waiting for the call.
        const there = Math.abs(carrier.pos.x - edge.x) < 2;
        return there ? { x: edge.x + d * Math.sin(ph.t * 1.3), z: edge.z + Math.sin(ph.t * 2.1) * 2.2 } : edge;
      }
      if (a === mate) return { x: gx - d * 13, z: -Math.sign(edge.z || 1) * 7 + Math.sin(ph.t * 1.1) * 2 };
      if (a === marker) {
        if (ph.action === "late") return this.ballAhead(0.1);
        if (ph.action === "jockey") return { x: carrier.pos.x + d * 3.5, z: carrier.pos.z * 0.8 }; // goal-side, on his feet
        return { x: carrier.pos.x + d * 2.4, z: carrier.pos.z * 0.9 };
      }
      if (a === keeper) return { x: gx - d * 1.6, z: clamp(this.ball.pos.z * 0.2, -2, 2) };
      return a.side === ph.side ? this.sceneShape(a, ph.side) : { x: gx - d * (7 + (a.index % 5) * 3), z: a.base.z * 0.45 + carrier.pos.z * 0.2 };
    }, 1, (a) => (a === carrier ? 0.55 : a === marker ? (ph.action === "late" ? 1.3 : 0.6) : 0.8));
  }

  private startScene(h: Highlight) {
    const focus = this.phase.kind === "focus" ? this.phase : null;
    const d = dirOf(h.side);
    const attackers = this.team(h.side).filter((a) => !a.isKeeper);
    const named = h.scorer ? attackers.find((a) => a.name === h.scorer) : undefined;
    const shooter = named ?? [...attackers].sort((p, q) => q.base.x * d - p.base.x * d)[0];
    const r = rng(Math.floor((shooter.base.z + 100) * 1000) ^ this.agents.indexOf(shooter));
    const gx = d * PITCH.halfLength;
    let corner = r() < 0.5 ? -1 : 1;
    // A penalty goes to the corner the player picked (the taker's right is +z for the home side).
    if (focus?.penalty && (focus.action === "left" || focus.action === "right")) corner = (focus.action === "right" ? 1 : -1) * d;
    const centre = focus?.penalty && focus.action === "centre";
    const target =
      h.kind === "goal"
        ? { x: gx + d * 0.6, y: 0.3 + r() * 1.7, z: centre ? 0.4 * corner : corner * (1.2 + r() * 2.1) }
        : h.kind === "save"
          ? { x: gx - d * 0.9, y: 0.4 + r() * 1.3, z: centre ? 0.3 * corner : corner * (0.5 + r() * 2.1) }
          : h.kind === "miss"
            ? { x: gx + d * 3, y: r() < 0.4 ? 3.4 : 0.6, z: corner * (4.6 + r() * 3) }
            : { x: gx - d * 14, y: 0.1, z: corner * 4 };
    // Some chances come from crosses and are headed in (not when the player made the call on the ball).
    const roll = r();
    const aerial: Aerial = h.penalty || h.kind === "blocked" || focus ? null : roll < 0.33 ? "header" : null;
    this.awaiting = false;
    this.phase = {
      kind: "scene", h, step: 0, t: 0, shooter: this.agents.indexOf(shooter), target, replay: false, aerial, snap: null, snapStep: 2,
      done: false, power: Boolean(focus?.power), dive: null, wait: 0.2,
    };
    this.possession = h.side;
    this.steal = null;
    this.busy = true;
    if (focus?.action) this.carryOn(focus, this.phase, h, shooter);
    else if (!h.penalty) this.setAttack(this.phase, shooter);
  }

  /**
   * Every chance comes from a proper attack in the last third. If play is already there it simply
   * goes on; otherwise the broadcast cuts to it: a team-mate about to slip the shooter through, or
   * a winger on his way to the goal line, about to cross.
   */
  private setAttack(ph: Extract<Phase, { kind: "scene" }>, shooter: Agent) {
    const side = ph.h.side, d = dirOf(side), gx = d * PITCH.halfLength;
    const owner = this.carrier();
    const there = owner?.side === side && Math.abs(gx - owner.pos.x) < 36 && Math.abs(gx - shooter.pos.x) < 32 && !this.ball.held;
    if (there && !ph.aerial) return;
    const mates = this.team(side).filter((a) => !a.isKeeper && a !== shooter);
    const wide = (a: Agent) => Math.abs(a.base.z) + a.base.x * d * 0.5;
    const helper = ph.aerial
      ? mates.sort((p, q) => wide(q) - wide(p))[0]
      : mates.sort((p, q) => dist(p.base, shooter.base) - dist(q.base, shooter.base) + (p.base.x - q.base.x) * d * 0.4)[0];
    const flank = Math.sign(helper.base.z) || 1;
    this.clearBallPlans();
    for (const a of this.agents) {
      this.resetActions(a);
      a.pos = a.isKeeper && a.side !== side
        ? { x: gx - d * 1.5, z: 0 }
        : a.side === side
          ? this.sceneShape(a, side)
          : { x: gx - d * (6 + (a.index % 5) * 3), z: a.base.z * 0.45 };
      a.vel = { x: 0, z: 0 };
    }
    if (ph.aerial) {
      helper.pos = { x: gx - d * 25, z: flank * (PITCH.halfWidth - 7) };
      shooter.pos = { x: gx - d * 20, z: -flank * 4 };
    } else {
      shooter.pos = { x: gx - d * 28, z: clamp(shooter.base.z * 0.55, -13, 13) };
      helper.pos = { x: gx - d * 35, z: shooter.pos.z + (shooter.pos.z > 0 ? -9 : 9) };
    }
    // Both on the move; their markers a couple of metres goal-side.
    helper.vel = { x: d * 5, z: 0 };
    shooter.vel = { x: d * 2.5, z: 0 };
    const markers = this.team(other(side)).filter((a) => !a.isKeeper);
    for (const [man, gap] of [[helper, 5], [shooter, 3]] as const) {
      const m = this.nearest(markers, man.pos)!;
      markers.splice(markers.indexOf(m), 1);
      m.pos = { x: man.pos.x + d * gap, z: man.pos.z * (man === helper ? 0.85 : 0.7) + (man === shooter ? 1.5 : 0) };
    }
    this.placeBall({ x: helper.pos.x + d * 0.5, z: helper.pos.z }, this.agents.indexOf(helper));
    for (const a of this.agents) a.facing = a.side === side ? (d > 0 ? 0 : Math.PI) : Math.atan2(-(this.ball.pos.z - a.pos.z), this.ball.pos.x - a.pos.x);
    Object.assign(this.referee, { pos: { x: gx - d * 30, z: -flank * 6 }, vel: { x: 0, z: 0 }, facing: d > 0 ? 0 : Math.PI });
    ph.wait = 0.8;
  }

  /**
   * The result arrived for a move the player already started: finish it from here. The kick comes
   * now, at the right target; a lost duel gives the ball to the defender.
   */
  private carryOn(focus: Extract<Phase, { kind: "focus" }>, ph: Extract<Phase, { kind: "scene" }>, h: Highlight, shooter: Agent) {
    const carrier = this.agents[focus.carrier], marker = this.agents[focus.marker], mate = this.agents[focus.mate];
    const d = dirOf(focus.side);
    const shot = ["shoot", "power", "left", "centre", "right"].includes(focus.action ?? "");
    if (h.kind === "blocked") {
      // Intercepted / tackled / too slow: the defender gets to the ball and comes away with it.
      if (focus.action === "pass") {
        // An under-hit pass that the defender reads.
        this.plan = {
          kicker: focus.carrier, kind: "pass", at: Infinity, started: false, made: this.time, toward: () => marker.pos,
          strike: () => {
            const b = this.ball, u = unit(marker.pos.x - b.pos.x, marker.pos.z - b.pos.z), v = groundSpeedFor(dist(b.pos, marker.pos), 1.5);
            this.strikeBall({ x: u.x * v, z: u.z * v }, 0);
          },
        };
      } else if (focus.action === "dribble" || focus.action === "tackle") {
        // The slide meets the ball and pokes it to the defender's feet.
        const b = this.ball;
        const u = unit(marker.pos.x - b.pos.x, marker.pos.z - b.pos.z);
        this.strikeBall({ x: u.x * 2.5, z: u.z * 2.5 }, 0);
        if (focus.action === "dribble") carrier.fall = FALL_TIME * 0.75;
      }
      carrier.kick = 0;
      this.chasers.push(focus.marker);
      ph.done = true;
      this.cues.push("groan");
      this.outcomes++;
      ph.step = 5;
      ph.t = 0;
      ph.shooter = focus.marker; // the defender: step 5 waits until he has it
      return;
    }
    if (shot) {
      // The shot: a full swing at the ball, towards the result (step 2).
      ph.step = 2;
      ph.t = 0;
      return;
    }
    if (focus.action === "pass") {
      // The pass is played now; the scene carries on from the team-mate.
      this.planPass(carrier, shooter === carrier ? mate : shooter, "ground");
    } else if (focus.action === "dribble") {
      // Got past him: knock it beyond the defender and go.
      const b = this.ball;
      const u = unit(d * 2, b.pos.z >= marker.pos.z ? 0.9 : -0.9);
      this.strikeBall({ x: u.x * 6.5, z: u.z * 6.5 }, 0);
      this.cues.pop(); // a touch, not a kick
      marker.fall = FALL_TIME * 0.75;
    } else if (focus.action === "tackle") {
      // Skipped past the slide: the attacker flicks it on and is through.
      this.strikeBall({ x: d * 6, z: 0 }, 1.2); // over the sliding leg, towards goal
      this.cues.pop();
      marker.fall = FALL_TIME * 0.75;
    }
  }

  private snapshot(): Snapshot {
    const b = this.ball;
    return {
      agents: this.agents.map((a) => ({ pos: { ...a.pos }, vel: { ...a.vel }, facing: a.facing })),
      ball: { ...b, pos: { ...b.pos }, vel: { ...b.vel } },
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
    this.clearBallPlans();
    this.touchCooldown = 0.5; // the move carries on from this very moment
    this.ball = { ...s.ball, pos: { ...s.ball.pos }, vel: { ...s.ball.vel } };
    this.cuts++;
  }

  /**
   * The keeper reacts to a shot. Shots near him are caught; others he dives for: he gets there (a
   * save), comes up short, or — often for penalties — goes the wrong way (a goal).
   */
  private keeperReads(ph: Extract<Phase, { kind: "scene" }>, keeper: Agent, flight: number) {
    const h = ph.h;
    const d = dirOf(h.side);
    const gap = ph.target.z - keeper.pos.z;
    const side = Math.sign(gap) || 1;
    keeper.contactIn = flight;
    keeper.reachY = ph.target.y;
    ph.dive = { from: keeper.pos.z, to: keeper.pos.z };
    if (h.kind === "save" && Math.abs(gap) < 1.25) {
      keeper.dive = 0;
      keeper.catching = flight + 1;
      ph.dive.to = ph.target.z;
    } else if (h.kind === "save") {
      keeper.dive = side * -d;
      ph.dive.to = ph.target.z - side * DIVE_REACH;
    } else if (h.kind === "goal") {
      const wrong = (ph.target.y * 7.3) % 1 < (h.penalty ? 0.6 : 0.15);
      keeper.dive = (wrong ? -side : side) * -d;
      ph.dive.to = keeper.pos.z + side * (wrong ? -1.3 : clamp(Math.abs(gap) - DIVE_REACH - 0.95, 0.2, 1.6));
    }
  }

  private scene(dt: number, ph: Extract<Phase, { kind: "scene" }>) {
    ph.t += dt;
    const h = ph.h;
    const d = dirOf(h.side);
    const shooter = this.agents[ph.shooter];
    const keeper = this.team(other(h.side)).find((a) => a.isKeeper)!;
    const gx = d * PITCH.halfLength;
    const b = this.ball;
    const spot = h.penalty
      ? { x: gx - d * (PITCH.halfLength - PITCH.penaltySpot), z: 0 }
      : { x: gx - d * (ph.aerial ? 9 : 17), z: clamp(shooter.base.z * (ph.aerial ? 0.25 : 0.5), -12, 12) };
    const camera = (c: CameraMode) => {
      if (!ph.replay) this.camera = c;
    };

    if (ph.step === 0) {
      // Build-up: everyone surges forward; the ball is worked to the shooter (a through ball or a cross).
      camera("broadcast");
      if (h.penalty) {
        this.moveAll(dt, (a) => (a === shooter ? { x: spot.x - d * 1.2, z: 0 } : a === keeper ? { x: gx - d * 0.4, z: 0 } : { x: gx - d * (19 + (a.index % 4) * 2), z: ((a.index % 6) - 2.5) * 5 }), 1.6);
        if (ph.t > T.penaltyWalk) {
          // The referee places the ball on the spot (a cut).
          shooter.pos = { x: spot.x - d * 1.2, z: 0 };
          shooter.facing = d > 0 ? 0 : Math.PI;
          keeper.pos = { x: gx - d * 0.4, z: 0 };
          this.placeBall(spot, null);
          this.cues.push("whistle");
          ph.step = 2;
          ph.t = 0;
        }
        return;
      }
      const owner = this.carrier();
      // Whoever has the ball on our side gives it to the shooter; if nobody does, the nearest team-mate goes for it.
      const ours = owner && owner.side === h.side;
      const collector = ours ? owner : this.passTo?.agent === ph.shooter ? null : this.nearest(this.team(h.side).filter((a) => !a.isKeeper && a !== shooter), b.pos);
      if (collector && !ours) this.chasers.push(this.agents.indexOf(collector));
      if (!ours && this.passTo?.agent !== ph.shooter) this.chasers.push(ph.shooter);
      this.moveAll(dt, (a) => {
        if (a === shooter) {
          if (b.owner !== ph.shooter && this.passTo?.agent === ph.shooter) return this.passTo.point;
          // Waiting for a cross: on his toes at the edge of the area, so that he meets it on the run.
          return ph.aerial ? { x: gx - d * 14.5, z: spot.z - (Math.sign(b.pos.z) || 1) * 2 } : spot;
        }
        if (a === collector) {
          if (b.owner !== this.agents.indexOf(a)) return this.ballAhead(0.3);
          // To the goal line for a cross; otherwise forward, looking for the pass.
          return ph.aerial ? { x: gx - d * 8, z: (Math.sign(a.pos.z) || 1) * (PITCH.halfWidth - 12) } : { x: a.pos.x + d * 6, z: a.pos.z * 0.95 };
        }
        if (a === keeper) return { x: gx - d * 1.2, z: 0 };
        return this.sceneShape(a, h.side);
      }, 1.4);
      if (owner === collector && collector && owner !== shooter && !this.plan && !this.passTo && ph.t > ph.wait) {
        if (ph.aerial && !ph.replay) {
          ph.snap = this.snapshot();
          ph.snapStep = 0;
        }
        this.planPass(collector, shooter, ph.aerial ? "cross" : "ground", ph.aerial ? "chip" : "pass", spot);
      }
      // A header: the shooter times his jump and meets the cross in the air.
      if (ph.aerial && b.owner === null && this.passTo?.agent === ph.shooter) {
        const toGoal = Math.atan2(-(ph.target.z - shooter.pos.z), ph.target.x - shooter.pos.x);
        if (shooter.kick === 0 && this.arrivalIn < 0.42 && dist(shooter.pos, this.passTo.point) < 2) {
          shooter.kick = this.arrivalIn + KICK_TIME;
          shooter.kickKind = ph.aerial;
          shooter.contactIn = this.arrivalIn;
          shooter.aim = toGoal;
          camera("shot");
        }
        // Met when the ball is closest to his forehead (in the jump), not a moment earlier.
        const miss = (t: number) => Math.hypot(b.pos.x + b.vel.x * t - shooter.pos.x - shooter.vel.x * t, b.pos.z + b.vel.z * t - shooter.pos.z - shooter.vel.z * t, b.y + b.vy * t - HEAD_Y);
        const off = miss(0);
        if (off < 0.95 && (off < 0.28 || miss(dt || 1 / 60) >= off)) {
          if (shooter.kick === 0) {
            shooter.kick = KICK_TIME;
            shooter.kickKind = ph.aerial;
            shooter.contactIn = 0;
          }
          shooter.aim = toGoal;
          camera("shot");
          this.passTo = null;
          this.receiver = -1;
          this.keeperReads(ph, keeper, 0.5);
          const k = this.loft(ph.target, 0.5);
          this.strikeBall(k.vel, k.vy, true);
          ph.step = 3;
          ph.t = 0;
          return;
        }
      }
      // Only shoot from shooting range: carry the ball to the spot first.
      if (b.owner === ph.shooter && (dist(shooter.pos, spot) < 4 || ph.t > 7.5)) {
        ph.step = 1;
        ph.t = 0;
      }
      if (ph.t > (ph.aerial ? 5 : 8) && b.owner !== ph.shooter) {
        // The move broke down off camera: cut to the shooter on the ball.
        shooter.pos = { x: spot.x - d * 1, z: spot.z };
        this.placeBall({ x: spot.x - d * 0.6, z: spot.z }, ph.shooter);
        ph.step = 1;
        ph.t = 0;
      }
      return;
    }
    if (ph.step === 1) {
      // A touch towards goal, the camera tightens.
      camera("shot");
      this.moveAll(dt, (a) => (a === shooter ? { x: shooter.pos.x + d * 3, z: shooter.pos.z * 0.9 } : a === keeper ? { x: gx - d * 1.4, z: shooter.pos.z * 0.15 } : this.sceneShape(a, h.side)), 1.15, (a) => (a === shooter ? 0.6 : 1));
      // At full speed he steadies himself first.
      if (ph.t > T.touches && (len(shooter.vel.x, shooter.vel.z) < 6 || ph.t > 0.9)) {
        ph.step = 2;
        ph.t = 0;
      }
      return;
    }
    if (ph.step === 2) {
      camera("shot");
      if (!this.plan && !b.shot) {
        if (!ph.replay) {
          ph.snap = this.snapshot();
          ph.snapStep = 2;
        }
        if (h.kind === "blocked") {
          // A defender slides in and wins it.
          const defender = this.nearest(this.team(other(h.side)).filter((a) => !a.isKeeper), b.pos)!;
          this.slide(defender);
          shooter.fall = FALL_TIME;
          this.cues.push("groan");
          this.outcomes++;
          ph.done = true;
          ph.shooter = this.agents.indexOf(defender);
          ph.step = 5;
          ph.t = 0;
          return;
        }
        const kind: KickKind = h.penalty ? "penalty" : "shot";
        this.planShot(shooter, ph.target, h.penalty ? 0.42 : ph.power ? 0.4 : 0.55, kind);
      }
      // The shooter gets to the ball and strikes it (ballControl); the keeper reads it.
      this.moveAll(dt, (a) => (a === shooter ? this.ballAhead(0.1) : a === keeper ? keeper.pos : this.sceneShape(a, h.side)), 0.8, (a) => (a === shooter ? 0.7 : 1));
      if (b.shot) {
        this.keeperReads(ph, keeper, 0.5);
        ph.step = 3;
        ph.t = 0;
      }
      if (ph.t > 3 && !b.shot) {
        // Could not get the shot off (stuck): cut to the strike.
        this.placeBall({ x: shooter.pos.x + Math.cos(shooter.facing) * 0.4, z: shooter.pos.z - Math.sin(shooter.facing) * 0.4 }, ph.shooter);
        this.plan = null;
      }
      return;
    }
    if (ph.step === 3) {
      // Ball on its way: the keeper flies across (or gets behind it); the result plays out physically.
      if (!b.shot && this.plan) {
        this.moveAll(dt, (a) => (a === this.agents[this.plan!.kicker] ? this.ballAhead(0.05) : a === keeper ? keeper.pos : this.sceneShape(a, h.side)), 0.8);
        return; // the strike is still to come (the kicker is getting to the ball)
      }
      if (ph.dive) {
        // He pushes off, flies and lands: most of the way is covered in the air.
        const f = clamp((ph.t / keeper.contactIn - 0.15) / 0.95, 0, 1);
        const z = ph.dive.from + (ph.dive.to - ph.dive.from) * f * f * (3 - 2 * f);
        keeper.vel = { x: 0, z: 0 };
        keeper.pos.z = z;
      }
      this.moveAll(dt, (a) => (a === keeper ? keeper.pos : a === shooter ? shooter.pos : this.sceneShape(a, h.side)), 0.8);
      if (!ph.done) this.outcome(ph, keeper);
      if (ph.done) {
        ph.step = 4;
        ph.t = 0;
      } else if (ph.t > 4) {
        this.finish(ph, h.kind === "goal" ? ["net", "roar"] : h.kind === "save" ? ["save"] : ["groan"]);
        ph.step = 4;
        ph.t = 0;
      }
      return;
    }
    if (ph.step === 5) {
      // Blocked: the defender gets to the ball and comes away with it.
      this.chasers.push(ph.shooter);
      this.moveAll(dt, (a) => (a === shooter && b.owner !== ph.shooter ? this.ballAhead(0.2) : this.shapeTarget(a)), 0.9, (a) => (a === shooter ? 1.3 : 1));
      if ((b.owner === ph.shooter && ph.t > T.blocked) || ph.t > 3) this.end(ph, 0);
      return;
    }
    // step 4: the moment sinks in
    this.moveAll(dt, (a) => (a === keeper ? keeper.pos : this.sceneShape(a, h.side)), 0.6);
    if (ph.t > (h.kind === "goal" ? T.sinkGoal : T.sinkOther)) {
      if (h.kind === "goal") {
        if (!ph.replay) {
          this.phase = { kind: "celebrate", h, t: 0, shooter: ph.shooter, target: ph.target, aerial: ph.aerial, snap: ph.snap, snapStep: ph.snapStep, power: ph.power };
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

  /** Watches the ball for the result the server decided: in the net, saved, or wide. */
  private outcome(ph: Extract<Phase, { kind: "scene" }>, keeper: Agent) {
    const b = this.ball;
    const h = ph.h;
    const d = dirOf(h.side);
    const L = PITCH.halfLength;
    if (h.kind === "goal" && b.netted) {
      if (!ph.replay) this.sinceGoal = 0;
      this.finish(ph, ["net", "roar"]);
      return;
    }
    if (h.kind === "save") {
      const near = Math.abs(b.pos.x - keeper.pos.x) < 0.9 && Math.abs(b.pos.z - keeper.pos.z) < 1.7 && b.y < 2.7;
      const pastHim = (b.pos.x - keeper.pos.x) * d > 0.3;
      if (near || pastHim) {
        // The keeper gets to it: a catch, or a dive that pushes it away.
        if (keeper.catching > 0 || h.penalty === false && Math.abs(b.pos.z - keeper.pos.z) < 0.8 && b.y < 1.6) {
          const i = this.agents.indexOf(keeper);
          b.owner = i;
          b.held = true;
          b.shot = false;
          b.vel = { x: 0, z: 0 };
          b.vy = 0;
          this.touches++;
        } else {
          b.vel = { x: -d * 2.5, z: (Math.sign(b.pos.z) || 1) * 7 };
          b.vy = 3.5;
          b.shot = false;
          this.touches++;
        }
        this.finish(ph, ["save"]);
      }
      return;
    }
    if (h.kind === "miss" && Math.abs(b.pos.x) > L && !b.netted) {
      this.finish(ph, ["groan"]);
      return;
    }
    if (h.kind === "goal" && Math.abs(b.pos.x) > L + 0.5 && !b.netted) {
      // (Safety: a goal must count even if the ball clipped the frame.)
      this.finish(ph, ["net", "roar"]);
    }
  }

  private finish(ph: Extract<Phase, { kind: "scene" }>, cues: SoundCue[]) {
    if (ph.done) return;
    ph.done = true;
    this.cues.push(...cues);
    if (!ph.replay) this.outcomes++;
  }

  private end(ph: Extract<Phase, { kind: "scene" }>, after: number) {
    if (ph.t < after) return;
    for (const a of this.agents) a.dive = 0;
    const defending = other(ph.h.side);
    const keeper = this.team(defending).find((a) => a.isKeeper)!;
    const kIndex = this.agents.indexOf(keeper);
    if ((ph.h.kind === "save" || ph.h.kind === "miss") && !(this.ball.held && this.ball.owner === kIndex)) {
      // A goal kick (or the keeper gathers the rebound): the broadcast cuts to the restart.
      keeper.pos = { x: -dirOf(defending) * (PITCH.halfLength - 5), z: 0 };
      keeper.catching = 0;
      this.placeBall({ x: keeper.pos.x + dirOf(defending) * 0.6, z: 0 }, kIndex);
    }
    this.ball.shot = false;
    this.passTimer = 0.7;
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
    const flag = this.flagFor(ph);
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
      // The others trudge back to the centre circle; goalkeepers stay where they are.
      return a.isKeeper ? a.pos : { x: a.pos.x - d * 8, z: a.pos.z };
    }, 1.5, (a) => (a.side === ph.h.side ? 1 : 0.13));
    if (ph.t > T.celebrateEnd) {
      // Slow-motion replay: everyone back where they were, the move again (behind a wipe).
      this.camera = "replay";
      if (ph.snap) this.restore(ph.snap);
      else for (const a of this.agents) this.resetActions(a);
      const step = ph.snap ? ph.snapStep : 2;
      this.phase = {
        kind: "scene", h: ph.h, step, t: step === 0 ? 0.2 : 0, shooter: ph.shooter, target: ph.target, replay: true, aerial: ph.aerial,
        snap: ph.snap, snapStep: ph.snapStep, done: false, power: ph.power, dive: null, wait: 0.2,
      };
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

  /* ------------------------------------------------------------- movement */

  /** The referee keeps a good view of the play: a few metres behind it, off to the side. */
  private moveReferee(dt: number) {
    if (dt <= 0) return;
    const r = this.referee, b = this.ball.pos;
    const d = dirOf(this.possession);
    // After a goal he makes his way back to the centre circle.
    const t = this.phase.kind === "celebrate" ? { x: d * 4, z: -6 } : { x: clamp(b.x - d * 9, -PITCH.halfLength + 10, PITCH.halfLength - 10), z: clamp(b.z * 0.7 - 7, -PITCH.halfWidth + 6, PITCH.halfWidth - 6) };
    let vx = (t.x - r.pos.x) * 0.9, vz = (t.z - r.pos.z) * 0.9;
    const v = len(vx, vz), max = v > 7 ? 6.2 : 3.6;
    if (v < 1.2) vx = vz = 0;
    else if (v > max) { vx *= max / v; vz *= max / v; }
    for (const a of this.agents) {
      const dx = r.pos.x - a.pos.x, dz = r.pos.z - a.pos.z, q = len(dx, dz);
      if (q < 2 && q > 1e-3) { vx += (dx / q) * (2 - q) * 2; vz += (dz / q) * (2 - q) * 2; }
    }
    const k = Math.min(1, dt * 3);
    r.vel.x += (vx - r.vel.x) * k;
    r.vel.z += (vz - r.vel.z) * k;
    r.pos.x += r.vel.x * dt;
    r.pos.z += r.vel.z * dt;
    const s = len(r.vel.x, r.vel.z);
    const want = s > WATCH ? Math.atan2(-r.vel.z, r.vel.x) : Math.atan2(-(b.z - r.pos.z), b.x - r.pos.x);
    r.facing = wrap(r.facing + clamp(wrap(want - r.facing), -5 * dt, 5 * dt));
  }

  /**
   * Steering: each player accelerates towards their target (arriving gently), keeps a little
   * space from everyone else and turns smoothly. The player on the ball runs onto it after each
   * touch; the receiver of a pass runs to where he will meet it; a kicker gets to the ball first.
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
    const ball = this.ball;
    // A goalkeeper with the ball in his hands is left alone.
    const holder = ball.held && ball.owner !== null ? this.agents[ball.owner] : null;
    if (holder) {
      this.agents.forEach((a, i) => {
        const dx = a.pos.x - holder.pos.x, dz = a.pos.z - holder.pos.z, dd = len(dx, dz);
        if (a.side === holder.side || dd > 3 || dd < 1e-4) return;
        push[i * 2] += (dx / dd) * (3 - dd) * 4;
        push[i * 2 + 1] += (dz / dd) * (3 - dd) * 4;
      });
    }
    for (let i = 0; i < n; i++) {
      const a = this.agents[i];
      let factor = 1;
      // Going for the ball: arrive at its speed (no easing off just behind a rolling ball).
      let chase = this.chasers.includes(i);
      if (a.tackle > 0 || a.fall > 0 || a.catching > 0 || a.star) {
        // Sliding, on the ground or catching: keep gliding, slowing down.
        const drag = a.catching > 0 ? 6 : a.star ? 1.9 : 2.8;
        a.vel.x *= Math.max(0, 1 - dt * drag);
        a.vel.z *= Math.max(0, 1 - dt * drag);
      } else {
        let t = target(a);
        const isKicker = this.plan?.kicker === i;
        let withBall = false, onTime = 0;
        if (isKicker && !(ball.held && ball.owner === i)) {
          // Get to the ball, just behind it, and stay with it until the strike.
          const dir = a.aim ?? a.facing;
          t = { x: ball.pos.x - Math.cos(dir) * 0.3, z: ball.pos.z + Math.sin(dir) * 0.3 };
          chase = true;
          withBall = dist(a.pos, ball.pos) < 3;
        } else if (ball.owner === i && !ball.held) {
          // On the ball: run onto it after each touch, steering it towards where he is going.
          this.ownerAim = t;
          if (this.gap(a) > 0.45) {
            t = this.ballAhead(0.35);
            chase = true;
          }
        } else if (this.passTo?.agent === i && this.passTo.header) {
          // To meet a cross: at the right spot at the right moment, not before and not after.
          t = this.passTo.point;
          onTime = Math.max(0.03, this.arrivalIn);
        } else if (this.passTo?.agent === i) {
          // Receiving: to the meeting point, then onto the ball.
          const late = this.time - this.passTo.at > this.passTo.eta;
          t = late || dist(a.pos, ball.pos) < 3 ? this.ballAhead(late ? 0.35 : 0.15) : this.passTo.point;
          factor = 1.1;
          chase = late || dist(a.pos, ball.pos) < 3;
        }
        const onBall = ball.owner === i && !ball.held;
        const heading = a.kick > 0 && a.kickKind === "header"; // on the run, up to the ball
        if (a.kick > KICK_TIME && !isKicker && !onBall && !heading) factor *= 0.1; // planted for a kick
        else if (a.kick > 0 && !isKicker && !heading) factor *= 0.35;
        const dx = t.x - a.pos.x, dz = t.z - a.pos.z;
        const dd = len(dx, dz);
        const max = Math.min(TOP, (a.isKeeper ? 5.5 : RUN) * pace * boost(a) * factor);
        const speed = Math.min(max, dd * 1.9 + (chase ? len(ball.vel.x, ball.vel.z) + 1 : 0));
        let tvx = (dd > 0.05 ? (dx / dd) * speed : 0) + push[i * 2];
        let tvz = (dd > 0.05 ? (dz / dd) * speed : 0) + push[i * 2 + 1];
        if (withBall) {
          tvx = ball.vel.x + dx * 4.5;
          tvz = ball.vel.z + dz * 4.5;
          const v = len(tvx, tvz);
          if (v > TOP) { tvx *= TOP / v; tvz *= TOP / v; }
        }
        if (onTime > 0) {
          const v = Math.min(8, dd / onTime);
          tvx = dd > 0.02 ? (dx / dd) * v : 0;
          tvz = dd > 0.02 ? (dz / dd) * v : 0;
          chase = true;
        }
        // Legs have limits: a player builds up speed, and needs a few steps to stop or turn.
        const accel = Math.min(1, dt * 4.6);
        let ax = (tvx - a.vel.x) * accel, az = (tvz - a.vel.z) * accel;
        const most = (chase || a.isKeeper ? 14 : 10) * dt, dv = len(ax, az);
        if (dv > most) { ax *= most / dv; az *= most / dv; }
        a.vel.x += ax;
        a.vel.z += az;
      }
      a.pos.x = clamp(a.pos.x + a.vel.x * dt, -PITCH.halfLength - 1, PITCH.halfLength + 1);
      a.pos.z = clamp(a.pos.z + a.vel.z * dt, -PITCH.halfWidth - 1, PITCH.halfWidth + 1);
      // Kicking: the body turns to where the ball is going.
      if (a.aim !== null && (a.kick > 0 || a.tackle > 0 || dist(a.pos, ball.pos) < 1.6)) {
        a.facing = wrap(a.facing + clamp(wrap(a.aim - a.facing), -8.5 * dt, 8.5 * dt));
        continue;
      }
      if (a.kick > 0 || a.tackle > 0 || a.fall > 0 || a.dive || a.catching > 0) continue; // keep facing the action
      const v = len(a.vel.x, a.vel.z);
      // Defenders (and goalkeepers) keep an eye on the ball unless they have to run.
      const watching = ball.owner !== i && (a.isKeeper ? v < 4.5 : inPlay && a.side !== this.possession && v < WATCH);
      const toBall = Math.atan2(-(ball.pos.z - a.pos.z), ball.pos.x - a.pos.x);
      const want = v > 0.8 && !watching ? Math.atan2(-a.vel.z, a.vel.x) : toBall;
      const turn = wrap(want - a.facing);
      const rate = (v > 0.8 ? 7 : 3.5) * dt;
      a.facing = wrap(a.facing + clamp(turn, -rate, rate));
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
    if (LOST[detail]) return { kind: "blocked", side: e.side, scorer: e.player, penalty: false, how: LOST[detail] };
    return { kind: "miss", side: e.side, scorer: e.player, penalty: detail === "Penalty missed" };
  }
  return null;
}
