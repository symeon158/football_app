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
} & Situation;

export const look = (g: Game, face: number): Scene => {
  const r = g.restart, me = g.bodies[g.me], held = g.ball.held && g.ball.owner === g.me;
  return {
    state: g.state, minute: g.minute, home: g.score.home, away: g.score.away, camera: g.camera, face, me: g.me,
    steering: g.pointer !== null,
    attacking: g.attacking, held: held && !r,
    close: Math.sqrt((me.dir * 52.5 - me.a.pos.x) ** 2 + me.a.pos.z ** 2) < 32,
    restart: r && (r.side === g.viewer || r.kind === "penalty") ? r.kind : null,
    against: r !== null && r.side !== g.viewer,
  };
};
export const same = (a: Scene, b: Scene) => (Object.keys(a) as (keyof Scene)[]).every((k) => a[k] === b[k]);
