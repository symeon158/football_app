/** A match nobody plays: something to look at on a home ground. No break, no replays, and nobody keeps the score. */
import type { Format } from "../match3d/pitch";
import { A, IDLE, pack } from "./controls";
import { Game } from "./game";
import { sideFor } from "./small";
import type { PlayTeam } from "./team";

const SLOTS = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const eleven = (name: string): PlayTeam => ({
  name, slots: SLOTS, cards: SLOTS.map((_, i) => ({ name: `${name} ${i + 1}`, overall: 76, pace: 76, shooting: 70, passing: 80, dribbling: 76, defending: 74, physicality: 74 })),
});

export function kickabout(home: string, away: string, format: Format) {
  const game = new Game({ home: sideFor(eleven(home), format), away: sideFor(eleven(away), format), seed: 7, level: "normal", half: 1e6, format, auto: true });
  /** One step on. A goal is celebrated, but its replay belongs to another camera: skipped, as if with the button. */
  const step = () => game.step(game.camera === "replay" && game.tick % 2 ? pack(0, 0, A) : IDLE);
  game.start();
  for (let i = 0; i < 600; i++) step(); // (it has already begun)
  return { game, step };
}
