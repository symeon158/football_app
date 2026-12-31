import "server-only";

import { getGround } from "@/lib/data/stadium";
import { getFormations, getSquadCards, getSquads } from "@/lib/data/team";
import { DIFFICULTY_OFFSET, generateOpponent } from "@/lib/engine/opponent";
import { randomSeed } from "@/lib/engine/rng";
import { buildTeamSheet } from "@/lib/engine/team-sheet";
import type { Ground } from "@/lib/match3d/ground";
import { playTeam } from "@/lib/play/from-sheet";
import type { Level, PlayTeam } from "@/lib/play/team";

export type PlaySetup =
  | { ok: true; seed: number; home: PlayTeam; away: Record<Level, PlayTeam>; ground: Ground }
  | { ok: false; missing: number };

/**
 * Both teams of a friendly the user plays with his own hands: one of his saved squads (the active
 * one, unless he picked another) and an opponent, the same club at each level. Only reads: nothing
 * is stored and nothing is paid, so the score that is played in the browser needs no checking.
 */
export async function getPlaySetup(userId: string, teamId?: string): Promise<PlaySetup> {
  const [squads, formations, cards, ground] = await Promise.all([getSquads(userId), getFormations(), getSquadCards(userId), getGround(userId)]);
  const squad = squads.find((s) => s.id === teamId) ?? squads.find((s) => s.isActive) ?? squads[0];
  if (!squad) return { ok: false, missing: 11 };
  const built = buildTeamSheet(squad, formations[squad.formation] ?? [], cards, squad.tactic);
  if (!built.ok) return { ok: false, missing: built.missing };

  const seed = randomSeed();
  const opponent = (level: Level) => {
    const sheet = generateOpponent(seed, built.overall + DIFFICULTY_OFFSET[level]);
    return playTeam(sheet, formations[sheet.formation] ?? []);
  };
  return {
    ok: true, seed, ground, home: playTeam(built.sheet, formations[squad.formation] ?? []),
    away: { easy: opponent("easy"), normal: opponent("normal"), hard: opponent("hard") },
  };
}
