/**
 * A match the user plays by hand. Nothing in it is decided beforehand: players run, pass, tackle
 * and shoot, the ball obeys physics, and a goal is a goal because the ball crossed the line. The
 * user steers one home player at a time (the one on the ball, or the best placed to win it); the
 * computer moves everybody else (`brain.ts`, `keeper.ts`). In a live match (`two`) a second user
 * does the same for the visitors: `hands` holds what each of them does. Or several friends play in the
 * home team, one man each (`crew`).
 *
 * It moves in fixed steps (`TICK`) and takes one whole number of input per step, so a match can be
 * played again exactly from its seed and the `Tape` of each user. Pure TypeScript, no rendering: the 3D
 * view reads it as a `Stage`.
 *
 * World as in the director: x along the pitch (home attacks +x), z across (+z towards the viewer).
 */
import {
  BALL_REST, basePosition, FALL_TIME, KICK_TIME, restingBall, SKILL_MOVES, TACKLE_TIME,
  type Agent, type Ball, type CameraMode, type KickKind, type Side, type SkillMove, type SoundCue, type Vec,
} from "../match3d/director";
import { PITCHES, type Format, type Pitch } from "../match3d/pitch";
import type { Pointer, Stage, Touch } from "../match3d/stage";
import { arrival, flight, flightTo, predict, roll, rolling, soon, TICK, type Point } from "./ball";
import { attackerFor, carry, choosePass, plan, press, restartBy, space } from "./brain";
import { A, B, DOWN, IDLE, LEFT, RIGHT, SPRINT, UP, X, Y, type Tap } from "./controls";
import { Hands, type Order } from "./hands";
import { finishSave, keepGoal, readCross, readTime } from "./keeper";
import { beyond, cardFor, EXTRA, FREE_FROM, LAWS, MOST_GOALS, offsideLine, type Booking, type Card, type Laws } from "./laws";
import { ahead, clamp, Dice, dist, facingOf, len, mix, PI, unit, wrap } from "./maths";
import { MATES, MINDS, noDeeds, other, skillOf, type Body, type Deeds, type Level, type Mind, type PlayCard, type PlayTeam } from "./team";

/** A ball this close to his foot is his (metres); this close the foot gets to it in his stride, and this close when he stretches for it. */
const REACH = 0.62, TOUCH = 0.46, STRETCH = 0.6;
/** The user's tackle: from this far away he still gets to the ball with one long step, or by throwing himself into it (metres from his foot). */
const LUNGE = 1.2, LEAP = 1.9;
/** Sprinting this close to the man on the ball the user's man goes for him by himself; with the stick at rest already from this far away (metres). */
const CLOSE = 4.5, NEAR = 25;
/** Nobody gets a foot to the ball in no time: a touch that was not planned takes this long (seconds). */
const QUICK = 0.067;
/** At the strike the ball lies this far in front of the kicker, and this far to the side of his kicking foot (metres). */
const STANCE = { ahead: 0.5, side: 0.16 };
/** One step when running at `v` m/s takes this long (seconds): he touches the ball in the rhythm of his legs. */
const stepTime = (v: number) => 0.51 - 0.0475 * v + 0.002 * v * v;
/** How long each skill move takes (seconds), and how much more grip he has meanwhile to stop and to turn. */
const MOVES: Record<SkillMove, { time: number; grip: number }> = {
  spin: { time: 0.62, grip: 1 }, cut: { time: 0.42, grip: 1.7 }, drag: { time: 0.5, grip: 1.7 }, knock: { time: 0.6, grip: 1.25 }, step: { time: 0.6, grip: 1 },
};
/** The slide itself (seconds of TACKLE_TIME); the rest is getting up. */
const SLIDE = 0.65;
/** Holding the button this long gives a full-power shot / the longest pass; shorter than TAP the nearest man in that direction will do. */
const FULL = 0.8, TAP = 0.22;
/** From the start of the swing to the contact (seconds): the leg has to go back before it comes through. */
const SWING = { pass: 0.18, chip: 0.25, shot: 0.3, penalty: 0.66, header: 0.36, volley: 0.22, keeper: 0.42, punt: 0.36, finesse: 0.3, power: 0.52 } as const;
/** A pass asked for with a finger on the man waits this long for a second tap (then it goes over everybody's head); and so long the leg goes back for a shot that never comes. */
const TAPPED = 0.26, FEINT = 0.24;
/** What kind of pass a button asks for: into the space in front of the man, through the air, struck hard; and how far (held longer: further). `k`: the scale of the pitch. */
const passFor = (key: number, t: number, flick: number, k: number) => {
  const high = flick === UP || flick === LEFT;
  return { into: key === Y, high, firm: flick === LEFT || flick === RIGHT, far: t > TAP ? ((high ? 14 : 10) + ((Math.min(t, FULL) - TAP) / (FULL - TAP)) * 27) * k : undefined };
};
/** How a ball is played to a team-mate: into the space in front of him, hard, and then the passer runs on. */
type PassWay = { into?: boolean; firm?: boolean; go?: boolean; windup?: number; kind?: KickKind };
/** UP over the goalkeeper, DOWN round him with the inside of the foot, RIGHT as hard as he can. */
type ShotWay = { style?: number; windup?: number; kind?: KickKind };
/** A goal is shown again: from this long before it, at this part of normal speed. */
const REPLAY = { before: 3.4, after: 0.5, speed: 0.45 };

/** `by` and `mate`: the scorer and the man who set him up (index; −1 = nobody). */
export type Goal = { side: Side; minute: number; name: string; assist: string | null; own: boolean; penalty: boolean; by: number; mate: number };
/** What else is worth telling: a save, a shot that went just wide or hit the woodwork, a card. */
export type Note = { minute: number; kind: "save" | "chance" | "yellow_card" | "red_card"; by: number; text: string };
export type Stats = { shots: number; onTarget: number; passes: number; found: number; won: number; saves: number; corners: number; fouls: number; offsides: number; yellow: number; red: number; ball: number };

export type RestartKind = "kickoff" | "throw" | "corner" | "goalkick" | "free" | "penalty";
export type Restart = { kind: RestartKind; side: Side; spot: Vec; taker: number };

type Phase =
  | { kind: "line-up" }
  | { kind: "ceremony"; t: number }
  | { kind: "play" }
  | { kind: "dead"; t: number; next: Omit<Restart, "taker">; card: Booking | null }
  | { kind: "card"; t: number; next: Omit<Restart, "taker">; card: Booking }
  | { kind: "restart"; t: number; r: Restart }
  | { kind: "goal"; t: number; side: Side; scorer: number; flag: Vec }
  | { kind: "replay"; at: number; end: number; side: Side; scorer: number }
  | { kind: "half"; t: number }
  | { kind: "over"; t: number };

export type GameOptions = {
  home: PlayTeam;
  away: PlayTeam;
  seed: number;
  level: Level;
  /** Seconds of play in each half (match time: see PACE). */
  half: number;
  /** Offside, golden goal, first to N (left out: `LAWS`). */
  laws?: Laws;
  /** How many play, and on which pitch (left out: 11 v 11). */
  format?: Format;
  /** The home user plays one man for the whole match (his place on the team sheet), and the computer the ten others. */
  pro?: number;
  /** Friends in the home team: each plays one man for the whole match, and the computer the others. Their places on the team sheet; `seat` is the one at this screen. */
  crew?: readonly number[];
  seat?: number;
  /** The computer plays the home side as well (tests). */
  auto?: boolean;
  /** A live match: the visitors have a user, too. Then `level` means nothing, and both sides' team-mates are equally good. */
  two?: boolean;
  /** Whose screen this is. It decides what is shown and heard, never what happens. */
  viewer?: Side;
  /** Nobody is watching (the match is only played again to see how it ends): no film, no pictures in between. The match itself is the same. */
  unseen?: boolean;
};

/** Match seconds per real second: a touch faster than life, as on television games. */
export const PACE = 1.15;

/** In a live match this long after losing the ball a team-mate helps to win it back (seconds); and the break ends by itself. */
const HELP = 3.5, BREAK = 12;
/** So long the referee holds a card up (seconds). */
const SHOWN = 2.7;
/** What the tactic does: metres further up the pitch, or further back. */
const PUSH = { defensive: -4, balanced: 0, attacking: 4 } as const;

const newStats = (): Stats => ({ shots: 0, onTarget: 0, passes: 0, found: 0, won: 0, saves: 0, corners: 0, fouls: 0, offsides: 0, yellow: 0, red: 0, ball: 0 });
/** Numbers kept per player and tick for the replay of a goal. */
const KEPT = 17, TAIL = 11, FRAMES = 60 * 6;

export class Game implements Stage {
  readonly agents: Agent[];
  readonly referee: Agent;
  readonly ball: Ball = restingBall({ x: 0, z: 0 });
  readonly bodies: Body[];
  readonly dice: Dice;
  camera: CameraMode = "line-up";
  possession: Side = "home";
  /** When the side that has the ball won it. */
  won = 0;
  sinceGoal = 999;
  cuts = 0;
  receiver = -1;
  timeScale = 1;

  readonly score = { home: 0, away: 0 };
  readonly goals: Goal[] = [];
  readonly notes: Note[] = [];
  readonly stats: Record<Side, Stats> = { home: newStats(), away: newStats() };
  /** 3 = extra time, until the golden goal. */
  half: 1 | 2 | 3 = 1;
  /** Steps played so far, seconds of the match so far, and seconds of the current half that count. */
  tick = 0;
  now = 0;
  played = 0;
  /** The user who has the whole side; null where the computer plays, or friends (`crew`), one man each. */
  readonly hands: Record<Side, Hands | null>;
  readonly crew: readonly Hands[];
  /** All of them: home first. */
  readonly users: readonly Hands[];
  /** With the computer on both sides somebody may still press a button to go on. */
  private readonly onlooker = new Hands("home", 0);
  /** Whose screen this is: `me`, `mate`, `charging` … below are about this user. */
  readonly viewer: Side;
  private readonly seat: number;
  /** What the last thing that happened was, for the screen. */
  news: { id: number; text: string; sub: string | null; tone: "goal" | "good" | "plain"; card?: Card } = { id: 0, text: "", sub: null, tone: "plain" };

  /** The path of a free ball, and who of each side can get to it first (refreshed ten times a second). */
  path: Point[] = [];
  first: Record<Side, { i: number; at: Point } | null> = { home: null, away: null };
  /** The shot on its way to goal: whose, and when the goalkeeper has read it. */
  shot: { by: number; penalty: boolean; read: number; over: boolean } | null = null;
  /** Last player to touch the ball, and when he struck it. */
  last = 0;
  private struck = 0;
  /** Who was offside when the ball was last played by a team-mate: he must not touch it. */
  private readonly flagged = new Set<number>();
  struckAt: Vec = { x: 0, z: 0 };

  private phase: Phase = { kind: "line-up" };
  /** A kick on its way: who, when the foot meets the ball, and where he stands then (measured from the ball). */
  private swing: { by: number; at: number; go: () => void; x: number; z: number; way: number } | null = null;
  /** A leg that has gone in for the ball at an opponent's feet: whose, against whom, and when it is there. */
  private jab: { by: number; on: number; at: number; hard: boolean } | null = null;
  /** The high ball that is coming down: who goes up for it (−1 = nobody yet), and the defender who runs there too. */
  private leaper = -1;
  rival = -1;
  /** The touch shown in the replay of a goal. */
  private filmTouch: Touch | null = null;
  private meetAt = Infinity;
  /** A ball into the space in front of him: when he is to run onto it. */
  private onto = 0;
  /** The defender who is dealing with the man on the ball, for each side (−1 when none). */
  readonly presser: Record<Side, number> = { home: -1, away: -1 };
  /** A penalty against a user: the corner he sends his goalkeeper to (−1, 1 along z; 0 = waits; null = the goalkeeper decides). */
  guess: number | null = null;
  private passer = -1;
  private assist = -1;
  private cues: SoundCue[] = [];
  private readonly options: GameOptions;
  private readonly half0: number;
  private readonly minds: Record<Side, Mind>;
  private readonly unseen: boolean;
  /** How much further up the pitch each side plays than usual (metres). */
  readonly push: Record<Side, number>;
  readonly laws: Laws;
  readonly pitch: Pitch;
  /** Half the pitch's length and width, half the goal's width, and the scale of distances in the tactics (1 = the full pitch). */
  readonly L: number;
  readonly W: number;
  readonly G: number;
  readonly k: number;
  /** From further away nobody scores: there A is a long ball forward. */
  readonly range: number;
  /** … and at a free kick. */
  readonly freeRange: number;
  /** The outfield players of each side who are on the pitch. */
  private men: Record<Side, Body[]> = { home: [], away: [] };
  private readonly film: Float32Array;
  private filmed = 0;
  /** Where the last cut in the film is: a replay does not go back beyond it. */
  private sceneFrom = 0;
  private readonly before = new Float64Array(23 * 3 + 3);
  private readonly after = new Float64Array(23 * 3 + 3);
  private blended = false;

  constructor(o: GameOptions) {
    this.options = o;
    const pitch = (this.pitch = PITCHES[o.format ?? "11v11"]), n = pitch.men;
    this.L = pitch.halfLength;
    this.W = pitch.halfWidth;
    this.G = pitch.goalHalf;
    this.k = pitch.scale;
    this.range = Math.min(38, 1.1 * this.L);
    this.freeRange = Math.min(32, 0.95 * this.L);
    this.dice = new Dice(o.seed);
    this.half0 = o.half;
    this.crew = (o.crew ?? []).map((i) => new Hands("home", i, true));
    this.hands = { home: o.auto || o.crew ? null : new Hands("home", o.pro ?? 0, o.pro !== undefined), away: o.two ? new Hands("away", n) : null };
    this.users = [...this.crew, this.hands.home, this.hands.away].filter((h) => h !== null);
    this.viewer = o.viewer ?? "home";
    this.seat = o.seat ?? 0;
    this.unseen = Boolean(o.unseen);
    this.film = new Float32Array(o.unseen ? 0 : FRAMES * (2 * n * KEPT + TAIL));
    this.laws = o.laws ?? LAWS;
    this.minds = { home: MATES, away: o.two ? MATES : MINDS[o.level] };
    this.push = { home: PUSH[o.home.tactic ?? "balanced"], away: PUSH[o.away.tactic ?? "balanced"] };
    const agent = (side: Side, i: number, name: string, base: Vec, card?: PlayCard): Agent => ({
      side, index: i, number: card?.number ?? i + 1, look: card?.look, name, isKeeper: i === 0, base, pos: { ...base }, vel: { x: 0, z: 0 }, facing: side === "home" ? 0 : PI,
      dive: 0, celebrate: false, star: false, kick: 0, kickKind: "pass", aim: null, contactIn: 0, foot: -1, poke: 0, tackle: 0, skill: 0, fall: 0, catching: 0, reachY: 1.1, off: false, card: null,
      seed: ((i + 1) * 2.399 + (side === "home" ? 0 : 1.3)) % (PI * 2),
    });
    const team = (side: Side, t: PlayTeam) => t.cards.slice(0, n).map((c, i): Body => ({
      i: (side === "home" ? 0 : n) + i, side, dir: side === "home" ? 1 : -1, skill: skillOf(c), foot: c.foot ? (c.foot === "left" ? 1 : -1) : i % 4 === 3 ? 1 : -1, onlyFoot: c.foot ? 0.24 : 0.1,
      a: agent(side, i, c.name, basePosition(t.slots[i], side, pitch), c), line: clamp((t.slots[i].y - 20) / 62, 0, 1),
      energy: 1, want: { x: 0, z: 0 }, wish: { x: 0, z: 0 }, spot: { x: 0, z: 0 }, pace: 0, watch: false, job: null, dash: 0, from: -1, touchAt: 0, trap: null, quick: false, duelAt: 0, skillAt: 0, knock: 0, slowTill: 0,
      thinkAt: 0, heading: { x: side === "home" ? 1 : -1, z: 0 }, waited: 0, goTill: 0, slide: null, save: null, away: false, card: null, out: false, did: noDeeds(),
    }));
    this.bodies = [...team("home", o.home), ...team("away", o.away)];
    this.agents = this.bodies.map((b) => b.a);
    this.lineUp();
    this.referee = { ...agent("home", 1, "Referee", { x: 0, z: 0 }), index: 99, number: 0 };
    // Before the match: both teams side by side with the referee, facing the main stand.
    for (const { a, dir } of this.bodies) Object.assign(a, { pos: { x: -dir * (1.5 + a.index * 0.92), z: pitch.lineUp }, facing: -PI / 2 });
    Object.assign(this.referee, { pos: { x: 0, z: pitch.lineUp }, facing: -PI / 2 });
    this.ball.pos = { x: 0.32, z: pitch.lineUp + 0.25 };
  }

  private lineUp() {
    const men = (side: Side) => this.bodies.filter((b) => b.side === side && !b.a.isKeeper && !b.out);
    this.men = { home: men("home"), away: men("away") };
  }

  /** The same two teams once more, from the line-up on (another level, another length, a new seed …). The 3D view stays as it is. */
  again(changes: Partial<Omit<GameOptions, "home">>) {
    this.unblend();
    const fresh = new Game({ ...this.options, ...changes }), { agents, bodies, referee, ball, cuts, news } = this;
    fresh.agents.forEach((a, i) => Object.assign(agents[i], a));
    fresh.bodies.forEach((b, i) => Object.assign(bodies[i], b, { a: agents[i] }));
    Object.assign(referee, fresh.referee);
    Object.assign(ball, fresh.ball);
    Object.assign(this, fresh, { agents, bodies, referee, ball, cuts: cuts + 1, news: { ...fresh.news, id: news.id } });
    this.lineUp();
  }

  /* ----------------------------------------------- what the 3D view reads */

  get liningUp() {
    return this.phase.kind === "line-up";
  }
  readonly inFocus = false;
  get ballFast() {
    return this.ball.shot && len(this.ball.vel.x, this.ball.vel.z) > 12;
  }
  get arrivalIn() {
    return this.receiver < 0 ? Infinity : Math.max(0, this.meetAt - this.now);
  }
  carrier() {
    return this.ball.owner === null ? null : this.agents[this.ball.owner];
  }
  get hero() {
    const p = this.phase;
    return p.kind === "goal" || p.kind === "replay" ? this.agents[p.scorer] : p.kind === "card" ? this.agents[p.card.by] : this.carrier();
  }
  get party() {
    return this.phase.kind === "goal" ? this.phase.flag : null;
  }
  get booked() {
    return this.phase.kind === "card" ? this.phase.card.by : null;
  }
  get pointer(): Pointer | null {
    const k = this.phase.kind, { mate } = this;
    return !this.own?.there || (k !== "play" && k !== "restart") ? null : {
      player: this.me, mate, offside: mate >= 0 && this.offside(this.bodies[mate]), stays: this.pro, stranded: this.stranded, calling: this.calling,
      ...(this.crew.length > 1 && { friends: this.crew.filter((h) => h !== this.own && h.there).map((h) => ({ player: h.me, calling: h.call !== null })) }),
    };
  }

  /* -------------------------------------------------- what the page reads */

  /** The user at this screen. */
  private get own(): Hands | null {
    return this.crew[this.seat] ?? this.hands[this.viewer];
  }
  /** The player they have, and the team-mate their next pass goes to (−1 when none). */
  get me() {
    return this.own?.me ?? 0;
  }
  set me(i: number) {
    this.own!.me = i;
  }
  get mate() {
    return this.own?.mate ?? -1;
  }

  /** The user at this screen plays one man, not the whole team. */
  get pro() {
    return this.own?.pro ?? false;
  }
  /** The ball is at his feet or on its way to him. */
  get onBall() {
    return this.ball.owner === this.me || (this.ball.owner === null && this.receiver === this.me);
  }
  /** He is calling for the ball. */
  get calling() {
    return Boolean(this.own?.call);
  }
  /** He has called in vain: an opponent is in the way. */
  get covered() {
    const h = this.own;
    return Boolean(h?.pro) && this.now - h!.missed < 1.6;
  }
  /** Where he stands he must not be given the ball. */
  get stranded() {
    return this.pro && this.phase.kind === "play" && this.attacking && this.ball.owner !== this.me && this.receiver !== this.me && this.offside(this.bodies[this.me]);
  }

  get state(): Phase["kind"] {
    return this.phase.kind;
  }
  /** The free kick, throw-in … being taken, or null. */
  get restart(): Restart | null {
    return this.phase.kind === "restart" ? this.phase.r : null;
  }
  get minute() {
    return Math.min(this.half === 3 ? 30 : 45, Math.floor((this.played / this.half0) * 45)) + (this.half - 1) * 45;
  }
  /** How far the shot or the long pass is charged (0–1), and which button. */
  get charging() {
    const c = this.own?.charge;
    return c ? { key: c.key, part: Math.min(1, c.t / FULL) } : null;
  }
  /** Seconds after losing the ball until a team-mate helps the user to win it back. */
  get help() {
    return this.hands.away ? HELP : this.minds.away.help;
  }
  /** The user's side has the ball (or a pass is on its way to one of them). */
  get attacking() {
    return this.possession === this.viewer;
  }
  takeCues(): SoundCue[] {
    const c = this.cues;
    this.cues = [];
    return c;
  }

  /** One more for him and for his side. */
  count(b: Body, what: keyof Deeds) {
    this.stats[b.side][what]++;
    b.did[what]++;
  }
  private note(kind: Note["kind"], by: number, text: string) {
    this.notes.push({ minute: this.minuteOf(), kind, by, text });
  }
  /** The minute for the record: the first one of a half is the 1st or the 46th. */
  private minuteOf() {
    return Math.max((this.half - 1) * 45 + 1, this.minute);
  }

  /* --------------------------------------------- facts for the computer */

  /** Somebody is about to strike the ball. */
  get busy() {
    return this.swing !== null;
  }
  shooting(b: Body) {
    return this.swing?.by === b.i && b.a.kickKind !== "pass" && b.a.kickKind !== "chip";
  }
  mind(b: Body): Mind {
    return this.minds[b.side];
  }
  mindOf(side: Side): Mind {
    return this.minds[side];
  }
  /** Where the other side still believes the ball to be while a pass has only just been struck; null once they have read it. */
  unread(side: Side): Vec | null {
    return this.ball.owner === null && this.bodies[this.last].side !== side && this.now - this.struck < this.minds[side].react ? this.struckAt : null;
  }
  /** The side's outfield players on the pitch. */
  outfield(side: Side): readonly Body[] {
    return this.men[side];
  }
  keeper(side: Side) {
    return this.bodies[side === "home" ? 0 : this.pitch.men];
  }
  /** He must not get the ball from a team-mate where he is standing now. */
  offside(b: Body, line = this.offsideAt(b.side)) {
    return beyond(b, line);
  }
  /** How far forward this side may stand (see `offsideLine`); Infinity when nobody can be offside. */
  offsideAt(side: Side) {
    if (!this.laws.offside || (this.phase.kind === "restart" && FREE_FROM.includes(this.phase.r.kind))) return Infinity;
    return offsideLine(this, side);
  }
  /** The user who has this player right now, or null. */
  handOf(b: Body): Hands | null {
    for (const h of this.users) if (h.me === b.i && h.there) return h;
    return null;
  }
  byHand(b: Body) {
    return this.handOf(b) !== null;
  }
  /** Those on this side who play one man for the whole match. */
  pros(side: Side): Hands[] {
    return this.users.filter((h) => h.side === side && h.pro && h.there);
  }
  /** The user moves him himself. (Let go, he stands for a moment, and then he does what the plan says.) */
  led(h: Hands) {
    return !h.pro || this.now - h.led < 0.8;
  }
  /** Somebody on this man's side calls for the ball: who, and where he wants it. */
  asked(p: Body): { by: Body; ahead: boolean } | null {
    // (Of several the one who called last.)
    const h = this.pros(p.side).filter((q) => q.call && q.me !== p.i).sort((q, r) => r.call!.till - q.call!.till)[0];
    return h ? { by: this.bodies[h.me], ahead: h.call!.ahead } : null;
  }
  nearest(list: readonly Body[], p: Vec): Body | null {
    let best: Body | null = null, bd = Infinity;
    for (const b of list) {
      const d = dist(b.a.pos, p);
      if (d < bd) [bd, best] = [d, b];
    }
    return best;
  }
  /** How hard an opponent is pressing him: 0 = free, 1 = on his toes. */
  pressure(b: Body) {
    const foe = this.nearest(this.outfield(other(b.side)), b.a.pos);
    return foe ? clamp(1 - (dist(foe.a.pos, b.a.pos) - 0.8) / 2.4, 0, 1) : 0;
  }
  topSpeed(b: Body) {
    const mind = this.byHand(b) ? 1 : this.mind(b).speed;
    // (Nobody runs as fast with the ball as without it.)
    return b.skill.sprint * mind * (0.86 + 0.14 * b.energy) * (this.ball.owner === b.i ? 0.87 : 1);
  }
  /** Seconds he needs to get to a point. */
  timeTo(b: Body, p: Vec) {
    const dx = p.x - b.a.pos.x, dz = p.z - b.a.pos.z, d = len(dx, dz);
    if (d < 0.5) return 0;
    const v = this.topSpeed(b) * 0.95, along = (b.a.vel.x * dx + b.a.vel.z * dz) / d;
    return (d - 0.5) / v + clamp((v - along) / (2 * b.skill.grip), 0, 0.7) + Math.max(0, b.a.fall, b.a.tackle, b.slowTill - this.now) * 0.6;
  }
  /** The first point of the ball's way he can reach in time, at a height he can play it. */
  earliest(b: Body, high = 1.0): Point | null {
    for (let i = 0; i < this.path.length; i += 2) {
      const p = this.path[i];
      if (p.y <= high && Math.abs(p.x) < this.L + 1 && Math.abs(p.z) < this.W + 1 && this.timeTo(b, p) <= p.t) return p;
    }
    const end = this.path[this.path.length - 1];
    return end && end.v < 0.5 && Math.abs(end.x) < this.L && Math.abs(end.z) < this.W ? { ...end, t: Math.max(end.t, this.timeTo(b, end)) } : null;
  }

  /* -------------------------------------------------------------- a step */

  /** The teams leave the line-up and take their places. */
  start() {
    if (this.phase.kind === "line-up") this.kickOffCeremony();
  }

  /** On with it after the break; now the visitors kick off (and the home side in extra time). */
  secondHalf() {
    if (this.phase.kind !== "half") return;
    this.half = this.half === 1 ? 2 : 3;
    this.played = 0;
    this.place({ kind: "kickoff", side: this.half === 2 ? "away" : "home", spot: { x: 0, z: 0 } });
  }

  /** One tick with the input of the home user (of all the friends in the home team, in the order of `crew`), and of the visitors' user if there is one (see `controls.ts`). */
  step(home: number | readonly number[], away = IDLE) {
    this.unblend();
    if (typeof home === "number") (this.hands.home ?? this.onlooker).read(home);
    else this.crew.forEach((h, i) => h.read(home[i]));
    this.hands.away?.read(away);
    this.remember();
    if (this.phase.kind === "line-up") return;
    const any = this.agreed();
    this.tick++;
    if (this.phase.kind === "replay") return this.replayStep(any);
    this.now += TICK;
    this.sinceGoal += TICK;
    for (const b of this.bodies) this.tire(b);

    const ph = this.phase;
    switch (ph.kind) {
      case "ceremony":
        if ((ph.t += TICK) - TICK < 3.1 && ph.t >= 3.1) this.cues.push("whistle");
        if (ph.t > 3.4 || (any && this.users.length < 2 && ph.t > 0.4)) this.place({ kind: "kickoff", side: "home", spot: { x: 0, z: 0 } });
        break;
      case "play":
        this.playStep();
        break;
      case "dead":
        ph.t += TICK;
        this.letGo();
        this.runAll(0.5);
        this.landings();
        this.rollBall();
        if (ph.t > 0.75) {
          if (ph.card) this.book(ph.card, ph.next);
          else this.place(ph.next);
        }
        break;
      case "card":
        ph.t += TICK;
        this.letGo();
        this.referee.card = ph.t > 0.45 && ph.t < SHOWN - 0.35 ? ph.card.card : null;
        if (ph.t > SHOWN || (any && ph.t > 0.7)) {
          this.referee.card = null;
          if (ph.card.card === "red") this.sendOff(this.bodies[ph.card.by]);
          this.place(ph.next);
        }
        break;
      case "restart":
        this.restartStep(ph);
        break;
      case "goal":
        this.celebrate(ph, any);
        break;
      case "half":
        ph.t += TICK;
        this.letGo();
        this.runAll(0.25);
        this.landings();
        if (ph.t > 0.8 && (any || (this.users.length > 1 && ph.t > BREAK))) this.secondHalf();
        break;
      case "over":
        ph.t += TICK;
        this.letGo();
        this.runAll(0.25);
        this.landings();
        break;
    }
    if (this.phase.kind !== "card") this.moveReferee();
    this.record();
  }

  /**
   * Somebody wants to go on. Alone against the computer that is a button pressed in this step; where
   * several play all of them have to ask for it, one after the other if they like (forgotten when play goes on).
   */
  private agreed() {
    if (this.users.length < 2) return (this.users[0] ?? this.onlooker).tapped;
    const waiting = this.phase.kind === "goal" || this.phase.kind === "replay" || this.phase.kind === "half" || this.phase.kind === "card";
    for (const h of this.users) h.onward = waiting && (h.onward || h.tapped);
    const here = this.users.filter((h) => !h.gone);
    return here.length > 0 && here.every((h) => h.onward);
  }

  /** Nobody is steered while the ball is dead. */
  private letGo() {
    for (const h of this.users) h.steered = false;
  }
  /** Whatever anybody was about to kick is off. */
  private drop() {
    for (const h of this.users) h.drop();
  }

  /** The goalkeepers finish their dives after the whistle too. */
  private landings() {
    for (const side of ["home", "away"] as const) finishSave(this, this.keeper(side));
  }

  private kickOffCeremony() {
    this.shapeUp("home", { x: 0, z: 0 }, "kickoff");
    this.camera = "kickoff";
    this.phase = { kind: "ceremony", t: 0 };
    this.remember();
  }

  private tire(b: Body) {
    const a = b.a;
    a.kick = Math.max(0, a.kick - TICK);
    a.tackle = Math.max(0, a.tackle - TICK);
    a.fall = Math.max(0, a.fall - TICK);
    a.catching = Math.max(0, a.catching - TICK);
    a.skill = Math.max(0, a.skill - TICK);
    a.poke = Math.max(0, a.poke! - TICK);
    if (a.kick === 0 && a.tackle < TACKLE_TIME - 0.3) a.aim = null;
    if (a.tackle === 0) b.slide = null;
    const v = len(a.vel.x, a.vel.z);
    b.energy = clamp(b.energy + (v > b.skill.run + 0.5 ? -0.036 : v < 3 ? 0.03 : 0.012) * TICK, 0, 1);
  }

  /* ----------------------------------------------------------- open play */

  private playStep() {
    this.played += TICK;
    this.stats[this.possession].ball += TICK;
    // The camera behind the taker stays until the penalty is decided.
    if (this.camera === "penalty" && (!this.shot || this.now - this.struck > 1.6)) this.camera = "broadcast";
    if (this.tick % 6 === 0) this.lookAround();
    for (const h of this.users) this.command(h);
    this.runAll(1);
    for (const side of ["home", "away"] as const) keepGoal(this, this.keeper(side));
    this.handleBall();
    if (this.phase.kind !== "play") return;
    this.rollBall();
    this.rules();
  }

  /** Ten times a second: where is a free ball going, who gets there first, and what does everybody do? */
  private lookAround() {
    const b = this.ball;
    this.path = b.owner === null ? predict(b, 3.4, this.pitch) : [];
    for (const side of ["home", "away"] as const) {
      this.first[side] = null;
      if (b.owner !== null) continue;
      let best: { i: number; at: Point } | null = null;
      for (const p of [this.keeper(side), ...this.men[side]]) {
        // (Who is offside leaves the ball alone, unless it was meant for him.)
        if (this.flagged.has(p.i) && p.i !== this.receiver) continue;
        if (p.a.isKeeper && (b.shot || Math.abs(b.pos.x + p.dir * this.L) > 26 * this.k)) continue;
        const at = this.earliest(p, p.i === this.receiver ? 1.3 : 1.0);
        if (at && (!best || at.t < best.at.t)) best = { i: p.i, at };
      }
      this.first[side] = best;
    }
    if (this.receiver >= 0 && b.owner === null && !this.swing) {
      // The receiver of a pass runs to where he can meet it (a cross is met in the air: see `cross`).
      const r = this.bodies[this.receiver], at = this.earliest(r, 1.3);
      if (!at || (at.t > 2.6 && this.first[r.side]?.i !== r.i)) this.receiver = -1;
      else if (!this.aerial) {
        // Played into the space in front of him he runs on, as far as he can without somebody else getting there first.
        const until = Math.min(this.onto - this.now, (this.first[other(r.side)]?.at.t ?? 9) - 0.25), on = until > at.t ? this.path.find((q) => q.t >= until) : undefined;
        this.meetAt = this.now + (on && on.y < 1.3 && Math.abs(on.x) < this.L && Math.abs(on.z) < this.W && this.timeTo(r, on) < on.t + 0.1 ? on.t : at.t);
      }
    }
    if (this.crossing) this.rival = this.challenger();
    for (const h of this.users) this.followPlay(h);
    plan(this);
  }

  /** A high ball comes into the box: the defender who gets there best (not one whom a user is leading somewhere). */
  private challenger() {
    let best = -1, bt = Infinity;
    for (const p of this.outfield(other(this.bodies[this.last].side))) {
      if (p.a.fall > 0 || this.handOf(p)?.pointing()) continue;
      const t = this.timeTo(p, this.meeting) - (p.i === this.rival ? 0.2 : 0);
      if (t < bt) [bt, best] = [t, p.i];
    }
    return best;
  }

  /**
   * Without the ball the user gets the player who can do most about it: at once when the ball is
   * lost, later only when it really helps. A man he is steering is not taken from him unless the
   * play is far away from that man.
   */
  private followPlay(h: Hands) {
    if (this.ball.held || h.pro) return;
    const b = this.ball, me = this.bodies[h.me], first = this.first[h.side];
    if (b.owner !== null && this.bodies[b.owner].side === h.side) return;
    if (this.receiver >= 0 && this.bodies[this.receiver].side === h.side) return;
    const best = first ? this.bodies[first.i] : this.defender(h.side);
    if (!best || best === me) return;
    const at = b.owner !== null ? this.agents[b.owner].pos : (first?.at ?? b.pos);
    if (me.a.isKeeper) return this.control(h, best);
    if (me.a.tackle > 0 || (h.keys & (A | X)) !== 0 || this.now < h.mark) return;
    const gain = this.timeTo(me, at) - this.timeTo(best, at), since = this.now - h.switched, loose = b.owner === null && this.receiver < 0;
    if (b.owner !== null && this.now - h.lost < 0.2 ? gain > 0.4 : h.used && h.pointing() ? since > 2 && gain > 1.4 && dist(me.a.pos, at) > 15 * this.k : since > 1.2 && gain > (loose ? 0.5 : 1)) this.control(h, best);
  }

  /** The player of a side best placed against the man on the ball: near him, and rather goal-side. */
  private defender(side: Side, not = -1): Body | null {
    const c = this.ball.owner !== null ? this.agents[this.ball.owner].pos : this.ball.pos;
    let best: Body | null = null, bs = Infinity;
    for (const p of this.outfield(side)) {
      if (p.i === not || p.a.fall > 0) continue;
      const s = dist(p.a.pos, c) + Math.max(0, (p.a.pos.x - c.x) * p.dir) * 0.8;
      if (s < bs) [bs, best] = [s, p];
    }
    return best;
  }

  /** Gives a user this player (if they have not come to play just the one). */
  private control(h: Hands, b: Body, chosen = false) {
    if (h.pro) return;
    if (b.i !== h.me) {
      h.switched = this.now;
      h.used = false;
      h.carried = chosen ? null : h.pointing();
    }
    h.me = b.i;
  }

  /* ------------------------------------------------------- the user's hands */

  private command(h: Hands) {
    h.steered = false;
    if (!h.there) {
      h.drop();
      h.call = null;
      h.mate = -1;
      return;
    }
    const me = this.bodies[h.me], b = this.ball, { pressed } = h;
    const dir = h.pointing();
    const mine = b.owner === h.me;
    const ours = mine || (b.owner === null && (this.receiver === h.me || (this.receiver < 0 && this.possession === h.side && this.first[h.side]?.i === h.me)));
    // (The stick leads him away from the ball.)
    const away = dir !== null && dir.x * (b.pos.x - me.a.pos.x) + dir.z * (b.pos.z - me.a.pos.z) <= 0.3 * dist(b.pos, me.a.pos);
    if (!ours) h.charge = null;
    h.mate = mine && !this.swing ? (this.meantBy(h, me, dir ?? ahead(me.a.facing))?.i ?? -1) : -1;

    if (ours) {
      const o = this.order(h);
      if (o?.key === Y && o.flick === DOWN) this.sendForward(h, me);
      else if (o && mine) this.play(h, me, o);
      else if (o) h.queued = { ...o, till: this.now + 1.5 }; // as soon as the ball arrives
      if (pressed & X && mine && !b.held) this.trick(me, this.moveFor(h, me));
    } else if (this.possession === h.foe) this.winBack(h, me, dir, away);
    else if (h.pro && (pressed & (A | B | Y) || h.tap)) h.call = { ahead: (pressed & (A | Y)) !== 0 || h.tap?.who === -1 || Boolean(h.tap?.ahead), till: this.now + 1.6 };
    if (h.call && this.now > h.call.till) h.missed = this.now;
    if (h.call && (ours || this.possession !== h.side || this.now > h.call.till)) h.call = null;

    // The stick moves him, always. (A pass that is coming he goes to meet by himself, unless the stick asks for something else.)
    if (!dir) h.carried = null;
    // (Going up for a cross, with the shot asked for, the stick only points at a corner of the goal.)
    const heads = this.aerial && this.receiver === h.me && (h.queued?.key === A || (h.keys & A) !== 0);
    if (!dir || b.held || heads || (this.receiver === h.me && b.owner === null && this.meant(h, me, dir))) return;
    // Tackling he goes for the ball by himself too, as long as the stick does not lead him away from it.
    if (this.jockey(h) && !away) return;
    // A key still held for the last man does not send the new one the wrong way: for a moment he does what he was doing.
    const c = h.carried;
    if (c && !ours && this.now - h.switched < 0.35 && dir.x * c.x + dir.z * c.z > 0.9) return;
    h.carried = null;
    h.used = true;
    h.led = this.now;
    h.steered = true;
    me.want = this.steering(h, me);
    me.watch = false;
  }

  /** He is to go on meeting the pass: the stick still points where it did when the pass was struck, or more or less towards the ball. */
  private meant(h: Hands, me: Body, dir: Vec) {
    const c = h.carried, at = this.aerial ? this.meeting : (this.path.find((q) => q.t >= this.arrivalIn) ?? this.ball.pos), to = unit(at.x - me.a.pos.x, at.z - me.a.pos.z);
    return (c !== null && dir.x * c.x + dir.z * c.z > 0.9) || dir.x * to.x + dir.z * to.z > 0.4;
  }

  /**
   * What the user wants done with the ball: said when a button is let go (or has been held long
   * enough), or with a finger on the pitch.
   */
  private order(h: Hands): Order | null {
    const { pressed, released, flick, tap, swipe, sweep } = h;
    if (swipe) return { key: A, t: swipe.power * FULL, flick, aim: swipe.aim };
    if (sweep) return flick ? null : { key: A, t: FULL / 2, flick: 0, way: sweep }; // (meant as a slide: too late)
    const to = tap && tap.who >= 0 && tap.who !== h.me ? this.bodies[tap.who] : null;
    if (tap && to?.side === h.side && !to.out) {
      if (tap.twice && this.swing?.by === h.me) this.swing = null; // (the first tap's pass has not gone yet)
      return { key: tap.ahead ? Y : B, t: 0, flick: tap.twice ? UP : 0, who: to.i };
    }
    const key = pressed & A ? A : pressed & B ? B : pressed & Y ? Y : 0, was = h.charge;
    if (key) h.charge = { key, t: 0 };
    if (key === B && was?.key === A) {
      // About to shoot, and now the pass: he only pretends.
      h.charge = null;
      return { key: A, t: 0, flick: LEFT };
    }
    const c = h.charge;
    if (!c) return null;
    c.t += TICK;
    if (!(released & c.key) && c.t < FULL + 0.1) return null;
    h.charge = null;
    return { key: c.key, t: c.t, flick };
  }

  /** The team-mate the ball would go to if the button were let go now. */
  private meantBy(h: Hands, from: Body, way: Vec): Body | null {
    const c = h.charge, { high, far, into } = passFor(c?.key ?? B, c?.t ?? 0, h.flick, this.k);
    return choosePass(this, from, way, high, far, into)?.to ?? null;
  }

  /** "Go!": a team-mate in the direction of the stick (at rest: the two who are furthest forward) runs in behind the defence. */
  private sendForward(h: Hands, me: Body) {
    const dir = h.pointing(), { pos } = me.a;
    const mark = (p: Body) => {
      const u = unit(p.a.pos.x - pos.x, p.a.pos.z - pos.z);
      return 1.5 * p.line - dist(p.a.pos, pos) / 60 + (dir ? 3 * (u.x * dir.x + u.z * dir.z) : 0);
    };
    const men = this.outfield(h.side).filter((p) => p !== me && p.a.fall <= 0 && !this.byHand(p)).sort((p, q) => mark(q) - mark(p) || p.i - q.i);
    for (const p of men.slice(0, dir ? 1 : 2)) p.dash = this.now + 2.6;
  }

  /** Without the ball: tackles, another player, and help from a team-mate or the goalkeeper. */
  private winBack(h: Hands, me: Body, dir: Vec | null, away: boolean) {
    const { pressed, tap } = h, slide = h.flick === DOWN ? h.sweep : null;
    if (pressed & X) {
      h.struck = this.now;
      if (h.flick) this.lunge(me, true);
      h.mark = Math.max(h.mark, this.now + 0.4); // (a moment too early is early enough)
    }
    if (tap) this.pointAt(h, tap);
    if (pressed & A || slide) this.slideIn(me, slide ?? dir);
    if (pressed & B && !h.pro) {
      const next = this.defender(h.side, h.me);
      if (next) this.control(h, next, true);
    }
    // (Who plays one man has nobody to switch to: for him that is "go in hard!", too.)
    if (pressed & Y || (h.pro && pressed & B)) h.urge = this.now + (h.pro ? 3 : 1.2);
    else if (h.keys & Y) h.urge = Math.max(h.urge, this.now + 0.3);
    if (h.released & Y && h.flick === DOWN) h.rush = this.now + 1.8;
    if (h.keys & X || (this.jockey(h) && !away)) this.lunge(me);
  }

  /** … with a finger: on the man with the ball "go for him", on a team-mate "him!", on the goalkeeper "come out!", and twice anywhere "two of you!". */
  private pointAt(h: Hands, { who, twice }: Tap) {
    const p = who < 0 ? null : this.bodies[who];
    if (twice) h.urge = this.now + 3;
    if (!p || p.out) return;
    if (p.side === h.foe) h.mark = this.now + 2.5;
    else if (p.a.isKeeper) h.rush = this.now + 1.8;
    else this.control(h, p, true);
  }

  /**
   * A tackle on his feet: one long step to the ball, and the leg goes in. `hard`: he throws himself
   * into it, from further away; when that goes wrong he is out of it for a while, and it may be a foul.
   */
  private lunge(me: Body, hard = false) {
    const b = this.ball, a = me.a;
    if (b.owner === null || b.held || this.jab || this.swing?.by === me.i || this.bodies[b.owner].side === me.side || this.now < me.duelAt || a.fall > 0 || a.tackle > 0) return;
    const gap = this.gap(me);
    if (gap > (hard ? LEAP : LUNGE)) return;
    const t = clamp((gap - 0.35) / (hard ? 7 : 6), QUICK, hard ? 0.22 : 0.16);
    if (hard) {
      const q = soon(b, t), d = dist(q, a.pos), v = clamp((d - 0.55) / t, len(a.vel.x, a.vel.z), 8.5), u = unit(q.x - a.pos.x, q.z - a.pos.z);
      a.vel = { x: u.x * v, z: u.z * v };
    }
    this.goIn(me, b.owner, t, hard);
  }

  /** The velocity the stick asks for. */
  private steering(h: Hands, me: Body): Vec {
    const dir = h.pointing();
    if (!dir) return { x: 0, z: 0 };
    const speed = h.keys & SPRINT ? this.topSpeed(me) : me.skill.run;
    const v = speed * Math.min(1, len(h.stick.x, h.stick.z)) * (h.charge ? 0.88 : 1);
    return { x: dir.x * v, z: dir.z * v };
  }

  /** The user is after the ball at an opponent's feet: with the tackle button, with a finger on him, or sprinting when he is close to him (or has let go of the stick). */
  jockey(h: Hands) {
    if (this.possession !== h.foe) return false;
    if (h.keys & X || this.now < h.mark) return true;
    const b = this.ball;
    return (h.keys & SPRINT) !== 0 && b.owner !== null && !b.held && dist(this.bodies[h.me].a.pos, b.pos) < (h.pointing() ? CLOSE : NEAR);
  }

  /** The ball is at his feet (or in his hands): he does what the user wants. */
  private play(h: Hands, me: Body, o: Order) {
    const { key, t, flick } = o, dir = o.way ?? h.pointing(), man = o.who === undefined ? null : this.bodies[o.who];
    if (this.ball.held) return this.fromTheHands(me, key === A || flick === UP, dir ?? { x: me.dir, z: 0 }, man);
    if (key === A) {
      if (flick === LEFT) return this.feint(me);
      // Nobody scores from that far away: a long ball forward.
      if (o.way || dist(me.a.pos, { x: me.dir * this.L, z: 0 }) > this.range) return this.clear(me, dir);
      return this.shoot(me, clamp(t / FULL, 0.15, 1), this.aimOf(h, o), { style: flick });
    }
    const way = dir ?? ahead(me.a.facing), { into, high, firm, far } = passFor(key, t, flick, this.k);
    // Out wide near the goal: a cross, high or hard.
    const box = !into && (high || firm) ? attackerFor(this, me, man) : null;
    if (box && flick === UP) return this.cross(me, box);
    const to = box ?? man ?? choosePass(this, me, way, high, far, into)?.to;
    if (to) this.pass(me, to, high, { into, firm, go: flick === DOWN, windup: man && !high ? TAPPED : undefined });
    else this.kickAway(me, way, (high ? 24 : 14) * this.k, high);
  }

  /** Where between the posts (−1 … 1 along z): drawn with a finger, or the way the stick points; null = where the goalkeeper is not. */
  private aimOf(h: Hands, o?: Order) {
    const { z } = h.stick;
    return o?.aim ?? (Math.abs(z) > 0.25 ? clamp(z * 1.2, -1, 1) : null);
  }

  /** He draws his leg back and does not shoot: whoever is near throws himself into the way of nothing. */
  private feint(me: Body) {
    if (this.now < me.skillAt) return;
    this.begin(me, "shot", { x: me.dir * this.L, z: 0 }, FEINT, () => {
      Object.assign(me.a, { kick: 0, aim: null });
      me.touchAt = this.now + QUICK; // and off he goes, another way
      me.quick = true;
      for (const foe of [...this.outfield(other(me.side)), this.keeper(other(me.side))]) if (dist(foe.a.pos, me.a.pos) < (foe.a.isKeeper ? 7 : 3.4)) this.fool(me, foe);
    });
    if (this.swing?.by !== me.i) return;
    // (The swing that is shown would reach the ball a little later.)
    me.a.contactIn = this.swing.at - this.now + 0.12;
    me.a.kick = me.a.contactIn + KICK_TIME;
    me.skillAt = this.now + 1.7 - 0.5 * me.skill.touch;
  }

  /** An opponent falls for a trick, or he does not. */
  private fool(b: Body, foe: Body) {
    if (this.dice.next() >= 0.45 + 0.5 * (b.skill.touch - foe.skill.tackle)) return;
    foe.slowTill = Math.max(foe.slowTill, this.now + 0.55);
    foe.duelAt = Math.max(foe.duelAt, this.now + 0.75);
  }

  /* ------------------------------------------------------------- kicks */

  /** Swings at the ball so that the foot (or the head) meets it after `windup` seconds, or as soon after that as he can stand next to it. */
  private begin(b: Body, kind: KickKind, toward: Vec, windup: number, go: () => void, foot?: 1 | -1) {
    if (this.swing || b.a.fall > 0 || b.a.tackle > 0) return;
    const how = this.plant(b, kind, toward, windup, foot);
    if (!how) return;
    Object.assign(b.a, { kick: how.t + KICK_TIME, kickKind: kind, contactIn: how.t, aim: how.face, foot: how.foot });
    b.trap = null;
    this.swing = { by: b.i, at: this.now + how.t, go, x: how.x, z: how.z, way: how.aim };
  }

  /**
   * How he gets to the ball for a kick. It rolls on untouched until his foot is there: he steps up to
   * it, plants the other foot beside it and turns, not necessarily all the way (the inside of the
   * foot plays a pass across). A ball that is not his yet is only struck if it comes just right.
   * `only`: it has to be this foot.
   */
  private plant(p: Body, kind: KickKind, toward: Vec, windup: number, only?: 1 | -1) {
    const a = p.a, b = this.ball, his = b.owner === p.i, head = kind === "header";
    const open = head || kind === "pass" ? 0.65 : kind === "chip" || kind === "finesse" ? 0.5 : kind === "shot" || kind === "volley" ? 0.35 : 0.15;
    const most = head ? windup : windup + (his ? 0.3 : 0.1), grip = this.gripOf(p), here = ahead(a.facing);
    for (let t = windup; ; t += 2 * TICK) {
      const air = b.y > 0.2 && !b.held, q = soon(b, t);
      const aim = facingOf(toward.x - q.x, toward.z - q.z), turn = wrap(aim - a.facing), face = wrap(aim - clamp(turn, -open, open));
      // Across his body with the inside of the far foot; straight on with the foot the ball is lying at.
      const left = (q.x - a.pos.x - a.vel.x * t) * here.z - (q.z - a.pos.z - a.vel.z * t) * here.x;
      const foot = only ?? (turn > 0.3 ? -1 : turn < -0.3 ? 1 : left * p.foot < -p.onlyFoot ? (-p.foot as 1 | -1) : p.foot);
      const f = ahead(face), front = head ? 0.24 : kind === "punt" ? 0.78 : STANCE.ahead, side = head ? 0 : STANCE.side * foot;
      // (His left is f turned by a quarter: (f.z, −f.x).)
      const x = -f.x * front - f.z * side, z = -f.z * front + f.x * side;
      const far = len(q.x + x - a.pos.x - a.vel.x * t, q.z + z - a.pos.z - a.vel.z * t);
      const can = far <= 0.35 * grip * t * t + 0.08 && len(q.x + x - a.pos.x, q.z + z - a.pos.z) <= this.topSpeed(p) * t + 0.1 && (head || !air || b.y + b.vy * t - 4.9 * t * t < 1.1) && Math.abs(wrap(face - a.facing)) <= 13 * t;
      if (can || (t + TICK > most && (his || head))) return { t, aim, face, foot, x, z } as const;
      if (t + TICK > most) return null;
    }
  }

  /** The last steps before a kick: he is beside the ball just as his foot comes through. */
  private stepIn(p: Body, s: { at: number; x: number; z: number }) {
    const left = Math.max(0, s.at - this.now), b = this.ball, q = b.held ? b.pos : soon(b, left), k = 1 / Math.max(left, 0.05), top = this.topSpeed(p) * 1.1;
    const x = (q.x + s.x - p.a.pos.x) * k, z = (q.z + s.z - p.a.pos.z) * k, v = len(x, z), m = v > top ? top / v : 1;
    p.want = { x: x * m, z: z * m };
  }

  private strike(by: Body, vel: Vec, vy: number, shot = false, curl = 0, over = false) {
    const b = this.ball;
    Object.assign(b, { vel: { ...vel }, vy, owner: null, held: false, shot, curl, netted: false, y: Math.max(BALL_REST, b.y) });
    by.touchAt = this.now + 0.4;
    this.last = by.i;
    this.struck = this.now;
    this.struckAt = { ...b.pos };
    this.receiver = -1;
    this.aerial = false;
    const penalty = this.phase.kind === "restart" && this.phase.r.kind === "penalty";
    // (A ball that bends he reads a little later.)
    this.shot = shot ? { by: by.i, penalty, over, read: this.now + (penalty ? 0 : readTime(this, this.keeper(other(by.side))) * (curl ? 1.1 : 1)) } : null;
    for (const h of this.users) h.queued = null;
    this.flagged.clear();
    const line = this.offsideAt(by.side);
    for (const m of this.men[by.side]) if (m !== by && this.offside(m, line)) this.flagged.add(m.i);
    this.path = predict(b, 3.4, this.pitch);
    this.cues.push("kick");
    if (this.phase.kind === "restart") {
      this.phase = { kind: "play" };
      if (!penalty) this.camera = "broadcast";
    }
  }

  /** A pass to a team-mate: along the grass into his run, or high over the others. */
  pass(from: Body, to: Body, high = false, { into, firm, go, windup, kind = high ? "chip" : "pass" }: PassWay = {}) {
    if (into) to.dash = Math.max(to.dash, this.now + 1.2); // he sees it coming
    this.begin(from, kind, to.a.pos, windup ?? SWING[high ? "chip" : "pass"], () => {
      const b = this.ball, a = to.a;
      const err = this.dice.error() * (0.055 - 0.045 * from.skill.pass) * (1 + this.pressure(from) * 0.6) * (this.byHand(from) ? 0.6 : this.mind(from).error) * (firm ? 1.25 : 1);
      const run = this.onward(to);
      let t = 0.6, at = { ...a.pos }, speed = 12;
      if (into) {
        to.away = true;
        ({ at, t, speed } = space(this, to, high));
      } else for (let i = 0; i < 4; i++) {
        // Where he will be when the ball gets there (he runs on for a moment, then comes to meet it).
        const on = to.away ? Math.min(t, 1.5) : Math.min(t, 1.1) * 0.85;
        // (A ball in the air bounces on: it comes down further away from the lines.)
        const rim = !high ? 0 : firm ? 4 : 2.5;
        at = { x: clamp(a.pos.x + run.x * on, -this.L + 1.5 + rim, this.L - 1.5 - rim), z: clamp(a.pos.z + run.z * on, -this.W + 2 + rim, this.W - 2 - rim) };
        const d = dist(b.pos, at), still = arrival(d) + (firm ? 4 : 0);
        if (high) t = firm ? 0.68 + d / 38 : 0.85 + d / 34;
        // (Softer towards the touchline, so that it stays on the pitch.)
        else ({ speed, time: t } = rolling(d, Math.abs(at.z) > this.W - 6 ? Math.min(5.5, still) : still));
      }
      const u = unit(at.x - b.pos.x, at.z - b.pos.z), w = { x: u.x - u.z * err, z: u.z + u.x * err };
      if (high) {
        const d = dist(b.pos, at), f = flight(b, { x: b.pos.x + w.x * d, z: b.pos.z + w.z * d }, 0.7, t);
        this.strike(from, f.vel, f.vy);
      } else this.strike(from, { x: w.x * speed, z: w.z * speed }, 0);
      this.sendTo(from, to, t, into);
      if (!go) return;
      // Give and go: he runs on, and wants it back (who plays him alone calls for it that way).
      from.dash = this.now + 2.4;
      const h = this.handOf(from);
      if (h?.pro) h.call = { ahead: true, till: this.now + 2.4 };
    });
  }

  /** How a team-mate runs on when the ball is played to him. Who waits level with the defence starts now, into the space behind it. */
  onward(m: Body): Vec {
    return m.away ? { x: m.dir * Math.max(m.a.vel.x * m.dir, 0.7 * m.skill.sprint), z: m.a.vel.z } : m.a.vel;
  }
  /** … and how when it is played into the space in front of him: for goal, as fast as he can. */
  lead(m: Body): Vec {
    const v = 0.92 * m.skill.sprint, u = unit(6 * m.dir, clamp(m.a.vel.z, -3, 3));
    return { x: u.x * v, z: u.z * v };
  }

  /** What it costs him to run at `v` from now on (seconds): he has to get going, or to turn round first. */
  late({ a: { vel }, skill }: Body, v: Vec) {
    const more = len(v.x - vel.x, v.z - vel.z);
    return (more * more) / (2 * skill.grip * (len(v.x, v.z) || 1));
  }

  /** A ball in the air in front of goal, to be met with the head. */
  aerial = false;
  /** It is still on its way to where it is met. */
  get crossing() {
    return this.aerial && this.now < this.meetAt;
  }
  cross(from: Body, to: Body) {
    this.begin(from, "chip", to.a.pos, SWING.chip, () => {
      const b = this.ball, gx = from.dir * this.L;
      // Towards the six-yard area on his side of it.
      const at = { x: gx - from.dir * clamp(Math.abs(gx - to.a.pos.x), 5.5, 11), z: clamp(to.a.pos.z * 0.75, -6.5, 6.5) };
      const e = (1.1 - from.skill.pass) * 1.5 * (this.byHand(from) ? 0.7 : this.mind(from).error);
      at.x += this.dice.error() * e;
      at.z += this.dice.error() * e;
      const t = clamp(dist(b.pos, at) / 17, 0.9, 1.7), f = flightTo(b, at, 1.9, t, this.pitch);
      this.strike(from, f.vel, f.vy);
      this.sendTo(from, to, t);
      this.aerial = true;
      this.leaper = this.rival = -1;
      this.meeting = at;
      readCross(this, this.keeper(other(from.side)), at, t);
    });
  }
  /** Where a cross is met. */
  meeting: Vec = { x: 0, z: 0 };

  private sendTo(from: Body, to: Body, t: number, into = false) {
    this.receiver = to.i;
    this.meetAt = this.now + t;
    this.onto = into ? this.meetAt : 0;
    this.passer = from.i;
    this.count(from, "passes");
    const h = this.hands[to.side];
    if (h) this.control(h, to);
    const pro = this.handOf(to);
    if (pro?.pro) pro.carried = pro.pointing();
  }

  /** The ball into open space. */
  private kickAway(from: Body, way: Vec, far: number, high: boolean, kind: KickKind = high ? "chip" : "pass") {
    this.begin(from, kind, { x: this.ball.pos.x + way.x * 25, z: this.ball.pos.z + way.z * 25 }, SWING[kind], () => {
      const b = this.ball;
      if (high) {
        const f = flight(b, { x: b.pos.x + way.x * far, z: b.pos.z + way.z * far }, BALL_REST, 0.9 + far / 32);
        this.strike(from, f.vel, f.vy);
      } else {
        const { speed } = rolling(far, 2);
        this.strike(from, { x: way.x * speed, z: way.z * speed }, 0);
      }
      this.count(from, "passes");
    });
  }

  /** Away from danger, up the pitch, towards a forward if there is one. */
  clear(b: Body, dir: Vec | null = null) {
    const way = dir && dir.x * b.dir > -0.2 ? dir : unit(b.dir * 2, Math.sign(b.a.pos.z || 1) * 0.6);
    const to = choosePass(this, b, way, true, 34 * this.k);
    if (to) this.pass(b, to.to, true);
    else this.kickAway(b, way, 34 * this.k, true);
  }

  /** `power` 0–1; `aim` −1 … 1 across the goal, null = where the goalkeeper is not. */
  shoot(b: Body, power: number, aim: number | null, { style = 0, windup, kind = style === DOWN ? "finesse" : style === UP ? "chip" : style === RIGHT ? "power" : "shot" }: ShotWay = {}) {
    const gx = b.dir * this.L, keeper = this.keeper(other(b.side)), from = this.ball.pos;
    const far = dist(from, { x: gx, z: 0 }), wide = this.G / 3.66, tall = this.pitch.goalHeight / 2.44; // (a smaller goal: closer to its middle)
    const head = kind === "header", near = this.pressure(b);
    const z0 = aim === null ? this.farSide(keeper, from) * (head ? 1 + 1.3 * this.dice.next() : this.byHand(b) ? 2.35 : 1.5 + 1.7 * this.dice.next()) * wide : aim * (head ? 2.2 : 3.05) * wide;
    const run = clamp(len(b.a.vel.x, b.a.vel.z) / 9, 0, 1), calm = kind === "penalty" ? 0.6 : 1;
    const e = calm * (1.35 - 0.85 * b.skill.shot) * (1 + 0.5 * near + 0.2 * run) * (this.byHand(b) ? 0.85 : this.mind(b).error * (head ? 1 : this.mind(b).wild));
    const bends = style === DOWN, over = style === UP, hard = style === RIGHT;
    // The harder he hits it, the less he knows where it goes. (With the inside of his foot he places it; with somebody at his shoulder no header goes quite where he wants.)
    const wild = e * (0.75 + 0.5 * power * power) * (head ? 1.4 + 1.1 * near : 1) * (bends ? 0.7 : over ? 0.8 : hard ? 1.15 + 1.3 * Math.max(0, power - 0.5) : 1);
    const z = z0 + this.dice.error() * wild * (0.2 + 0.045 * far);
    const y = Math.max(BALL_REST, 0.2 + (head ? 1.5 * this.dice.next() : power * power * 1.6) * tall + this.dice.error() * wild * (0.1 + 0.022 * far) * (head ? 1 : 0.35 + power));
    const speed = ((head ? 12.5 : 15.5) + power * (head ? 6 : 13.5) * (0.85 + 0.3 * b.skill.shot)) * (bends ? 0.82 : hard ? 1.2 : 1);
    // From outside round the goalkeeper: struck with the inside of the right foot it bends to the left. (Less with the foot he likes less.)
    const foot = z * b.dir > 0 ? -1 : 1, curl = bends ? foot * (0.3 + 0.16 * b.skill.shot) * (foot === b.foot ? 1 : 0.75) : 0;
    // (Lifted it needs touch: a little too much, and it goes over the bar, a little too little, and he has it.)
    const high = over ? Math.max(BALL_REST, (0.5 + 1.1 * power + this.dice.error() * 0.5 * e) * tall) : y, off = over ? 1 + this.dice.error() * 0.09 * e : 1;
    this.begin(b, kind, { x: gx, z }, windup ?? SWING[kind], () => {
      const ball = this.ball, to = { x: gx, z }, t = clamp(dist(ball.pos, to) / speed, 0.12, 2.4);
      const f = over ? flight(ball, to, high, this.lift(keeper, high) * off) : bends ? flightTo(ball, to, y, t, this.pitch, curl) : flight(ball, to, y, t);
      this.strike(b, f.vel, f.vy, true, curl, over);
      this.count(b, "shots");
      if (Math.abs(z) < this.G && high < this.pitch.goalHeight) this.count(b, "onTarget");
    }, bends ? foot : undefined);
  }

  /** How long a ball has to be in the air to pass over the goalkeeper where he stands now, and still come down to `y` on the goal line. (Near his line there is no such ball: he gets it.) */
  private lift(k: Body, y: number) {
    const b = this.ball, gx = -k.dir * this.L, part = clamp(1 - (k.a.pos.x - gx) / (b.pos.x - gx || 1), 0.05, 0.95);
    return clamp(Math.sqrt(Math.max(0, 2.8 - b.y - (y - b.y) * part) / (4.905 * part * (1 - part))), 0.8, 1.7);
  }

  /** The side of the goal (−1, 1 along z) that he leaves more open. */
  private farSide(keeper: Body, from: Vec) {
    // Where his place lies on the way of a ball to the middle of the goal.
    const gx = -keeper.dir * this.L, k = clamp((keeper.a.pos.x - from.x) / (gx - from.x || 1), 0, 1);
    return keeper.a.pos.z > from.z * (1 - k) ? -1 : 1;
  }

  /** The goalkeeper plays the ball out: rolled to a team-mate (`man`: to this one), or a long kick. */
  fromTheHands(k: Body, long: boolean, dir: Vec, man: Body | null = null) {
    if (this.swing) return;
    const b = this.ball, to = man ?? choosePass(this, k, dir, long, long ? 42 * this.k : undefined)?.to;
    if (!long) {
      // Down at his feet first.
      const at = ahead(k.a.facing);
      Object.assign(b, { held: false, y: BALL_REST, vy: 0, pos: { x: k.a.pos.x + at.x * 0.55, z: k.a.pos.z + at.z * 0.55 }, vel: { x: 0, z: 0 } });
      k.touchAt = this.now + 0.3;
    } else {
      const at = ahead(k.a.facing);
      Object.assign(b, { held: false, y: 0.95, vy: 0.6, pos: { x: k.a.pos.x + at.x * 0.42, z: k.a.pos.z + at.z * 0.42 }, vel: { x: dir.x * 0.6, z: dir.z * 0.6 } });
    }
    const far = { x: k.a.pos.x + dir.x * 40, z: clamp(k.a.pos.z + dir.z * 40, -this.W + 5, this.W - 5) };
    if (to) this.pass(k, to, long, long ? { windup: SWING.punt, kind: "punt" } : { windup: 0.24 });
    else this.kickAway(k, unit(far.x - k.a.pos.x, far.z - k.a.pos.z), (long ? 42 : 18) * this.k, long, long ? "punt" : undefined);
  }

  /** The stick chooses the move: to the side a cut, back a drag-back, ahead a spin (sprinting: past him and after it), let go a step-over. */
  private moveFor(h: Hands, me: Body): SkillMove {
    const dir = h.pointing(), { vel, facing } = me.a, v = len(vel.x, vel.z), way = v > 1 ? { x: vel.x / v, z: vel.z / v } : ahead(facing);
    if (!dir) return "step";
    const along = dir.x * way.x + dir.z * way.z;
    if (along < -0.45) return "drag";
    if (along < 0.8) return "cut";
    return h.keys & SPRINT && v > 3 ? "knock" : "spin";
  }

  /** A skill move past an opponent: for a moment the man on the ball is hard to stop. */
  trick(b: Body, move: SkillMove) {
    if (this.now < b.skillAt || this.swing || b.a.fall > 0) return;
    b.a.skill = MOVES[move].time;
    b.a.move = move;
    b.skillAt = this.now + 1.7 - 0.5 * b.skill.touch;
    // The ball goes another way: his foot is at it as soon as it can be.
    if (move !== "spin" && move !== "step" && !b.trap && b.touchAt > this.now + QUICK) {
      b.touchAt = this.now + QUICK;
      b.quick = true;
    }
    if (move === "knock") {
      b.knock = 1.1 - 0.3 * b.skill.touch;
      b.energy = Math.max(0, b.energy - 0.05);
    } else if (move === "step") {
      const foe = this.nearest(this.outfield(other(b.side)), b.a.pos);
      if (foe && dist(foe.a.pos, b.a.pos) < 2.8) this.fool(b, foe);
    }
  }

  /* ----------------------------------------------------- touches and duels */

  /** Where the foot is. */
  private gap(b: Body) {
    const f = ahead(b.a.facing), { pos } = this.ball;
    return this.ball.y > 1.0 ? Infinity : len(b.a.pos.x + f.x * 0.32 - pos.x, b.a.pos.z + f.z * 0.32 - pos.z);
  }

  /** Where he will be in `t` seconds on the way he means to go (he gets up, or down, to speed first). */
  private runsTo(p: Body, t: number): Vec {
    const { pos, vel } = p.a, dx = p.wish.x - vel.x, dz = p.wish.z - vel.z, need = len(dx, dz) / this.gripOf(p);
    const k = need < 1e-6 ? 0 : t < need ? (0.5 * t * t) / need : t - need / 2;
    return { x: pos.x + vel.x * t + dx * k, z: pos.z + vel.z * t + dz * k };
  }

  /** His next touch: how the ball rolls after it, and when the one after that is due. It comes to his foot again after a whole number of steps. */
  private nextTouch(p: Body): { vel: Vec; t: number; dir: Vec } {
    const v = len(p.wish.x, p.wish.z), dir = v > 0.5 ? unit(p.wish.x, p.wish.z) : ahead(p.a.facing), ball = this.ball.pos;
    const t = v < 1 ? 0.3 : stepTime(v) * (v > p.skill.run + 0.6 ? 2 : 1);
    const front = (v < 0.5 ? 0.38 : 0.45 + 0.03 * v - 0.06 * p.skill.touch) + (p.trap?.rough ?? 0) + p.knock;
    const at = this.runsTo(p, t), x = at.x + dir.x * front - ball.x, z = at.z + dir.z * front - ball.z, d = len(x, z), mean = d / t;
    const speed = d < 0.04 ? 0 : mean + 0.5 * (1.8 + 0.3 * mean) * t; // the grass slows it down
    return { vel: d < 1e-4 ? { x: 0, z: 0 } : { x: (x / d) * speed, z: (z / d) * speed }, t, dir };
  }

  /** The way things are going the ball will not be at his foot for the next touch (he turns, stops, starts to sprint …). */
  private astray(p: Body, left: number) {
    const at = this.runsTo(p, left), q = soon(this.ball, left), v = len(p.wish.x, p.wish.z), f = v > 0.5 ? unit(p.wish.x, p.wish.z) : ahead(p.a.facing);
    return len(q.x - at.x - f.x * 0.55, q.z - at.z - f.z * 0.55);
  }

  /** In how many seconds (at most `most`) the ball is nearest to his foot, and how near that is. */
  private comes(p: Body, most: number) {
    const f = ahead(p.a.facing), { pos, vel } = p.a;
    let best = 0, near = Infinity;
    for (let t = 0; t <= most + 1e-9; t += 2 * TICK) {
      const q = soon(this.ball, t), d = len(q.x - pos.x - vel.x * t - f.x * 0.36, q.z - pos.z - vel.z * t - f.z * 0.36);
      if (d >= near - 0.01) continue;
      near = d;
      best = t;
    }
    return { t: best, near };
  }

  /** The defender a shot passes so closely that he sticks out a leg. */
  private inTheWay(): Touch | null {
    const b = this.ball, side = this.bodies[this.last].side;
    let best: Touch | null = null;
    for (const p of this.outfield(other(side))) {
      if (p.a.fall > 0 || p.a.tackle > 0 || dist(p.a.pos, b.pos) > 7) continue;
      const c = this.comes(p, 0.24);
      if (c.near < 0.6 && c.t < 0.23 && (!best || c.t < best.in)) best = { player: p.i, in: c.t, way: facingOf(-b.vel.x, -b.vel.z) };
    }
    return best;
  }

  get touch(): Touch | null {
    if (this.phase.kind === "replay") return this.filmTouch;
    const b = this.ball, s = this.swing;
    if (s) return { player: s.by, in: Math.max(0, s.at - this.now), way: s.way };
    if (this.phase.kind !== "play" || b.held || b.y > 1.1) return null;
    let p: Body, t: number, to: Vec;
    if (b.owner !== null) {
      p = this.bodies[b.owner];
      t = Math.max(0, p.touchAt - this.now);
      if (t > 0.7 || p.a.fall > 0) return null;
      to = this.nextTouch(p).vel;
    } else {
      // Not his yet, but it is about to be; or a shot, and he stands in its way.
      if (b.shot) return this.inTheWay();
      const i = this.receiver >= 0 ? this.receiver : ((this.first.home?.at.t ?? 9) < (this.first.away?.at.t ?? 9) ? this.first.home : this.first.away)?.i;
      if (i === undefined) return null;
      p = this.bodies[i];
      const c = this.comes(p, 0.3);
      if (c.near > REACH || c.t > 0.28 || p.a.fall > 0 || p.a.isKeeper) return null;
      t = c.t;
      to = p.a.vel;
    }
    const x = to.x - b.vel.x, z = to.z - b.vel.z;
    return len(x, z) < 0.6 && b.y < 0.16 ? null : { player: p.i, in: t, way: facingOf(x, z) };
  }

  private gripOf(b: Body) {
    const beaten = this.now < b.slowTill ? 0.45 : 1, move = b.a.skill > 0 && b.a.move ? MOVES[b.a.move].grip : 1;
    return (this.byHand(b) ? b.skill.grip + 8 : b.skill.grip) * beaten * move;
  }

  /** Who plays the ball in this step. */
  private handleBall() {
    const b = this.ball, s = this.swing;
    if (s && this.now >= s.at) {
      this.swing = null;
      const k = this.bodies[s.by];
      const near = b.held ? b.owner === s.by : dist(k.a.pos, b.pos) < (b.y > 1.2 ? 0.8 : 1.1) && b.y < 2.4;
      if (near && (b.owner === null || b.owner === s.by)) {
        if (b.owner === null && this.caught(k)) return;
        s.go();
        return;
      }
      k.a.kick = Math.min(k.a.kick, 0.1); // swung at thin air
    }
    if (b.held && b.owner !== null) {
      const k = this.bodies[b.owner].a, f = ahead(k.facing);
      b.pos = { x: k.pos.x + f.x * 0.25, z: k.pos.z + f.z * 0.25 };
      b.y = 0.95;
      b.vel = { x: 0, z: 0 };
      b.vy = 0;
      return;
    }
    this.slides();
    if (this.phase.kind !== "play") return;
    if (b.owner !== null) this.duels(this.bodies[b.owner]);
    if (this.phase.kind !== "play") return;
    if (b.owner === null) this.loose();
    if (b.owner !== null) this.dribble(this.bodies[b.owner]);
  }

  /** The man on the ball takes it along, a touch at a time: it only changes its way when his foot is there. */
  private dribble(o: Body) {
    const b = this.ball, a = o.a, far = dist(a.pos, b.pos);
    if (far > 2.8 || b.y > 1.7) {
      b.owner = null; // too far ahead: anybody's ball
      return;
    }
    if (this.swing?.by === o.i || a.fall > 0) return;
    // Another way than planned: he touches it again as soon as he gets a foot to it.
    // (Unless he has knocked it on and is running after it.)
    const after = a.skill > 0 && a.move === "knock" && o.knock === 0 && o.wish.x * o.heading.x + o.wish.z * o.heading.z > 0.9 * len(o.wish.x, o.wish.z);
    if (!o.trap && !after && this.now < o.touchAt - QUICK && this.astray(o, o.touchAt - this.now) > 0.36) {
      o.touchAt = this.now + QUICK;
      o.quick = true;
    }
    if (this.now < o.touchAt || this.gap(o) > (o.trap ? REACH : o.quick ? STRETCH : TOUCH)) return;
    const { vel, t, dir } = this.nextTouch(o), then = o.trap?.then;
    b.vel = vel;
    b.vy = b.y > 0.3 ? -1 : 0;
    o.touchAt = this.now + t;
    o.heading = dir;
    o.knock = 0;
    o.trap = null;
    o.quick = false;
    this.last = o.i;
    const h = this.handOf(o);
    if (then && h) this.play(h, o, then);
  }

  /** Opponents close enough put a foot in: the leg goes out, and when it is at the ball it is decided whose it is. */
  private duels(o: Body) {
    const j = this.jab;
    if (j) {
      if (j.on === o.i && this.now < j.at) return;
      this.jab = null;
      const p = this.bodies[j.by];
      if (j.on === o.i && this.now < j.at + 0.05 && p.a.fall === 0 && p.a.tackle === 0 && this.gap(p) < REACH + (j.hard ? 0.35 : 0.2)) return this.duel(p, o, j.hard);
      if (j.hard) p.slowTill = this.now + 0.6; // he lunges past it
    }
    for (const p of this.outfield(other(o.side))) {
      if (this.now < p.duelAt || p.a.fall > 0 || p.a.tackle > 0 || this.gap(p) > REACH + 0.06) continue;
      if (!this.byHand(p) && this.now > p.goTill) continue; // still standing him up
      return this.goIn(p, o.i, QUICK);
    }
  }

  private goIn(p: Body, on: number, t: number, hard = false) {
    this.jab = { by: p.i, on, at: this.now + t, hard };
    p.a.poke = 0.3;
    p.a.contactIn = t;
    p.duelAt = this.now + (hard ? 1.5 : 0.85);
  }

  /** The long step of a tackle. */
  private stepOver(p: Body, at: number) {
    const left = Math.max(0.05, at - this.now), q = soon(this.ball, left), dx = q.x - p.a.pos.x, dz = q.z - p.a.pos.z, d = len(dx, dz), v = Math.min(this.topSpeed(p), Math.max(0, d - 0.55) / left);
    p.want = d > 1e-3 ? { x: (dx / d) * v, z: (dz / d) * v } : { x: 0, z: 0 };
    p.watch = true;
  }

  private duel(p: Body, o: Body, hard = false) {
    const b = this.ball, hand = this.handOf(p), after = hand !== null && this.jockey(hand);
    const loose = clamp(dist(o.a.pos, b.pos) - 0.6, 0, 1.2);
    const f = ahead(o.a.facing), dx = p.a.pos.x - o.a.pos.x, dz = p.a.pos.z - o.a.pos.z;
    const behind = f.x * dx + f.z * dz < -0.1;
    let chance = 0.44 + 0.45 * (p.skill.tackle - o.skill.touch) + 0.12 * (p.skill.strength - o.skill.strength) + 0.4 * loose - (behind ? 0.2 : 0);
    if (o.a.skill > 0) chance *= 0.3;
    if (this.swing) chance *= 0.6; // he is already between them, about to kick
    if (hard) chance += 0.15;
    // (The right moment for the button counts.)
    chance *= hand ? (this.now - hand.struck < 0.6 ? 1.3 : after ? 1.1 : 1) : this.mind(p).duel;
    if (this.dice.next() < clamp(chance, 0.06, 0.92)) {
      this.count(p, "won");
      if (hard && this.dice.next() < 0.3) o.a.fall = FALL_TIME * 0.6;
      o.slowTill = this.now + 0.4;
      o.duelAt = this.now + 0.6;
      o.touchAt = this.now + 0.6;
      this.cues.push("kick");
      this.take(p);
      return;
    }
    p.duelAt = this.now + (hard ? 1.5 : o.a.skill > 0 ? 1.3 : 0.85);
    p.slowTill = this.now + (hard ? 0.9 : after ? 0.25 : o.a.skill > 0 ? 0.9 : 0.5);
    if (hard && this.dice.next() < (behind ? 0.6 : 0.2)) {
      // The man instead of the ball.
      o.a.fall = FALL_TIME;
      return this.foul(p, o, behind);
    }
    if (this.dice.next() < 0.22) {
      // Neither man's ball: it breaks free.
      const w = unit(this.dice.error(), this.dice.error());
      Object.assign(b, { owner: null, vel: { x: o.a.vel.x * 0.5 + w.x * 4, z: o.a.vel.z * 0.5 + w.z * 4 } });
      o.touchAt = this.now + 0.25;
      p.touchAt = this.now + 0.3;
      this.last = p.i;
      return;
    }
  }

  /** Nobody has it: blocks, headers, first touches. */
  private loose() {
    const b = this.ball;
    if (b.netted) return;
    if (this.firstTime()) return;
    if (this.aerial) this.goUp();
    const speed = len(b.vel.x, b.vel.z);
    if (b.shot && speed < 9 && !(this.shot?.over && (b.y > 0.5 || this.now - this.struck < 0.3))) {
      b.shot = false; // run out of steam: anybody's ball
      this.shot = null;
    }
    let best: Body | null = null, bg = Infinity;
    for (const p of this.bodies) {
      if (p.out || p.a.fall > 0 || p.a.tackle > 0 || this.now < p.touchAt || (p.a.isKeeper && p.save)) continue;
      if (this.flagged.has(p.i) && p.i !== this.receiver && !this.byHand(p)) continue; // offside, and he knows it
      const near = dist(p.a.pos, b.pos);
      if (near > 1.1) continue;
      if (b.shot) {
        // In the way of a shot.
        if (p.i === this.shot?.by || p.a.isKeeper || p.side === this.bodies[this.last].side || near > 0.45 || b.y > 1.8) continue;
        p.touchAt = this.now + 0.5;
        if (this.dice.next() < 0.72) return this.deflect(p, 0.35);
        continue;
      }
      if (this.aerial && b.y > 1.0) {
        if (this.onChest(p, near)) return;
        continue;
      }
      const mine = p.i === this.receiver;
      const g = b.y < 1.0 ? this.gap(p) : b.y < 1.5 && mine ? near : Infinity;
      // A hard ball he was not waiting for: he has to be right on its way, and he needs a moment to see it coming.
      const hard = len(b.vel.x - p.a.vel.x, b.vel.z - p.a.vel.z);
      const reach = mine ? REACH : clamp(0.62 - (hard - 5) * 0.035, 0.27, 0.58);
      if (g >= reach || g >= bg) continue;
      if (!mine && hard > 7 && this.now - this.struck < 0.26 && p.side !== this.bodies[this.last].side) {
        // Struck from close by: at most it hits him.
        if (near > 0.42) continue;
        p.touchAt = this.now + 0.4;
        if (this.dice.next() < 0.6) return this.deflect(p, 0.3);
        continue;
      }
      [bg, best] = [g, p];
    }
    if (!best) return;
    const hard = len(b.vel.x - best.a.vel.x, b.vel.z - best.a.vel.z);
    if (hard > 15 && best.i !== this.receiver && speed > 14) return this.deflect(best, 0.4);
    this.take(best);
  }

  /** Pushed or punched away by a goalkeeper. */
  off(k: Body, vel: Vec, up: number) {
    Object.assign(this.ball, { vel, vy: up, shot: false, owner: null, held: false });
    this.last = k.i;
    this.shot = null;
    this.receiver = -1;
    this.aerial = false;
    this.cues.push("save");
  }

  saved(k: Body, text: string) {
    this.note("save", k.i, text);
    this.tell(text, k.a.name, k.side === this.viewer ? "good" : "plain");
    this.cues.push(k.side === this.viewer ? "save" : "groan");
  }

  /** The ball comes off a player: back towards where it came from, more or less to one side. */
  private deflect(p: Body, rest: number) {
    const b = this.ball, w = this.dice.error() * 0.9;
    const v = len(b.vel.x, b.vel.z) * rest, u = unit(-b.vel.x, -b.vel.z), k = 1 / Math.sqrt(1 + w * w);
    Object.assign(b, { vel: { x: (u.x - u.z * w) * v * k, z: (u.z + u.x * w) * v * k }, vy: Math.abs(b.vy) * 0.3 + 1.2, shot: false, owner: null });
    this.last = p.i;
    p.touchAt = this.now + 0.35;
    this.shot = null;
    this.receiver = -1;
    this.aerial = false;
    this.cues.push("kick");
  }

  /** The user (or the computer in front of goal) has already decided what to do with the ball on its way: first time. */
  private firstTime(): boolean {
    const r = this.receiver;
    if (r < 0 || this.swing || this.aerial) return false;
    const p = this.bodies[r], eta = this.meetAt - this.now, h = this.handOf(p);
    if (!h?.queued || this.now > h.queued.till || eta > 0.45 || dist(p.a.pos, this.ball.pos) > 6) return false;
    // (Nothing happens in `begin` until the ball comes just right for a full swing.)
    const o = h.queued, { key, t } = o, b = this.ball, volley = b.y + b.vy * SWING.volley - 4.9 * SWING.volley * SWING.volley > 0.5;
    if (key === A && !o.way && dist(p.a.pos, { x: p.dir * this.L, z: 0 }) < Math.min(32, 0.95 * this.L)) {
      // (There is nothing to pretend before he has it.)
      const style = o.flick === LEFT ? 0 : o.flick;
      this.shoot(p, clamp(t / FULL, 0.3, 1), this.aimOf(h, o), volley ? { style, kind: "volley" } : { style });
    } else {
      const { into, high, firm, far } = passFor(key, key === A ? 0 : t, key === A ? UP : o.flick, this.k);
      const to = o.who === undefined ? choosePass(this, p, o.way ?? h.pointing() ?? ahead(p.a.facing), high, far, into)?.to : this.bodies[o.who];
      if (to) this.pass(p, to, high, { into, firm, go: o.flick === DOWN });
    }
    if (this.swing === null) return false;
    h.queued = null;
    return true;
  }

  /** A high ball comes down: whoever can be there goes up for it, early enough to meet it at the top of his jump. */
  private goUp() {
    const left = this.meetAt - this.now;
    if (this.swing || left > SWING.header || left < 0.06) return;
    if (this.leaper < 0) {
      // The taller, stronger and better placed man wins it. (Who defends has the ball and the play in front of him.)
      const ours = this.bodies[this.last].side;
      let bs = -9;
      for (const q of this.bodies) {
        const { pos, vel, fall, tackle, isKeeper } = q.a, d = dist({ x: pos.x + vel.x * left, z: pos.z + vel.z * left }, this.meeting);
        if (q.out || isKeeper || (this.flagged.has(q.i) && q.i !== this.receiver) || fall > 0 || tackle > 0 || d > 1 || this.now < q.touchAt - left) continue;
        const s = 0.6 * q.skill.strength - d * 0.9 + 0.4 * this.mindOf(q.side).duel + (q.i === this.receiver ? 0.35 : q.side === ours ? 0 : 0.75) + this.dice.next();
        if (s > bs) [bs, this.leaper] = [s, q.i];
      }
      if (this.leaper < 0) return;
    }
    const win = this.bodies[this.leaper], b = this.ball, hand = this.handOf(win);
    if (win.side === this.bodies[this.last].side) {
      // In front of goal he heads for it (the user's man only when he is asked to); elsewhere he takes it down.
      if (dist(this.meeting, { x: win.dir * this.L, z: 0 }) > 17 || (hand && hand.queued?.key !== A && !(hand.keys & A))) return;
      this.shoot(win, hand ? 0.35 : 0.3 + this.dice.next() * 0.35, hand && this.aimOf(hand, hand.queued ?? undefined), { windup: left, kind: "header" });
    } else {
      const way = unit(win.dir * 1.4, (win.a.pos.z >= 0 ? 1 : -1) * (0.6 + this.dice.next() * 0.6));
      this.begin(win, "header", { x: this.meeting.x + way.x * 5, z: this.meeting.z + way.z * 5 }, left, () => {
        const f = flight(b, { x: b.pos.x + way.x * 15, z: b.pos.z + way.z * 15 }, BALL_REST, 1.2);
        this.strike(win, f.vel, f.vy);
      });
    }
    // The nearest man of the other side jumps too.
    const foe = this.nearest(this.outfield(other(win.side)), this.meeting);
    if (this.swing && foe && dist(foe.a.pos, this.meeting) < 1.6 && foe.a.fall === 0 && foe.a.tackle === 0) {
      Object.assign(foe.a, { kick: left + KICK_TIME, kickKind: "header", contactIn: left, aim: facingOf(b.pos.x - foe.a.pos.x, b.pos.z - foe.a.pos.z) });
    }
  }

  /** A high ball nobody heads: down with the chest. */
  private onChest(p: Body, near: number) {
    const b = this.ball;
    if (b.y > 1.7 || b.vy > 0.5 || near > 0.75 || p.a.isKeeper || this.swing) return false;
    if (this.caught(p)) return true;
    this.aerial = false;
    Object.assign(b, { vel: { x: p.a.vel.x * 0.6, z: p.a.vel.z * 0.6 }, vy: -1.5 });
    this.last = p.i;
    this.receiver = p.i;
    this.meetAt = this.now + 0.35;
    return true;
  }

  /** He brings the ball under control. */
  take(p: Body) {
    if (this.caught(p)) return;
    this.flagged.clear();
    const b = this.ball, prev = this.bodies[this.last], stolen = b.owner !== null;
    const hard = len(b.vel.x - p.a.vel.x, b.vel.z - p.a.vel.z);
    if (this.swing) this.bodies[this.swing.by].a.kick = 0; // too late: it is gone
    const foundMate = this.passer >= 0 && this.passer !== p.i && this.bodies[this.passer].side === p.side && b.owner === null;
    if (foundMate && this.receiver >= 0) this.count(this.bodies[this.passer], "found");
    if (this.passer >= 0 && this.bodies[this.passer].side !== p.side && !stolen) this.count(p, "won"); // their pass, caught
    if (prev.side !== p.side) this.assist = -1;
    else if (foundMate) this.assist = this.passer;
    p.from = foundMate ? this.passer : -1;
    p.knock = 0;
    this.passer = -1;
    Object.assign(b, { owner: p.i, held: false, shot: false });
    this.shot = null;
    this.receiver = -1;
    this.aerial = false;
    this.swing = null;
    if (p.side !== this.possession) {
      this.won = this.now;
      for (const h of this.users) {
        h.mark = 0;
        if (h.side !== p.side) h.lost = this.now;
      }
    }
    this.possession = p.side;
    p.thinkAt = this.now + 0.1 + this.mind(p).think * (0.7 + 0.6 * this.dice.next());
    const side = this.hands[p.side];
    if (side) this.control(side, p);
    const h = this.handOf(p);
    // The first touch: the harder the ball comes, the more it takes to kill it.
    const rough = clamp((hard - 9) / 14, 0, 1) * (1 - p.skill.touch) * 0.8;
    // The user takes it where the stick points, or stops it dead.
    p.wish = h ? this.steering(h, p) : { ...p.want };
    const q = h?.queued;
    for (const u of this.users) u.queued = null;
    // It is his, but it rolls on until it is at his foot.
    p.touchAt = this.now + (stolen ? 2 * TICK : Math.max(2 * TICK, this.comes(p, 0.17).t));
    p.trap = { rough, then: q && this.now < q.till ? q : null };
  }

  /** The goalkeeper has it in his hands. */
  hold(k: Body) {
    this.flagged.clear();
    Object.assign(this.ball, { owner: k.i, held: true, shot: false, vy: 0, vel: { x: 0, z: 0 }, netted: false });
    this.shot = null;
    this.receiver = -1;
    this.aerial = false;
    this.swing = null;
    this.passer = this.assist = -1;
    this.last = k.i;
    this.possession = k.side;
    const h = this.hands[k.side];
    k.thinkAt = this.now + (h && !h.pro ? 5 : 1.5);
    if (h) this.control(h, k);
    this.drop();
  }

  /* ----------------------------------------------------------- slide tackles */

  slideIn(b: Body, dir: Vec | null = null) {
    const a = b.a, ball = this.ball;
    if (a.tackle > 0 || a.fall > 0 || this.now < b.duelAt - 0.3) return;
    const far = dist(soon(ball, 0.25), a.pos), v = clamp(Math.max(len(a.vel.x, a.vel.z) + 1.2, far * 2.4), 5.5, 9);
    // Towards the ball if it is anywhere near (to where his foot will meet it), otherwise the way he points.
    let t = 0;
    while (t < SLIDE && dist(soon(ball, t), a.pos) > 0.8 + v * t * (1 - 0.6 * t)) t += 2 * TICK;
    const to = soon(ball, t), way = far < 5 ? unit(to.x - a.pos.x, to.z - a.pos.z) : (dir ?? ahead(a.facing));
    a.vel = { x: way.x * v, z: way.z * v };
    a.aim = facingOf(way.x, way.z);
    a.tackle = TACKLE_TIME;
    b.slide = { won: false, hit: false };
    b.duelAt = this.now + 1.6;
  }

  private slides() {
    const ball = this.ball;
    for (const b of this.bodies) {
      const a = b.a, s = b.slide;
      if (!s || a.tackle < TACKLE_TIME - SLIDE || a.tackle > TACKLE_TIME - 0.08 || s.won) continue;
      const v = ahead(a.facing), foot = { x: a.pos.x + v.x * 0.88, z: a.pos.z + v.z * 0.88 };
      const o = ball.owner !== null ? this.bodies[ball.owner] : null;
      if (o?.side === b.side) continue;
      if (dist(foot, ball.pos) < 0.5 && ball.y < 0.6 && !ball.held) {
        s.won = true;
        if (o && !s.hit && this.through(a.pos, o.a.pos, ball.pos) && this.dice.next() < 0.65) {
          // From behind, through the man's legs.
          s.hit = true;
          o.a.fall = FALL_TIME;
          this.foul(b, o, true);
          return;
        }
        // Skipped over? A good dribbler in the middle of a skill move often is.
        if (o && o.a.skill > 0 && this.dice.next() < 0.6) continue;
        this.count(b, "won");
        if (o && dist(o.a.pos, a.pos) < 1.4 && this.dice.next() < 0.6) o.a.fall = FALL_TIME * 0.6;
        const w = this.dice.error() * 0.3, speed = 5 + this.dice.next() * 4;
        Object.assign(ball, { owner: null, vel: { x: (v.x - v.z * w) * speed, z: (v.z + v.x * w) * speed }, vy: 0.8, shot: false });
        if (o) o.touchAt = this.now + 0.5;
        this.last = b.i;
        this.flagged.clear();
        this.possession = b.side;
        this.swing = null;
        this.receiver = -1;
        this.cues.push("kick");
        continue;
      }
      if (s.hit) continue;
      // The man instead of the ball: anywhere along the leg.
      const victim = this.outfield(other(b.side)).find((p) => {
        const x = p.a.pos.x - a.pos.x, z = p.a.pos.z - a.pos.z, on = clamp(x * v.x + z * v.z, 0.3, 0.88);
        return p.a.fall === 0 && p.a.tackle === 0 && len(x - v.x * on, z - v.z * on) < 0.46;
      });
      if (!victim) continue;
      s.hit = true;
      victim.a.fall = FALL_TIME;
      if (victim === o || dist(victim.a.pos, ball.pos) < 2.5) this.foul(b, victim);
    }
  }

  /** The man stands between the slider and the ball. */
  private through(from: Vec, man: Vec, ball: Vec) {
    const u = unit(ball.x - from.x, ball.z - from.z), x = man.x - from.x, z = man.z - from.z, along = x * u.x + z * u.z;
    return along > 0.2 && along < dist(from, ball) && Math.abs(x * u.z - z * u.x) < 0.38;
  }

  private foul(by: Body, on: Body, behind = false) {
    this.stats[by.side].fouls++;
    const spot = { x: clamp(on.a.pos.x, -this.L + 1, this.L - 1), z: clamp(on.a.pos.z, -this.W + 1, this.W - 1) };
    const { box: area, penaltySpot } = this.pitch, box = spot.x * on.dir > this.L - area.deep && Math.abs(spot.z) < area.half;
    this.cues.push("whistle");
    this.tell(box ? "Penalty!" : "Free kick", box ? `Foul on ${on.a.name}` : null, box && on.side === this.viewer ? "good" : "plain");
    const card = cardFor(this, by, on, behind, box, this.dice.next());
    this.stop(box ? { kind: "penalty", side: on.side, spot: { x: on.dir * penaltySpot, z: 0 } } : { kind: "free", side: on.side, spot }, card);
  }

  /** Offside: he was beyond the last defender when the ball was played to him, and now he touches it. */
  private caught(p: Body) {
    if (!this.flagged.has(p.i)) return false;
    this.stats[p.side].offsides++;
    this.cues.push("whistle");
    this.tell("Offside", p.a.name, "plain");
    this.stop({ kind: "free", side: other(p.side), spot: { x: clamp(p.a.pos.x, -this.L + 1, this.L - 1), z: clamp(p.a.pos.z, -this.W + 1, this.W - 1) } });
    return true;
  }

  /** The referee calls the man over and shows him the card (behind a cut of the picture). */
  private book(card: Booking, next: Omit<Restart, "taker">) {
    const man = this.bodies[card.by], a = man.a, r = this.referee, red = card.card === "red";
    this.stats[man.side][card.card]++;
    man.card = card.card;
    this.note(red ? "red_card" : "yellow_card", card.by, card.why);
    this.tell(red ? "Red card" : "Yellow card", `${a.name} · ${card.why}`, "plain", card.card);
    if (red) this.cues.push(man.side === this.viewer ? "groan" : "roar");
    const at = { x: clamp(a.pos.x, -this.L + 5, this.L - 5), z: clamp(a.pos.z, -this.W + 5, this.W - 5) };
    for (const p of this.bodies) {
      this.calm(p);
      p.spot = { ...p.a.pos };
      // Nobody else in the way.
      const x = p.a.pos.x - at.x, z = p.a.pos.z - at.z, d = len(x, z);
      if (p !== man && !p.out && d < 5) p.a.pos = { x: at.x + (d > 0.1 ? x / d : 1) * 5, z: Math.min(at.z + (d > 0.1 ? z / d : 0) * 5, at.z - 1.5) };
    }
    Object.assign(a, { pos: { x: at.x + 0.72, z: at.z }, facing: PI });
    Object.assign(r, { pos: { x: at.x - 0.72, z: at.z }, vel: { x: 0, z: 0 }, facing: 0 });
    this.phase = { kind: "card", t: 0, next, card };
    this.camera = "card";
    this.cuts++;
    this.remember();
  }

  /** He leaves the pitch, and a forward fills the gap if it is at the back. */
  private sendOff(b: Body) {
    const h = this.users.find((u) => u.me === b.i);
    b.out = true;
    b.a.off = true;
    this.lineUp();
    if (h && this.crew.length === 0) h.pro = false; // his match is over: from now on they play the team
    else if (h) {
      // Among friends they get somebody whom the computer has played so far, if there is anybody left.
      const next = this.nearest(this.men[b.side].filter((p) => !this.users.some((u) => u.me === p.i)), b.a.pos);
      h.drop();
      if (next) h.me = next.i;
      else h.benched = true;
    }
    b.a.pos = b.spot = { x: -b.dir * (8 + b.a.index), z: -this.W - 2.4 };
    const help = [...this.men[b.side]].sort((p, q) => q.line - p.line || p.i - q.i)[0];
    if (b.line < 0.5 && help && help.line > b.line + 0.2) {
      help.line = b.line;
      help.a.base = { ...b.a.base };
    }
  }

  /* ------------------------------------------------------------ movement */

  /** Everybody runs: the plan's players to their spots, the user's player where the stick says. */
  private runAll(effort: number) {
    const b = this.ball;
    for (const p of this.bodies) {
      if (p.out) continue;
      const h = this.handOf(p);
      if (this.swing?.by === p.i) {
        this.stepIn(p, this.swing);
        continue;
      }
      if (this.jab?.by === p.i && b.owner === this.jab.on) {
        this.stepOver(p, this.jab.at);
        continue;
      }
      if (h?.steered) {
        if (b.owner === p.i) this.keepClose(p, { ...p.want });
        continue;
      }
      if (this.phase.kind !== "play") {
        this.go(p, p.spot, p.pace * effort);
        continue;
      }
      if (b.owner === p.i) {
        if (b.held) p.want = { x: 0, z: 0 };
        else if (h) p.want = { x: 0, z: 0 }; // hands off the stick: he stops with it
        else carry(this, p);
        if (!b.held) this.keepClose(p, { ...p.want });
      } else if (this.receiver === p.i && !this.swing) this.meetPass(p);
      else if (this.crossing && this.rival === p.i && !this.unread(p.side)) this.meetPass(p);
      else if (this.first[p.side]?.i === p.i && (!p.a.isKeeper || this.receiver < 0) && !this.unread(p.side)) this.chaseLoose(p);
      else if (h && this.jockey(h)) press(this, p, 0.25);
      else if (h?.used && this.led(h)) {
        // Hands off the stick: he stands and watches the ball.
        p.want = { x: 0, z: 0 };
        p.watch = true;
      } else if (p.job) press(this, p, p.job === "press" ? 1.3 : h ? 3 : 5);
      else this.go(p, p.spot, p.pace);
    }
    this.move();
  }

  /** Runs to a spot and stops there gently. */
  go(p: Body, to: Vec, pace: number) {
    const dx = to.x - p.a.pos.x, dz = to.z - p.a.pos.z, d = len(dx, dz);
    const v = d < 0.25 ? 0 : Math.min(pace, d * 2.6);
    p.want = d > 1e-6 ? { x: (dx / d) * v, z: (dz / d) * v } : { x: 0, z: 0 };
  }

  /** On the ball his run and his touches belong together: when it is not where he needs it for the next touch, he fetches it first. */
  private keepClose(p: Body, wish: Vec) {
    p.wish = wish;
    if (this.swing) return;
    const left = Math.max(2 * TICK, p.touchAt - this.now), at = this.runsTo(p, left), q = soon(this.ball, left), f = ahead(p.a.facing);
    if (len(q.x - at.x - f.x * 0.32, q.z - at.z - f.z * 0.32) > (p.quick ? STRETCH : TOUCH)) this.chase(p, left);
  }

  /** Runs onto the ball. */
  private chase(p: Body, lead: number) {
    const b = this.ball, to = { x: b.pos.x + b.vel.x * lead, z: b.pos.z + b.vel.z * lead };
    const u = unit(to.x - p.a.pos.x, to.z - p.a.pos.z), v = this.topSpeed(p);
    p.want = { x: u.x * v, z: u.z * v };
  }

  private meetPass(p: Body) {
    const eta = Math.max(0.04, this.meetAt - this.now), b = this.ball;
    if (this.aerial) {
      // (The defender keeps between him and the goal.)
      const back = p.i === this.receiver ? 0 : 0.5, goal = unit(-p.dir * this.L - this.meeting.x, -this.meeting.z);
      const dx = this.meeting.x + goal.x * back - p.a.pos.x, dz = this.meeting.z + goal.z * back - p.a.pos.z, d = len(dx, dz), v = Math.min(this.topSpeed(p), d / eta);
      p.want = d > 0.05 ? { x: (dx / d) * v, z: (dz / d) * v } : { x: 0, z: 0 };
      return;
    }
    if (dist(p.a.pos, b.pos) < 2.2) return this.chase(p, 0.12);
    // There in time and no sooner: he arrives with the ball.
    const at = this.path.find((q) => q.t >= eta + (this.tick % 6) * TICK) ?? this.path[this.path.length - 1];
    if (!at) return this.chase(p, 0.3);
    const d = dist(p.a.pos, at);
    this.go(p, at, clamp(d / eta + 0.8, 1.5, this.topSpeed(p)));
  }

  private chaseLoose(p: Body) {
    const f = this.first[p.side]!;
    if (dist(p.a.pos, this.ball.pos) < 2.5) return this.chase(p, 0.12);
    const u = unit(f.at.x - p.a.pos.x, f.at.z - p.a.pos.z), v = this.topSpeed(p);
    p.want = { x: u.x * v, z: u.z * v };
  }

  private move() {
    const all = this.bodies, b = this.ball, over = this.pitch.cage ? -0.3 : 2.5; // (how far they get over the lines)
    for (const p of all) {
      const a = p.a;
      if (p.save || p.out) continue; // (diving: see keeper.ts)
      if (a.tackle > 0 || a.fall > 0 || a.catching > 0) {
        const drag = a.tackle > TACKLE_TIME - SLIDE ? 1.5 : 6;
        a.vel.x *= 1 - TICK * drag;
        a.vel.z *= 1 - TICK * drag;
      } else {
        // Before a kick he shortens his stride; after it he swings through.
        const k = (a.kick > KICK_TIME ? 1 : a.kick > 0.12 ? 0.5 : 1) * (this.now < p.slowTill ? 0.55 : 1) * (a.skill > 0 && a.move !== "step" ? 1.12 : 1);
        let ax = p.want.x * k - a.vel.x, az = p.want.z * k - a.vel.z;
        const d = len(ax, az), most = this.gripOf(p) * TICK;
        if (d > most) {
          ax *= most / d;
          az *= most / d;
        }
        a.vel.x += ax;
        a.vel.z += az;
      }
      a.pos.x = clamp(a.pos.x + a.vel.x * TICK, -this.L - over, this.L + over);
      a.pos.z = clamp(a.pos.z + a.vel.z * TICK, -this.W - over, this.W + over);
      this.turn(p, b);
    }
    // Round a man who is sliding or lying there, not through him.
    for (const s of all) {
      if (s.a.fall < 0.3 && s.a.tackle < 0.3) continue;
      const f = ahead(s.a.facing), [back, front] = s.a.tackle > 0 ? [-0.5, 0.8] : [-0.5, 0.5];
      for (const p of all) {
        if (p === s || p.out || p.save || p.a.fall > 0 || p.a.tackle > 0) continue;
        const x = p.a.pos.x - s.a.pos.x, z = p.a.pos.z - s.a.pos.z, on = clamp(x * f.x + z * f.z, back, front), dx = x - f.x * on, dz = z - f.z * on, d = len(dx, dz);
        if (d >= 0.45 || d < 1e-5) continue;
        p.a.pos.x += (dx / d) * (0.45 - d) * 0.3;
        p.a.pos.z += (dz / d) * (0.45 - d) * 0.3;
      }
    }
    // Nobody runs through anybody: the stronger man gives way less.
    for (let i = 0; i < all.length; i++) {
      const p = all[i].a;
      if (p.fall > 0 || p.tackle > 0 || all[i].save || all[i].out) continue;
      for (let j = i + 1; j < all.length; j++) {
        const q = all[j].a;
        const dx = p.pos.x - q.pos.x, dz = p.pos.z - q.pos.z;
        if (dx > 0.8 || dx < -0.8 || dz > 0.8 || dz < -0.8 || q.fall > 0 || q.tackle > 0 || all[j].save) continue;
        const d = len(dx, dz);
        if (d >= 0.78 || d < 1e-5) continue;
        const give = 0.5 + 0.25 * (all[j].skill.strength - all[i].skill.strength), out = (0.78 - d) * 0.5;
        p.pos.x += (dx / d) * out * give * 2;
        p.pos.z += (dz / d) * out * give * 2;
        q.pos.x -= (dx / d) * out * (1 - give) * 2;
        q.pos.z -= (dz / d) * out * (1 - give) * 2;
      }
    }
  }

  private turn(p: Body, b: Ball) {
    const a = p.a;
    let want: number, rate: number;
    if (a.aim !== null && (a.kick > 0 || a.tackle > 0)) [want, rate] = [a.aim, a.tackle > 0 ? 24 : 13];
    else if (a.tackle > 0 || a.fall > 0 || a.dive || a.catching > 0) return;
    else {
      const v = len(a.vel.x, a.vel.z), toBall = facingOf(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
      const watch = b.owner !== p.i && (v < 0.7 || (p.watch && v < 4.4));
      if (b.owner === p.i && v < 0.7) return; // at rest with the ball: stays as he is
      want = watch ? toBall : facingOf(a.vel.x, a.vel.z);
      rate = this.byHand(p) ? 12 : 8;
    }
    a.facing = wrap(a.facing + clamp(wrap(want - a.facing), -rate * TICK, rate * TICK));
  }

  /* ------------------------------------------------------ goals, lines, time */

  private rollBall() {
    const hit = roll(this.ball, this.pitch);
    if (!hit) return;
    this.cues.push(hit === "wood" ? "post" : "wall");
    if (this.shot && hit === "wall") this.wide();
    else if (this.shot) {
      this.note("chance", this.shot.by, "Off the woodwork");
      this.tell("Off the woodwork!", null, "plain");
    }
    this.ball.shot = false;
    this.shot = null;
  }

  /** A shot has missed the goal: is it worth a word? */
  private wide() {
    const { x, z } = this.ball.pos;
    if (!this.shot || Math.abs(x) < this.L - 1 || Math.abs(z) > this.G + 4 * this.k) return;
    this.cues.push("groan");
    this.note("chance", this.shot.by, "Just wide");
    this.tell("So close!", this.agents[this.shot.by].name, "plain");
  }

  private rules() {
    const b = this.ball;
    if (b.held) return this.time();
    if (b.netted) return this.goal(b.pos.x > 0 ? "home" : "away");
    if (this.pitch.cage) return this.time(); // the ball is never out
    const touched = this.bodies[this.last].side;
    if (Math.abs(b.pos.x) > this.L + 0.11) {
      const end: Side = b.pos.x > 0 ? "away" : "home"; // whose goal line
      const s = b.pos.x > 0 ? 1 : -1, side = b.pos.z >= 0 ? 1 : -1;
      this.wide();
      if (touched === end) {
        this.stats[other(end)].corners++;
        this.stop({ kind: "corner", side: other(end), spot: { x: s * (this.L - 0.35), z: side * (this.W - 0.35) } });
      } else this.stop({ kind: "goalkick", side: end, spot: { x: s * (this.L - 5.5), z: side * 5.5 } });
      return;
    }
    // (A throw-in starts behind the line and is on its way in.)
    if (Math.abs(b.pos.z) > this.W + 0.11 && b.vel.z * b.pos.z >= 0) {
      const z = b.pos.z > 0 ? 1 : -1;
      this.stop({ kind: "throw", side: other(touched), spot: { x: clamp(b.pos.x, -this.L + 1, this.L - 1), z: z * (this.W + 0.15) } });
      return;
    }
    this.time();
  }

  /** The whistle comes when time is up and nobody is about to score (but not much later). */
  private time() {
    const late = this.played - this.half0 * (this.half === 3 ? EXTRA : 1);
    if (late < 0) return;
    const hot = this.ball.shot || (this.ball.owner !== null && !this.ball.held && this.ball.pos.x * this.bodies[this.ball.owner].dir > 24);
    if (hot && late < 7) return;
    const level = this.score.home === this.score.away;
    this.whistleOff(this.half === 1 || (this.half === 2 && this.laws.golden && level) ? "half" : "over");
  }
  private whistleOff(kind: "half" | "over") {
    this.cues.push("whistle-long");
    this.swing = null;
    this.drop();
    this.receiver = -1;
    for (const p of this.bodies) if (!p.out) p.spot = { x: p.a.pos.x * 0.8, z: p.a.pos.z * 0.8 + 3 };
    this.phase = { kind, t: 0 };
  }

  /** After a goal: the kick-off, unless it has decided the match. */
  private goesOn(side: Side) {
    const { home, away } = this.score, first = this.laws.first || MOST_GOALS;
    if (this.half !== 3 && Math.max(home, away) < first) return this.place({ kind: "kickoff", side: other(side), spot: { x: 0, z: 0 } });
    for (const p of this.bodies) this.calm(p);
    Object.assign(this.ball, restingBall({ x: 0, z: 0 }));
    this.camera = "broadcast";
    this.cuts++;
    this.whistleOff("over");
    this.remember();
  }

  private tell(text: string, sub: string | null, tone: Game["news"]["tone"], card?: Card) {
    this.news = { id: this.news.id + 1, text, sub, tone, card };
  }

  private goal(side: Side) {
    const touch = this.bodies[this.last], shooter = this.shot ? this.bodies[this.shot.by] : null;
    const by = shooter?.side === side ? shooter : touch;
    const own = by.side !== side;
    const penalty = Boolean(this.shot?.penalty) && !own;
    const helper = !own && !penalty && this.assist !== by.i ? this.assist : -1, mate = helper < 0 ? null : this.agents[helper].name;
    this.score[side]++;
    this.goals.push({ side, minute: this.minuteOf(), name: by.a.name, assist: mate, own, penalty, by: by.i, mate: helper });
    this.possession = side;
    this.sinceGoal = 0;
    this.cues.push("net", side === this.viewer ? "roar" : "groan");
    this.tell(own ? "Own goal!" : "Goal!", own ? by.a.name : mate ? `${by.a.name} · assist ${mate}` : by.a.name, "goal");
    this.swing = null;
    this.drop();
    this.shot = null;
    // An own goal is celebrated by the forward who is nearest.
    const star = own ? (this.nearest(this.outfield(side), this.ball.pos) ?? by) : by;
    this.phase = {
      kind: "goal", t: 0, side, scorer: star.i,
      flag: { x: star.dir * (this.L - (this.pitch.cage ? 6.5 : 4)), z: (star.a.pos.z >= 0 ? 1 : -1) * (this.W - (this.pitch.cage ? 6 : 5)) },
    };
  }

  private celebrate(ph: Extract<Phase, { kind: "goal" }>, skip: boolean) {
    ph.t += TICK;
    const hero = this.bodies[ph.scorer], d = hero.dir, run = ph.t > 0.7;
    if (run) this.camera = "celebrate";
    for (const p of this.bodies) {
      if (p.out) continue;
      const a = p.a, ours = p.side === ph.side;
      p.watch = false;
      a.celebrate = ours && ph.t > 0.35 && ph.t < 3.1;
      a.star = p === hero && ph.t > 1.7 && ph.t < 3.1;
      if (p === hero) this.go(p, ph.flag, a.star ? 0 : 8.4);
      else if (ours && !a.isKeeper) {
        const ring = (a.index / (this.pitch.men - 1)) * PI * 2, c = ahead(ring);
        this.go(p, { x: hero.a.pos.x - d * (1.5 + c.x * 1.4), z: hero.a.pos.z - c.z * 2 - Math.sign(ph.flag.z) * 0.5 }, 8);
      } else this.go(p, a.isKeeper ? a.pos : { x: a.pos.x - d * 8, z: a.pos.z }, 1.2);
    }
    this.move();
    this.landings();
    this.rollBall();
    if (ph.t > 3.3 || (skip && ph.t > 0.8)) {
      const end = this.filmed - Math.round((ph.t - REPLAY.after) * 60), start = Math.max(end - Math.round((REPLAY.before + REPLAY.after) * 60), this.filmed - FRAMES + 2, this.sceneFrom);
      for (const p of this.bodies) this.calm(p);
      if (skip || end - start < 60) return this.goesOn(ph.side);
      this.phase = { kind: "replay", at: start, end, side: ph.side, scorer: ph.scorer };
      this.camera = "replay";
      this.cuts++;
      this.showFrame(start);
      this.remember();
    }
  }

  /* --------------------------------------------------------------- restarts */

  private stop(next: Omit<Restart, "taker">, card: Booking | null = null) {
    this.phase = { kind: "dead", t: 0, next, card };
    this.flagged.clear();
    this.swing = null;
    this.drop();
    this.shot = null;
    this.receiver = -1;
    this.aerial = false;
    this.ball.shot = false;
    this.ball.owner = null;
    for (const p of this.bodies) p.spot = { ...p.a.pos };
  }

  private calm(p: Body) {
    Object.assign(p.a, { dive: 0, celebrate: false, star: false, kick: 0, aim: null, poke: 0, tackle: 0, fall: 0, catching: 0, skill: 0, vel: { x: 0, z: 0 } });
    Object.assign(p, { trap: null, quick: false, slide: null, save: null, slowTill: 0, duelAt: 0, touchAt: 0, waited: 0, goTill: 0, dash: 0, want: { x: 0, z: 0 }, wish: { x: 0, z: 0 } });
  }

  /** Everybody takes up position for a restart (behind a cut of the picture), and one of them goes to the ball. */
  private place(next: Omit<Restart, "taker">) {
    const taker = this.shapeUp(next.side, next.spot, next.kind);
    this.phase = { kind: "restart", t: 0, r: { ...next, taker } };
    this.camera = next.kind === "penalty" ? "penalty" : "broadcast";
    this.cuts++;
    this.sceneFrom = this.filmed;
    for (const h of this.users) {
      h.mark = h.urge = h.rush = h.lean = 0;
      this.control(h, next.side === h.side ? this.bodies[taker] : next.kind === "penalty" ? this.keeper(h.side) : (this.defender(h.side) ?? this.bodies[h.me]));
    }
    if (next.kind === "kickoff") this.cues.push("whistle");
    this.remember();
  }

  private shapeUp(side: Side, spot: Vec, kind: RestartKind): number {
    const b = this.ball;
    Object.assign(b, restingBall({ ...spot }));
    this.possession = side;
    this.passer = this.assist = -1;
    this.first = { home: null, away: null };
    this.path = [];
    for (const p of this.bodies) this.calm(p);
    const d = side === "home" ? 1 : -1, mates = this.outfield(side), all = this.bodies.filter((p) => !p.out);
    // (Of several friends the best shot.)
    const star = this.pros(side).map((h) => this.bodies[h.me]).sort((p, q) => q.skill.shot - p.skill.shot || p.i - q.i)[0];
    let taker: Body;
    if (kind === "goalkick") taker = this.keeper(side);
    // Who plays one man takes the penalties, and the free kicks that can go straight in.
    else if (star && (kind === "penalty" || (kind === "free" && dist(spot, { x: d * this.L, z: 0 }) < Math.min(30, 0.9 * this.L)))) taker = star;
    else if (kind === "penalty") taker = [...mates].sort((p, q) => q.skill.shot - p.skill.shot || p.i - q.i)[0];
    else if (kind === "kickoff") taker = [...mates].sort((p, q) => q.line - p.line || Math.abs(p.a.base.z) - Math.abs(q.a.base.z))[0];
    else {
      // The nearest man by his usual place, but not the last defender for a corner.
      const list = kind === "corner" ? mates.filter((p) => p.line > 0.2) : mates;
      const home = (p: Body): Vec => ({ x: mix(p.a.base.x, spot.x, 0.55), z: p.a.base.z });
      taker = [...list].sort((p, q) => dist(home(p), spot) - dist(home(q), spot) || p.i - q.i)[0];
    }
    if (kind === "kickoff") {
      for (const p of all) p.a.pos = { x: p.dir * Math.min(p.a.base.x * p.dir, -1.5), z: p.a.base.z };
      taker.a.pos = { x: -d * 0.55, z: 0 };
      const near = mates.filter((p) => p !== taker).sort((p, q) => q.line - p.line || p.i - q.i)[0];
      if (near) near.a.pos = this.pitch.cage ? { x: -d * 2.2, z: 4.5 } : { x: -d * 4, z: 6 };
    } else {
      plan(this);
      for (const p of all) p.a.pos = { ...p.spot };
      restartBy(this, kind, side, spot, taker);
      const run = kind === "penalty" ? 1.9 : kind === "goalkick" ? 0.75 : 0.5;
      if (kind === "throw") taker.a.pos = { x: spot.x, z: spot.z + Math.sign(spot.z) * 0.1 };
      else if (kind === "corner") taker.a.pos = { x: spot.x + d * 0.35, z: spot.z + Math.sign(spot.z) * 0.35 };
      else taker.a.pos = { x: spot.x - d * run, z: spot.z - (kind === "penalty" ? 0.4 * d : 0) };
    }
    for (const p of all) {
      p.spot = { ...p.a.pos };
      p.a.facing = facingOf(b.pos.x - p.a.pos.x, b.pos.z - p.a.pos.z);
      p.watch = true;
      p.pace = 3;
    }
    if (kind === "throw" || kind === "corner") taker.a.facing = facingOf(-spot.x * 0.2 + d * 4, -spot.z);
    b.owner = taker.i;
    b.held = kind === "throw";
    this.last = taker.i;
    Object.assign(this.referee, { pos: this.pitch.cage ? { x: clamp(spot.x - d * 3, -this.L + 4, this.L - 4), z: -this.W + 1.1 } : { x: clamp(spot.x - d * 9, -this.L + 6, this.L - 6), z: clamp(spot.z * 0.6 - 7, -this.W + 5, this.W - 5) }, vel: { x: 0, z: 0 } });
    return taker.i;
  }

  private restartStep(ph: Extract<Phase, { kind: "restart" }>) {
    ph.t += TICK;
    const { r } = ph, taker = this.bodies[r.taker], h = this.handOf(taker);
    const inwards: Vec = r.kind === "throw" ? unit(taker.dir * 0.8, -r.spot.z) : r.kind === "kickoff" ? { x: -taker.dir, z: 0 } : { x: taker.dir, z: 0 };
    for (const p of this.bodies) {
      if (p.out) continue;
      // The taker runs up to the ball; everybody else waits for it.
      if (this.swing?.by === p.i) this.stepIn(p, this.swing);
      else this.go(p, p.spot, p.pace);
    }
    if (r.kind === "throw") {
      this.ball.pos = { ...taker.a.pos };
      this.ball.y = 2.0;
    }
    if (!this.swing) {
      if (h) {
        const dir = h.pointing(), way = dir ?? inwards;
        h.mate = r.kind === "penalty" ? -1 : r.kind === "throw" ? this.thrownTo(taker, way).i : r.kind === "corner" && !dir ? (attackerFor(this, taker)?.i ?? -1) : (this.meantBy(h, taker, way)?.i ?? -1);
        // Right after the picture has changed a button was still meant for what happened before; only the kick-off is waited for.
        const o = ph.t > 0.25 || r.kind === "kickoff" ? this.order(h) : null;
        if (o) this.takeRestart(r, taker, o, o.way ?? way);
        else if (!h.charge && ph.t > (this.crew.length ? 6 : 9)) this.takeRestart(r, taker, { key: r.kind === "penalty" ? A : B, t: 0.1, flick: 0 }, inwards);
      } else if (ph.t > (r.kind === "penalty" ? 1.8 : 1.1) + this.mind(taker).think) {
        const near = dist(r.spot, { x: taker.dir * this.L, z: 0 }) < Math.min(25, 0.75 * this.L);
        if (r.kind === "penalty" || (r.kind === "free" && near)) this.takeRestart(r, taker, { key: A, t: 0.5, flick: 0 }, inwards);
        else this.takeRestart(r, taker, { key: B, t: 0.1, flick: r.kind === "corner" || (r.kind === "goalkick" && this.dice.next() < 0.5) ? UP : 0 }, inwards);
      }
    }
    const keeps = r.kind === "penalty" ? this.handOf(this.keeper(other(r.side))) : null;
    if (keeps?.sweep) keeps.lean = keeps.sweep.x;
    // Waiting for a penalty the goalkeeper stays on his line; the user picks his corner with the stick.
    this.move();
    const s = this.swing;
    if (s && this.now >= s.at) {
      this.swing = null;
      // (Seen from behind the taker: when he attacks towards −x, right on the stick is −z.)
      if (r.kind === "penalty") {
        const x = keeps && (Math.abs(keeps.stick.x) > 0.3 ? keeps.stick.x : keeps.lean);
        this.guess = x === null ? null : Math.abs(x) > 0.3 ? Math.sign(x) * taker.dir : 0;
      }
      s.go();
    }
  }

  /** Whom a throw-in is meant for: nobody can throw it across the whole pitch. */
  private thrownTo(taker: Body, way: Vec): Body {
    const near = this.outfield(taker.side).filter((p) => p !== taker && dist(p.a.pos, taker.a.pos) < 20);
    const to = choosePass(this, taker, way, false, 9)?.to;
    return to && near.includes(to) ? to : this.nearest(near.length ? near : this.outfield(taker.side).filter((p) => p !== taker), taker.a.pos)!;
  }

  private takeRestart(r: Restart, taker: Body, o: Order, way: Vec) {
    const user = this.handOf(taker), { key, t, flick } = o, man = o.who === undefined ? null : this.bodies[o.who];
    if (key === Y && flick === DOWN) return; // (they wait where they are)
    const style = flick === LEFT ? 0 : flick;
    switch (r.kind) {
      case "penalty": {
        // Seen from behind the taker: right on the stick is right in the goal.
        const x = (user?.stick.x ?? 0) * taker.dir;
        const aim = o.aim ?? (user ? (Math.abs(x) > 0.25 ? clamp(x * 1.15, -1, 1) : 0) : [-0.9, 0.9, -0.8, 0.8, 0][Math.floor(this.dice.next() * 5)]);
        return this.shoot(taker, user ? clamp(t / FULL, 0.2, 1) : 0.3 + this.dice.next() * 0.4, aim, { style, windup: SWING.penalty, kind: "penalty" });
      }
      case "corner": {
        const box = attackerFor(this, taker, man), high = key === A || (!man && t > TAP) || (flick !== 0 && flick !== DOWN) || (man !== null && box !== null);
        const to = man ?? (high ? box : choosePass(this, taker, way, false)?.to);
        const target = to ?? box ?? this.outfield(taker.side).find((p) => p !== taker)!;
        return high || !to ? this.cross(taker, target) : this.pass(taker, target, false, { go: flick === DOWN });
      }
      case "throw": {
        const to = man && dist(man.a.pos, taker.a.pos) < 24 ? man : this.thrownTo(taker, way);
        const at = { x: to.a.pos.x + to.a.vel.x * 0.4, z: to.a.pos.z + to.a.vel.z * 0.4 }, d = Math.min(24, dist(this.ball.pos, at)), u = unit(at.x - this.ball.pos.x, at.z - this.ball.pos.z);
        const fly = 0.42 + d / 26, f = flight(this.ball, { x: this.ball.pos.x + u.x * d, z: this.ball.pos.z + u.z * d }, 0.7, fly);
        taker.a.facing = facingOf(u.x, u.z);
        this.strike(taker, f.vel, f.vy);
        this.cues.pop(); // thrown, not kicked
        return this.sendTo(taker, to, fly);
      }
      case "free":
        if (key === A && !o.way && dist(r.spot, { x: taker.dir * this.L, z: 0 }) < this.freeRange) return this.shoot(taker, clamp(t / FULL, 0.35, 1), user && this.aimOf(user, o), { style, windup: 0.4 });
        break;
    }
    const p = passFor(key, t, key === A ? UP : flick, this.k), high = r.kind !== "kickoff" && p.high, { into, firm } = p;
    const to = man ?? choosePass(this, taker, way, high, high && (key === A || !user) ? 34 * this.k : p.far, into)?.to ?? this.nearest(this.outfield(taker.side).filter((q) => q !== taker), taker.a.pos) ?? this.keeper(taker.side);
    this.pass(taker, to, high, { into, firm, go: flick === DOWN, windup: r.kind === "goalkick" ? SWING.keeper : undefined });
  }

  /* ---------------------------------------------------------------- pictures */

  private moveReferee() {
    const r = this.referee, b = this.ball.pos, d = this.possession === "home" ? 1 : -1;
    // (On a small pitch he stays at the boards, out of everybody's way.)
    const t = this.pitch.cage ? { x: clamp(b.x - d * 3, -this.L + 4, this.L - 4), z: -this.W + 1.1 } : { x: clamp(b.x - d * 9, -this.L + 10, this.L - 10), z: clamp(b.z * 0.7 - 7, -this.W + 6, this.W - 6) };
    const dx = t.x - r.pos.x, dz = t.z - r.pos.z, far = len(dx, dz), v = far < 1.5 ? 0 : Math.min(far > 8 ? 6.4 : 3.6, far * 0.9);
    const k = TICK * 3;
    r.vel.x += ((dx / (far || 1)) * v - r.vel.x) * k;
    r.vel.z += ((dz / (far || 1)) * v - r.vel.z) * k;
    r.pos.x += r.vel.x * TICK;
    r.pos.z += r.vel.z * TICK;
    const want = len(r.vel.x, r.vel.z) > 3.4 ? facingOf(r.vel.x, r.vel.z) : facingOf(b.x - r.pos.x, b.z - r.pos.z);
    r.facing = wrap(r.facing + clamp(wrap(want - r.facing), -5 * TICK, 5 * TICK));
  }

  /** Films the last seconds, for the replay of a goal. */
  private record() {
    if (this.unseen) return void this.filmed++;
    const f = this.film;
    let o = (this.filmed++ % FRAMES) * (this.bodies.length * KEPT + TAIL);
    for (const { a } of this.bodies) {
      f.set([a.pos.x, a.pos.z, a.vel.x, a.vel.z, a.facing, a.kick, KINDS.indexOf(a.kickKind), a.contactIn, a.tackle, a.skill, a.fall, a.catching, a.dive, a.reachY, a.foot!, a.poke!, SKILL_MOVES.indexOf(a.move ?? "spin")], o);
      o += KEPT;
    }
    const b = this.ball, t = this.touch;
    f.set([b.pos.x, b.y, b.pos.z, b.owner ?? -1, Number(b.held), Number(b.shot), Number(b.netted), this.receiver, t?.player ?? -1, t?.in ?? 0, t?.way ?? 0], o);
  }

  private showFrame(at: number) {
    if (this.unseen) return;
    const f = this.film, i = Math.floor(at), k = at - i, size = this.bodies.length * KEPT + TAIL;
    let o = (i % FRAMES) * size, n = ((i + 1) % FRAMES) * size;
    for (const { a } of this.bodies) {
      a.pos.x = mix(f[o], f[n], k);
      a.pos.z = mix(f[o + 1], f[n + 1], k);
      a.vel.x = f[o + 2];
      a.vel.z = f[o + 3];
      a.facing = wrap(f[o + 4] + wrap(f[n + 4] - f[o + 4]) * k);
      [a.kick, a.contactIn, a.tackle, a.skill, a.fall, a.catching, a.dive, a.reachY] = [f[o + 5], f[o + 7], f[o + 8], f[o + 9], f[o + 10], f[o + 11], f[o + 12], f[o + 13]];
      a.kickKind = KINDS[f[o + 6]];
      a.foot = f[o + 14] > 0 ? 1 : -1;
      a.poke = f[o + 15];
      a.move = SKILL_MOVES[f[o + 16]];
      o += KEPT;
      n += KEPT;
    }
    const b = this.ball;
    b.pos.x = mix(f[o], f[n], k);
    b.y = mix(f[o + 1], f[n + 1], k);
    b.pos.z = mix(f[o + 2], f[n + 2], k);
    b.owner = f[o + 3] < 0 ? null : f[o + 3];
    b.held = f[o + 4] > 0;
    b.shot = f[o + 5] > 0;
    b.netted = f[o + 6] > 0;
    this.filmTouch = f[o + 8] < 0 ? null : { player: f[o + 8], in: f[o + 9], way: f[o + 10] };
    this.receiver = -1;
  }

  private replayStep(skip: boolean) {
    const ph = this.phase as Extract<Phase, { kind: "replay" }>;
    this.timeScale = REPLAY.speed;
    ph.at += REPLAY.speed;
    if (!skip && ph.at < ph.end) return this.showFrame(ph.at);
    this.timeScale = 1;
    this.goesOn(ph.side);
  }

  private remember() {
    if (this.unseen) return;
    let i = 0;
    for (const a of [...this.agents, this.referee]) {
      this.before[i++] = a.pos.x;
      this.before[i++] = a.pos.z;
      this.before[i++] = a.facing;
    }
    this.before.set([this.ball.pos.x, this.ball.y, this.ball.pos.z], i);
  }

  /** For a smooth picture between two steps: everybody `k` (0–1) of the way from the last step to this one. The next step undoes it. */
  blend(k: number) {
    this.unblend();
    this.blended = true;
    let i = 0;
    const go = (now: number) => {
      const was = this.before[i];
      this.after[i++] = now;
      return was + (now - was) * k;
    };
    for (const a of [...this.agents, this.referee]) {
      a.pos.x = go(a.pos.x);
      a.pos.z = go(a.pos.z);
      const was = this.before[i];
      this.after[i++] = a.facing;
      a.facing = was + wrap(a.facing - was) * k;
    }
    const b = this.ball;
    b.pos.x = go(b.pos.x);
    b.y = go(b.y);
    b.pos.z = go(b.pos.z);
  }

  private unblend() {
    if (!this.blended) return;
    this.blended = false;
    let i = 0;
    for (const a of [...this.agents, this.referee]) {
      a.pos.x = this.after[i++];
      a.pos.z = this.after[i++];
      a.facing = this.after[i++];
    }
    [this.ball.pos.x, this.ball.y, this.ball.pos.z] = [this.after[i], this.after[i + 1], this.after[i + 2]];
  }
}

const KINDS: KickKind[] = ["pass", "chip", "shot", "penalty", "header", "volley", "keeper", "punt", "finesse", "power"];
