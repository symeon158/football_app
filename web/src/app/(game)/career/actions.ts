"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCareer } from "@/lib/data/career";
import { timeIsUp } from "@/lib/data/play-time";
import { getOwnSide } from "@/lib/data/side";
import { DIFFICULTY_OFFSET, generateOpponent } from "@/lib/engine/opponent";
import { randomSeed } from "@/lib/engine/rng";
import { toUserMessage } from "@/lib/errors";
import { FORMATS } from "@/lib/match3d/pitch";
import { withStar } from "@/lib/play/career";
import { playTeam } from "@/lib/play/from-sheet";
import { PLAY_VERSION } from "@/lib/play/record";
import { LENGTHS } from "@/lib/play/team";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getUserId } from "@/lib/supabase/server";
import { abilitiesSchema, newPlayerSchema, playerSchema, type NewPlayerInput, type PlayerInput } from "@/lib/validation/career";
import { idempotencyKeySchema } from "@/lib/validation/market";

export type CareerResult = { ok: boolean; message?: string };

const SIGNED_OUT: CareerResult = { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };
const firstIssue = (error: z.ZodError): CareerResult => ({ ok: false, message: error.issues[0]?.message ?? "Please check your player and try again." });

/** These four go through the user's own client: the database functions only ever touch the caller's player, and know what he may cost. */
export async function createPlayer(input: NewPlayerInput): Promise<CareerResult> {
  const parsed = newPlayerSchema.safeParse(input);
  if (!parsed.success) return firstIssue(parsed.error);
  if (!(await getUserId())) return SIGNED_OUT;
  const { name, number, position, foot, style, look } = parsed.data;
  const { error } = await (await createClient()).rpc("create_career_player", { p_name: name, p_number: number, p_position: position, p_foot: foot, p_style: style, p_look: look });
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true };
}

export async function changePlayer(input: PlayerInput): Promise<CareerResult> {
  const parsed = playerSchema.safeParse(input);
  if (!parsed.success) return firstIssue(parsed.error);
  if (!(await getUserId())) return SIGNED_OUT;
  const { name, number, position, foot, look } = parsed.data;
  const { error } = await (await createClient()).rpc("update_career_player", { p_name: name, p_number: number, p_position: position, p_foot: foot, p_look: look });
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Saved." };
}

/** `to`: all six abilities as they shall be. */
export async function trainPlayer(to: z.input<typeof abilitiesSchema>): Promise<CareerResult> {
  const parsed = abilitiesSchema.safeParse(to);
  if (!parsed.success) return { ok: false, message: toUserMessage({ message: "INVALID_TRAINING" }) };
  if (!(await getUserId())) return SIGNED_OUT;
  const { error } = await (await createClient()).rpc("train_career_player", { p_to: parsed.data });
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Training done!" };
}

export async function retirePlayer(): Promise<CareerResult> {
  if (!(await getUserId())) return SIGNED_OUT;
  const { error } = await (await createClient()).rpc("retire_career_player");
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true };
}

const kickoffSchema = z.object({
  difficulty: z.enum(["easy", "normal", "hard"]),
  format: z.enum(FORMATS),
  minutes: z.coerce.number().refine((m) => (LENGTHS as readonly number[]).includes(m)),
  key: idempotencyKeySchema,
});

/**
 * Kicks off a career match: the user's active squad with their own player in it, against a club of
 * the computer. As in `kickOff` (matches/actions.ts) everything is read and stored here, and the
 * result comes from the buttons that were pressed (`settlePlayed`).
 */
export async function kickOffCareer(_prev: CareerResult, form: FormData): Promise<CareerResult> {
  const parsed = kickoffSchema.safeParse(Object.fromEntries(["difficulty", "format", "minutes", "key"].map((k) => [k, form.get(k)])));
  if (!parsed.success) return { ok: false, message: "Choose a match, then try again." };
  const userId = await getUserId();
  if (!userId) return SIGNED_OUT;
  const { difficulty, format, minutes, key } = parsed.data;

  const { data: me } = await (await createClient()).from("profiles").select("username").eq("id", userId).single();
  const [enough, star, side] = await Promise.all([timeIsUp(userId), me ? getCareer(me.username) : null, getOwnSide(userId)]);
  if (enough) return { ok: false, message: enough };
  if (!star) return { ok: false, message: toUserMessage({ message: "CAREER_NOT_FOUND" }) };
  if (!side.ok) return { ok: false, message: side.missing === null ? toUserMessage({ message: "TEAM_NOT_FOUND" }) : `Fill all 11 starting places of your team first (${side.missing} empty).` };
  const { squad, built, formations, slots, homeBonusPct, ground } = side;

  const seed = randomSeed(), rating = built.overall + DIFFICULTY_OFFSET[difficulty], away = generateOpponent(seed, rating);
  const fixture = withStar(
    { play: 1, seed, level: difficulty, minutes, ground, home: playTeam(built.sheet, slots, homeBonusPct), away: playTeam(away, formations[away.formation] ?? []) },
    format, star,
  );
  const { data: matchId, error } = await createAdminClient().rpc("start_career_match", {
    p_user_id: userId,
    p_team_id: squad.id,
    p_idempotency_key: key,
    p_payload: {
      seed, engine_version: PLAY_VERSION, tactic: squad.tactic, difficulty, opponent_name: away.name, opponent_rating: Math.round(rating), team_snapshot: fixture,
      stats: { homeOverall: built.overall, homeChemistry: built.chemistry, homeBonusPct, homeFormation: squad.formation, awayFormation: away.formation, awayChemistry: null },
    },
  });
  if (error) return { ok: false, message: toUserMessage(error) };
  redirect(`/matches/${matchId}`);
}
