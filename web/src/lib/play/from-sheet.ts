import type { TeamSheet } from "@/lib/engine/types";
import { effectiveRating } from "@/lib/game/team-rating";

import type { PlayTeam } from "./team";

/**
 * A team sheet as eleven players for the pitch. The squad counts as it does in the matches the
 * server plays: somebody out of his position is worse at everything, and a team that fits together
 * is a little better. So is one that plays in its own stadium (`homeBonusPct`, 0–15).
 */
export function playTeam(sheet: TeamSheet, slots: { slot: number; x: number; y: number }[], homeBonusPct = 0): PlayTeam {
  const spirit = (0.95 + (0.1 * Math.max(0, Math.min(100, sheet.chemistry))) / 100) * (1 + (0.3 * homeBonusPct) / 100);
  return {
    name: sheet.name,
    tactic: sheet.tactic,
    slots: [...slots].sort((a, b) => a.slot - b.slot).slice(0, 11).map(({ x, y }) => ({ x, y })),
    cards: sheet.starters.map(({ slotPosition, player: p }) => {
      const overall = effectiveRating({ slotPosition, cardPosition: p.position, overall: p.overall });
      const as = (rating: number) => Math.round((rating * overall * spirit) / p.overall);
      return {
        id: p.id, position: slotPosition, name: p.name, overall: as(p.overall), pace: as(p.pace), shooting: as(p.shooting), passing: as(p.passing),
        dribbling: as(p.dribbling), defending: as(p.defending), physicality: as(p.physicality),
      };
    }),
  };
}
