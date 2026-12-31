import type { Agent, Ball, CameraMode, Side, Vec } from "./director";
import type { Pitch } from "./pitch";

/**
 * What the 3D view needs to know to show a match, whoever is behind it: the `Director`, who acts out
 * results from the server, or a `Game` that the user plays by hand (lib/play).
 */
export interface Stage {
  readonly pitch: Pitch;
  /** All players: the home side first, each side in formation order (the goalkeeper is number 0). */
  readonly agents: Agent[];
  readonly referee: Agent;
  readonly ball: Ball;
  readonly camera: CameraMode;
  readonly possession: Side;
  /** Seconds since the last goal; large when none. */
  readonly sinceGoal: number;
  /** Grows by one whenever the picture cuts to somewhere else. */
  readonly cuts: number;
  /** The player a pass is travelling to (−1 when none), and the seconds until he meets it. */
  readonly receiver: number;
  readonly arrivalIn: number;
  /** Slow motion (1 = normal). */
  readonly timeScale: number;
  readonly liningUp: boolean;
  readonly inFocus: boolean;
  /** A shot is flying fast. */
  readonly ballFast: boolean;
  /** The player the pictures are about, and the corner flag he celebrates at. */
  readonly hero: Agent | null;
  readonly party: Vec | null;
  /** The player who is being shown a card (index), or null. */
  readonly booked?: number | null;
  carrier(): Agent | null;
  /** The foot that meets the ball next (a kick, a touch while running, a first touch), or null: so that the leg is there in time. */
  readonly touch?: Touch | null;
  /** Only in a match played by hand: the player the user steers. */
  readonly pointer?: Pointer | null;
}

export type Touch = {
  player: number;
  /** Seconds until foot and ball meet. */
  in: number;
  /** The way the foot pushes the ball (a facing in radians). */
  way: number;
};

export type Pointer = {
  /** Index of the player under control. */
  player: number;
  /** The team-mate a pass would go to right now (−1 when none), and whether he is offside. */
  mate: number;
  offside?: boolean;
  /** The user plays this one man for the whole match, wherever the ball is. */
  stays?: boolean;
  /** He stands offside, so nobody can give him the ball; he is calling for it. */
  stranded?: boolean;
  calling?: boolean;
  /** Friends who play in the same team, and whether they are calling for the ball. */
  friends?: { player: number; calling: boolean }[];
};
