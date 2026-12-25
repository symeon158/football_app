import type { TeamSheet } from "@/lib/engine/types";
import { effectiveRating } from "@/lib/game/team-rating";

import type { PlayTeam } from "./team";

/**
 * A team sheet as eleven players for the pitch. The squad counts as it does in the matches the
 * server plays: somebody out of his position is worse at everything, and a team that fits together
 * is a little better.
 */
export function playTeam(sheet: TeamSheet, slots: { slot: number; x: number; y: number }[]): PlayTeam {
  const spirit = 0.95 + (0.1 * Math.max(0, Math.min(100, sheet.chemistry))) / 100;
  return {
    name: sheet.name,
    slots: [...slots].sort((a, b) => a.slot - b.slot).slice(0, 11).map(({ x, y }) => ({ x, y })),
    cards: sheet.starters.map(({ slotPosition, player: p }) => {
      const overall = effectiveRating({ slotPosition, cardPosition: p.position, overall: p.overall });
      const as = (rating: number) => Math.round((rating * overall * spirit) / p.overall);
      return {
        name: p.name, overall: as(p.overall), pace: as(p.pace), shooting: as(p.shooting), passing: as(p.passing),
        dribbling: as(p.dribbling), defending: as(p.defending), physicality: as(p.physicality),
      };
    }),
  };
}
