"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { toUserMessage } from "@/lib/errors";
import { createClient, getUserId } from "@/lib/supabase/server";
import { changeRulesSchema, createLeagueSchema } from "@/lib/validation/league";

export type LeagueResult = { ok: boolean; message?: string };

const SIGNED_OUT: LeagueResult = { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };
const firstIssue = (error: z.ZodError): LeagueResult => ({ ok: false, message: error.issues[0]?.message ?? "Check the rules and try again." });

/** All three go through the user's own client: the database functions decide who may do what. */
export async function createLeague(input: z.input<typeof createLeagueSchema>): Promise<LeagueResult> {
  const parsed = createLeagueSchema.safeParse(input);
  if (!parsed.success) return firstIssue(parsed.error);
  if (!(await getUserId())) return SIGNED_OUT;
  const { data: id, error } = await (await createClient()).rpc("create_league", { p_name: parsed.data.name, p_rules: parsed.data.rules });
  if (error) return { ok: false, message: toUserMessage(error) };
  redirect(`/leagues/${id}`);
}

/** The owner only, and only before the league's first match. */
export async function changeRules(input: z.input<typeof changeRulesSchema>): Promise<LeagueResult> {
  const parsed = changeRulesSchema.safeParse(input);
  if (!parsed.success) return firstIssue(parsed.error);
  if (!(await getUserId())) return SIGNED_OUT;
  const { error } = await (await createClient()).rpc("set_league_rules", { p_league: parsed.data.leagueId, p_rules: parsed.data.rules });
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true, message: "Rules saved." };
}

export async function joinLeague(code: string): Promise<LeagueResult> {
  const parsed = z.uuid().safeParse(typeof code === "string" ? code.trim() : code);
  if (!parsed.success) return { ok: false, message: "That isn't an invitation code. Ask the league's members for it." };
  if (!(await getUserId())) return SIGNED_OUT;
  const { data: id, error } = await (await createClient()).rpc("join_league", { p_league: parsed.data });
  if (error) return { ok: false, message: toUserMessage(error) };
  redirect(`/leagues/${id}`);
}
