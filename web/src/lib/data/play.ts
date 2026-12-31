import "server-only";

import { getOwnSide } from "@/lib/data/side";
import { DIFFICULTY_OFFSET, generateOpponent } from "@/lib/engine/opponent";
import { randomSeed } from "@/lib/engine/rng";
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
  let side = await getOwnSide(userId, teamId);
  if (!side.ok && side.missing === null) side = await getOwnSide(userId);
  if (!side.ok) return { ok: false, missing: side.missing ?? 11 };
  const { built, formations, ground } = side;

  const seed = randomSeed();
  const opponent = (level: Level) => {
    const sheet = generateOpponent(seed, built.overall + DIFFICULTY_OFFSET[level]);
    return playTeam(sheet, formations[sheet.formation] ?? []);
  };
  return {
    ok: true, seed, ground, home: playTeam(built.sheet, side.slots),
    away: { easy: opponent("easy"), normal: opponent("normal"), hard: opponent("hard") },
  };
}
