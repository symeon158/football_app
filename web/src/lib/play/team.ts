/** The players of a match played by hand: their cards, what those mean on the pitch, and how well the computer plays. */
import type { Agent, Side, Slot, Vec } from "../match3d/director";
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
};

/** Eleven cards and their formation spots, in the same order; the goalkeeper comes first. */
export type PlayTeam = { name: string; slots: Slot[]; cards: PlayCard[] };

export type Level = "easy" | "normal" | "hard";

export const other = (s: Side): Side => (s === "home" ? "away" : "home");
/** The penalty area: metres from the goal line, and to each side of the middle. */
export const BOX = { deep: 16.5, half: 20.16 } as const;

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

/** One player: his picture (`a`, what the 3D view shows) and everything the match knows about him. */
export type Body = {
  readonly i: number;
  readonly side: Side;
  /** The way his side attacks along x. */
  readonly dir: 1 | -1;
  readonly a: Agent;
  readonly skill: Skill;
  /** 0 = the back line … 1 = the forwards. */
  readonly line: number;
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
  /** He may touch the ball / go in for it / do a skill move again from these moments on. */
  touchAt: number;
  duelAt: number;
  skillAt: number;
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
  normal: { think: 0.42, patience: 0.9, duel: 0.7, keep: 0.95, speed: 0.97, error: 1.25, wild: 1.2, trigger: 0.13, eye: 0.9, mark: 0.75, react: 0.42, slide: 0.025, help: 4 },
  hard: { think: 0.24, patience: 0.35, duel: 1.05, keep: 1.1, speed: 1, error: 1, wild: 1, trigger: 0.15, eye: 1, mark: 0.95, react: 0.25, slide: 0.04, help: 6 },
};
/** The user's own team-mates and goalkeeper: the same at every level. */
export const MATES: Mind = { think: 0.3, patience: 1.3, duel: 0.7, keep: 1, speed: 0.98, error: 1, wild: 1, trigger: 0.18, eye: 1, mark: 0.8, react: 0.4, slide: 0.012, help: 0 };
