import type { Game } from "@/lib/play/game";

import type { Situation } from "./hud";

/** What the page shows besides the picture. It changes a few times a minute, not with every picture. */
export type Scene = {
  state: Game["state"];
  minute: number;
  home: number;
  away: number;
  camera: string;
  face: number;
  me: number;
  steering: boolean;
  /** 3 = extra time. */
  half: number;
  homeReds: number;
  awayReds: number;
  /** The player under control has a yellow card. */
  booked: boolean;
} & Situation;

export const look = (g: Game, face: number): Scene => {
  const r = g.restart, me = g.bodies[g.me], { pro } = g, held = g.ball.held && g.ball.owner === g.me, from = r ? r.spot : me.a.pos;
  return {
    state: g.state, minute: g.minute, home: g.score.home, away: g.score.away, camera: g.camera, face, me: g.me,
    steering: g.pointer !== null, half: g.half, homeReds: g.stats.home.red, awayReds: g.stats.away.red, booked: me.card === "yellow",
    attacking: g.attacking, held: held && !r,
    close: Math.sqrt((me.dir * g.L - from.x) ** 2 + from.z ** 2) < (r ? g.freeRange : g.range), cross: g.crossing && g.onBall,
    restart: r && (pro || r.side === g.viewer || r.kind === "penalty") ? r.kind : null,
    against: r !== null && (pro ? r.taker !== g.me : r.side !== g.viewer),
    pro, mine: g.onBall, lost: g.stranded ? "offside" : g.covered ? "covered" : null,
  };
};
export const same = (a: Scene, b: Scene) => (Object.keys(a) as (keyof Scene)[]).every((k) => a[k] === b[k]);
