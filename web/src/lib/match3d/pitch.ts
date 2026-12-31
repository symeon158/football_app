/** How many play, and where: the full pitch, or a small one with boards all the way round. */
export type Format = "11v11" | "5v5" | "3v3";

/** A pitch (metres). x runs from goal to goal, z across, the middle is 0, 0. */
export type Pitch = {
  readonly format: Format;
  /** Players in a side, the goalkeeper included. */
  readonly men: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly goalHalf: number;
  readonly goalHeight: number;
  readonly goalDepth: number;
  /** The penalty spot, from the middle of the pitch. */
  readonly penaltySpot: number;
  /** The penalty area: from the goal line, and to each side of the middle. */
  readonly box: { readonly deep: number; readonly half: number };
  /** The centre circle; the arc at the box has the same radius. */
  readonly circle: number;
  /** So far away the opponents stay at a free kick. */
  readonly gap: number;
  /** The ball comes off the boards: no throw-ins, corners or goal kicks. */
  readonly cage: boolean;
  /** Distances in the tactics, compared with the full pitch. */
  readonly scale: number;
  /** From how far a goal is a danger (metres, squared). */
  readonly near: number;
  /** Where the teams stand before the match (z). */
  readonly lineUp: number;
  /** Nobody is sent off once so many of a side are. */
  readonly mostRed: number;
  /** The time a goalkeeper needs to read a shot, compared with the full pitch: where every shot comes from close by he is ready for it. */
  readonly reading: number;
};

export const PITCHES: Record<Format, Pitch> = {
  "11v11": {
    format: "11v11", men: 11, halfLength: 52.5, halfWidth: 34, goalHalf: 3.66, goalHeight: 2.44, goalDepth: 2, penaltySpot: 41.5, box: { deep: 16.5, half: 20.16 },
    circle: 9.15, gap: 9.2, cage: false, scale: 1, near: 225, lineUp: 9, mostRed: 4, reading: 1,
  },
  "5v5": {
    format: "5v5", men: 5, halfLength: 25, halfWidth: 16, goalHalf: 2.2, goalHeight: 2.1, goalDepth: 1.4, penaltySpot: 17, box: { deep: 8, half: 8 },
    circle: 4, gap: 5, cage: true, scale: 0.5, near: 110, lineUp: 7, mostRed: 2, reading: 0.5,
  },
  "3v3": {
    format: "3v3", men: 3, halfLength: 18, halfWidth: 12, goalHalf: 1.5, goalHeight: 2, goalDepth: 1.2, penaltySpot: 11.5, box: { deep: 6, half: 6 },
    circle: 3, gap: 4, cage: true, scale: 0.36, near: 80, lineUp: 6, mostRed: 1, reading: 0.4,
  },
};
export const FORMATS = Object.keys(PITCHES) as Format[];
export const PITCH = PITCHES["11v11"];
