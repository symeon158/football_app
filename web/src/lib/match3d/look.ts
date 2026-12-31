/** How a player looks whom a user has made (everybody else's looks come from their name). The pictures are in components/match/arena. */
export type Look = {
  /** Which of the faces. */
  head: number;
  /** Centimetres. */
  height: number;
  /** 0 = slim … 4 = strong. */
  build: number;
  /** Which of `BOOTS`. */
  boots: number;
};

export const HEADS = 16;
export const HEIGHT = { least: 165, most: 200 } as const;
export const BUILDS = ["Slim", "Lean", "Average", "Athletic", "Strong"] as const;
export const BOOTS = [
  { name: "White", colour: "#f4f4f5" },
  { name: "Black", colour: "#1b1c20" },
  { name: "Neon yellow", colour: "#e8f23a" },
  { name: "Orange", colour: "#ff5a2c" },
  { name: "Sky blue", colour: "#37d0f0" },
  { name: "Pink", colour: "#f0365f" },
  { name: "Green", colour: "#34d17a" },
  { name: "Gold", colour: "#d9a72b" },
] as const;
