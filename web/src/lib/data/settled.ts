import "server-only";

import { getCareerGain } from "@/lib/data/career";
import { toUserMessage } from "@/lib/errors";
import { XP_PER_POINT } from "@/lib/game/career";
import { levelForXp } from "@/lib/game/progression";
import { createClient } from "@/lib/supabase/server";

/** `retry`: refused only for now (a busy database); asking the same again may work. */
export type Refusal = { ok: false; message: string; retry?: boolean };

/** What a career match has brought the user's own player: `points` new skill points, `left` to spend in all. */
export type CareerGain = { name: string; rating: number; goals: number; assists: number; motm: boolean; xp: number; points: number; left: number };

/** `again`: the match can't be checked, so it does not count; it can be played once more. */
export type Settled = { ok: true; coins: number; xp: number; rewarded: boolean; level: number | null; career?: CareerGain } | (Refusal & { again?: boolean });

/** What a finished match has brought the user: decided by the database, only read here. */
export async function broughtBy(matchId: string, userId: string): Promise<Settled> {
  const supabase = await createClient();
  const [paid, profile] = await Promise.all([
    supabase.from("matches").select("reward_coins, xp_gained, rewarded").eq("id", matchId).eq("user_id", userId).single(),
    supabase.from("profiles").select("username, xp, level").eq("id", userId).single(),
  ]);
  if (paid.error || profile.error) return { ok: false, message: toUserMessage(paid.error ?? profile.error), retry: true };
  const { reward_coins: coins, xp_gained: xp, rewarded } = paid.data;
  const settled: Settled = { ok: true, coins, xp, rewarded, level: xp > 0 && profile.data.level > levelForXp(profile.data.xp - xp) ? profile.data.level : null };
  // (The result stands, with or without these numbers, but a busy database gets a second chance. Null when it was no career match.)
  const read = () => getCareerGain(matchId, profile.data.username), gain = await read().catch(read).catch(() => null);
  if (!gain) return settled;
  const { total, points: left, ...did } = gain;
  return { ...settled, career: { ...did, left, points: Math.floor(total / XP_PER_POINT) - Math.floor((total - did.xp) / XP_PER_POINT) } };
}
