import "server-only";

import { getStadium } from "@/lib/data/stadium";
import { getFormations, getSquadCards, getSquads } from "@/lib/data/team";
import { buildTeamSheet } from "@/lib/engine/team-sheet";
import type { Tactic } from "@/lib/engine/types";
import { homeBonus } from "@/lib/game/stadium";
import { groundOf } from "@/lib/match3d/ground";

/**
 * One of the user's squads (left out: the active one) as it would take the pitch now, with the
 * ground it plays on. Read through RLS: always the user's own. `missing`: empty starting places,
 * or null when there is no such squad.
 */
export async function getOwnSide(userId: string, teamId?: string, tactic?: Tactic) {
  const [squads, formations, cards, stadium] = await Promise.all([getSquads(userId), getFormations(), getSquadCards(userId), getStadium(userId)]);
  const squad = teamId ? squads.find((s) => s.id === teamId) : (squads.find((s) => s.isActive) ?? squads[0]);
  if (!squad) return { ok: false, missing: null } as const;
  const built = buildTeamSheet(squad, formations[squad.formation] ?? [], cards, tactic ?? squad.tactic);
  if (!built.ok) return { ok: false, missing: built.missing } as const;
  return { ok: true, squad, built, formations, slots: formations[squad.formation] ?? [], homeBonusPct: homeBonus(stadium.levels, stadium.costs), ground: groundOf(stadium) } as const;
}
