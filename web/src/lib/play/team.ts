/** The players of a match played by hand: their cards, what those mean on the pitch, and how well the computer plays. */
import type { Tactic } from "../engine/types";
import type { Agent, Side, Slot, Vec } from "../match3d/director";
import type { Look } from "../match3d/look";
import type { Order } from "./hands";
import type { Save } from "./keeper";
import { clamp } from "./maths";

export type PlayCard = {
  name: string;
  overall: number;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physicality: number;
  /** For the match report: the card in the user's collection, and the position on the team sheet. */
  id?: string | null;
  position?: string;
  /** A player whom a user has made: the number on his shirt, and what he looks like. */
  number?: number;
  look?: Look;
  /** The foot he likes better (left out: nobody has asked him). */
  foot?: "left" | "right";
};

/** The cards (eleven, five or three) and their formation spots, in the same order; the goalkeeper comes first. The tactic says how far up the pitch they play. */
export type PlayTeam = { name: string; slots: Slot[]; cards: PlayCard[]; tactic?: Tactic };

export type Level = "easy" | "normal" | "hard";
/** Real minutes a match can take. */
export const LENGTHS = [3, 6, 10] as const;

export const other = (s: Side): Side => (s === "home" ? "away" : "home");

/** What a card gives a player on the pitch: speeds in m/s, the rest from 0 (poor) to 1 (world class). */
export type Skill = {
  run: number;
  sprint: number;
  /** How fast he starts, stops and turns (m/s²). */
  grip: number;
  shot: number;
  pass: number;
  touch: number;
  tackle: number;
  strength: number;
  keep: number;
};

/** 40 and below → 0, 95 and above → 1. */
const part = (rating: number) => clamp((rating - 40) / 55, 0, 1);

export function skillOf(c: PlayCard): Skill {
  return {
    run: 5.4 + 0.9 * part(c.pace),
    sprint: 7.5 + 1.8 * part(c.pace),
    grip: 16 + 6 * part(c.pace),
    shot: part(c.shooting),
    pass: part(c.passing),
    touch: part(c.dribbling),
    tackle: part(c.defending),
    strength: part(c.physicality),
    keep: part(c.overall),
  };
}

/** What a player has done in the match so far. */
export type Deeds = { passes: number; found: number; shots: number; onTarget: number; won: number; saves: number };
export const noDeeds = (): Deeds => ({ passes: 0, found: 0, shots: 0, onTarget: 0, won: 0, saves: 0 });

/** One player: his picture (`a`, what the 3D view shows) and everything the match knows about him. */
export type Body = {
  readonly i: number;
  readonly side: Side;
  /** The way his side attacks along x. */
  readonly dir: 1 | -1;
  readonly a: Agent;
  readonly skill: Skill;
  /** The foot he takes when the ball lies in front of him: 1 = left, −1 = right. How far to the other side it has to lie for the other one (metres). */
  readonly foot: 1 | -1;
  readonly onlyFoot: number;
  /** 0 = the back line … 1 = the forwards. (Changes when somebody has to fill the place of a man sent off.) */
  line: number;
  /** 1 = fresh … 0 = exhausted (sprinting costs, running rests). */
  energy: number;
  /** The velocity he wants, set afresh every tick. */
  want: Vec;
  /** On the ball: where he means to go with it (`want` may first lead him to the ball itself). */
  wish: Vec;
  /** Where the plan sends him, how fast, and whether he keeps his chest to the ball. */
  spot: Vec;
  pace: number;
  watch: boolean;
  /** Defending against the man on the ball: goes to him, or stays between him and the goal. */
  job: "press" | "cover" | null;
  /** Runs in behind the defence until then: he has played the ball and wants it back, or the user has sent him. */
  dash: number;
  /** On the ball: when his foot meets it next. Off it: he may touch it again from this moment on. */
  touchAt: number;
  /** The first touch is still to come: how far the ball will jump off his foot (metres), and what the user wants to do then. */
  trap: { rough: number; then: Order | null } | null;
  /** The next touch was not planned (he turns, or stops): he stretches for the ball. */
  quick: boolean;
  /** He may go in for the ball / do a skill move again from these moments on. */
  duelAt: number;
  skillAt: number;
  /** The next touch plays the ball this much further ahead (metres): he wants to run after it. */
  knock: number;
  /** Beaten or off balance until then: slow. */
  slowTill: number;
  /** The computer on the ball: next decision, and the way he is running. */
  thinkAt: number;
  heading: Vec;
  /** The team-mate he got the ball from (−1 when none). */
  from: number;
  /** Defending: how long he has been standing in front of the ball, and until when he goes in for it. */
  waited: number;
  goTill: number;
  slide: { won: boolean; hit: boolean } | null;
  save: Save | null;
  /** Wants the ball behind the defence: he waits level with it and goes when the pass is played. */
  away: boolean;
  /** The card he has been shown; and whether he is off the pitch for good. */
  card: "yellow" | "red" | null;
  out: boolean;
  did: Deeds;
};

/** How well the computer plays, on top of its cards. */
export type Mind = {
  /** Seconds between decisions on the ball. */
  think: number;
  /** Seconds a defender waits in front of the ball before he goes in. */
  patience: number;
  /** Success in duels, saves and speed (1 = as good as the card). */
  duel: number;
  keep: number;
  speed: number;
  /** Errors in passes and shots (1 = as the card), and how much larger they are in front of goal. */
  error: number;
  wild: number;
  /** Shoots when the chance of scoring is at least this. */
  trigger: number;
  /** How well he sees his team-mates: below 1 he rather runs with the ball. */
  eye: number;
  /** How closely he marks (1 = very), and how long he needs to see where a pass is going (seconds). */
  mark: number;
  react: number;
  /** How readily he slides in when somebody runs past him (chance per tenth of a second). */
  slide: number;
  /** After this many seconds without the ball a team-mate of the user goes in for it too. */
  help: number;
};

export const MINDS: Record<Level, Mind> = {
  easy: { think: 0.55, patience: 1.8, duel: 0.38, keep: 0.72, speed: 0.95, error: 1.5, wild: 3, trigger: 0.07, eye: 0.85, mark: 0.45, react: 0.6, slide: 0.01, help: 3 },
  normal: { think: 0.5, patience: 1.2, duel: 0.55, keep: 0.85, speed: 0.96, error: 1.35, wild: 1.8, trigger: 0.12, eye: 0.88, mark: 0.6, react: 0.52, slide: 0.02, help: 3.5 },
  hard: { think: 0.28, patience: 0.45, duel: 0.95, keep: 1.05, speed: 0.99, error: 1.05, wild: 1.1, trigger: 0.14, eye: 0.97, mark: 0.88, react: 0.3, slide: 0.035, help: 5.5 },
};
/** The user's own team-mates and goalkeeper: the same at every level. */
export const MATES: Mind = { think: 0.3, patience: 1.3, duel: 0.7, keep: 1, speed: 0.98, error: 1, wild: 1, trigger: 0.18, eye: 1, mark: 0.8, react: 0.4, slide: 0.012, help: 0 };
