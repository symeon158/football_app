"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getFriendlyOpponent } from "@/lib/data/friendly";
import { getLiveInvitation } from "@/lib/data/live";
import { getFormations, getSquadCards, getSquads } from "@/lib/data/team";
import { randomSeed } from "@/lib/engine/rng";
import { buildTeamSheet } from "@/lib/engine/team-sheet";
import { toUserMessage } from "@/lib/errors";
import { playTeam } from "@/lib/play/from-sheet";
import { PLAY_VERSION, type Fixture } from "@/lib/play/record";
import { LENGTHS } from "@/lib/play/team";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getUserId } from "@/lib/supabase/server";

export type LiveResult = { ok: boolean; message?: string };

const SIGNED_OUT: LiveResult = { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };

const openSchema = z.union([
  z.object({ minutes: z.number().refine((m) => (LENGTHS as readonly number[]).includes(m)) }),
  z.object({ league: z.uuid(), invited: z.uuid() }),
]);

/** Invites to a live match: whoever gets the link, or one member of a league by the league's rules. */
export async function openLive(input: z.input<typeof openSchema>): Promise<LiveResult> {
  const parsed = openSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Choose a length and try again." };
  const userId = await getUserId();
  if (!userId) return SIGNED_OUT;
  // Better to hear it now than when the friend is already waiting.
  const [squads, formations, cards] = await Promise.all([getSquads(userId), getFormations(), getSquadCards(userId)]);
  const squad = squads.find((s) => s.isActive) ?? squads[0];
  const built = squad && buildTeamSheet(squad, formations[squad.formation] ?? [], cards, squad.tactic);
  if (!built?.ok) return { ok: false, message: "Fill all 11 starting places of your team first." };

  const { data: id, error } = await (await createClient()).rpc("open_live_room", "league" in parsed.data
    ? { p_league: parsed.data.league, p_invited: parsed.data.invited }
    : { p_minutes: parsed.data.minutes });
  if (error) return { ok: false, message: toUserMessage(error) };
  redirect(`/matches/live/${id}`);
}

/**
 * The guest comes in. Both teams are built HERE from the saved squads and stored with the room by
 * the server: neither device ever says who plays for it, or with which numbers.
 */
export async function joinLive(roomId: string): Promise<LiveResult> {
  const id = z.uuid().safeParse(roomId);
  if (!id.success) return { ok: false, message: toUserMessage({ message: "LIVE_ROOM_NOT_FOUND" }) };
  const userId = await getUserId();
  if (!userId) return SIGNED_OUT;
  let host;
  const invitation = await getLiveInvitation(id.data);
  if (!invitation) return { ok: false, message: toUserMessage({ message: "LIVE_ROOM_NOT_FOUND" }) };
  try {
    host = await getFriendlyOpponent(invitation.host);
  } catch (e) {
    return { ok: false, message: toUserMessage(e as Error) };
  }
  const [squads, formations, cards] = await Promise.all([getSquads(userId), getFormations(), getSquadCards(userId)]);
  const squad = squads.find((s) => s.isActive) ?? squads[0];
  const mine = squad && buildTeamSheet(squad, formations[squad.formation] ?? [], cards, squad.tactic);
  if (!mine?.ok) return { ok: false, message: "Fill all 11 starting places of your team first." };
  const theirs = host?.squad && buildTeamSheet(host.squad, formations[host.squad.formation] ?? [], host.cards, host.squad.tactic);
  if (!theirs?.ok) return { ok: false, message: toUserMessage({ message: "OPPONENT_NOT_READY" }) };

  // (No home bonus: between two people it should be fair.)
  const fixture: Fixture = {
    play: 1, two: true, seed: randomSeed(), level: "normal", minutes: invitation.minutes,
    home: playTeam(theirs.sheet, formations[theirs.sheet.formation] ?? []), away: playTeam(mine.sheet, formations[mine.sheet.formation] ?? []),
  };
  const { error } = await createAdminClient().rpc("join_live_room", { p_user_id: userId, p_room: id.data, p_fixture: fixture, p_version: PLAY_VERSION });
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true };
}

/** Takes the invitation back, or shuts the room behind both. */
export async function closeLive(roomId: string): Promise<LiveResult> {
  const id = z.uuid().safeParse(roomId);
  if (!id.success || !(await getUserId())) return SIGNED_OUT;
  const { error } = await (await createClient()).rpc("close_live_room", { p_room: id.data });
  if (error) return { ok: false, message: toUserMessage(error) };
  redirect("/matches/live");
}
