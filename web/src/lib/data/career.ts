import "server-only";

import type { Abilities, Style } from "@/lib/game/career";
import type { Star } from "@/lib/play/career";
import { createClient } from "@/lib/supabase/server";

/** A manager's own player as everybody may see him, and what he has done so far. `points`: skill points that are left, only for his owner. */
export type Career = Star & {
  style: Style;
  since: string;
  xp: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goals: number;
  assists: number;
  motm: number;
  average: number | null;
  best: number | null;
  points?: number;
};

export async function getCareer(username: string): Promise<Career | null> {
  const { data, error } = await (await createClient()).rpc("get_career", { p_username: username });
  if (error) throw new Error(`Failed to load the career: ${error.message}`);
  return (data as Career | null) ?? null;
}

/** What each style starts with (decided by the database). */
export async function getStyles(): Promise<Record<Style, Abilities>> {
  const { data, error } = await (await createClient()).rpc("career_styles");
  if (error) throw new Error(`Failed to load the styles: ${error.message}`);
  return Object.fromEntries((data ?? []).map(({ style, ...a }) => [style, a])) as Record<Style, Abilities>;
}

export type CareerMatch = { id: string; opponent: string; goalsFor: number; goalsAgainst: number; rating: number; goals: number; assists: number; motm: boolean; xp: number };

/** The user's last career matches (newest first), one that is still waiting on the pitch, and how many of today's paid matches are left. */
export async function getCareerMatches(userId: string, now: Date) {
  const supabase = await createClient(), today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const [played, open, paid, limits] = await Promise.all([
    supabase.from("career_matches").select("rating, goals, assists, motm, xp, matches!inner(id, opponent_name, home_score, away_score, completed_at)")
      .eq("user_id", userId).not("rating", "is", null).order("matches(completed_at)", { ascending: false }).limit(8),
    supabase.from("career_matches").select("matches!inner(id, opponent_name, status, created_at)").eq("user_id", userId).is("rating", null).eq("matches.status", "in_progress").order("matches(created_at)", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("matches").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("rewarded", true).gte("created_at", today),
    supabase.rpc("match_limits").single(),
  ]);
  const failed = [played, open, paid, limits].find((r) => r.error);
  if (failed?.error) throw new Error(`Failed to load the career matches: ${failed.error.message}`);
  const waiting = open.data?.matches;
  return {
    last: (played.data ?? []).map(({ matches: m, rating, ...r }): CareerMatch => ({ id: m.id, opponent: m.opponent_name, goalsFor: m.home_score, goalsAgainst: m.away_score, rating: rating!, ...r })),
    waiting: waiting ? { id: waiting.id, opponent: waiting.opponent_name } : null,
    paidLeft: Math.max(0, limits.data!.rewarded_per_day - (paid.count ?? 0)),
  };
}

/** What a finished match brought him: null when it was no career match (or he has retired since). */
export async function getCareerGain(matchId: string, username: string) {
  const supabase = await createClient();
  const [match, career] = await Promise.all([
    supabase.from("career_matches").select("rating, goals, assists, motm, xp").eq("match_id", matchId).not("rating", "is", null).maybeSingle(),
    getCareer(username),
  ]);
  if (match.error) throw new Error(match.error.message);
  return match.data && career ? { ...match.data, rating: match.data.rating!, name: career.name, total: career.xp, points: career.points ?? 0 } : null;
}

