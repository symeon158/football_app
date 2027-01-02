"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getFriendlyOpponent } from "@/lib/data/friendly";
import { getLeagueRules } from "@/lib/data/leagues";
import { getLiveInvitation } from "@/lib/data/live";
import { timeIsUp } from "@/lib/data/play-time";
import { getGround } from "@/lib/data/stadium";
import { getFormations, getSquadCards, getSquads } from "@/lib/data/team";
import { randomSeed } from "@/lib/engine/rng";
import { buildTeamSheet } from "@/lib/engine/team-sheet";
import { toUserMessage } from "@/lib/errors";
import { withRules } from "@/lib/game/league";
import { levelForXp } from "@/lib/game/progression";
import { fingerprint } from "@/lib/live/lockstep";
import { FORMATS } from "@/lib/match3d/pitch";
import { Tape } from "@/lib/play/controls";
import { playTeam } from "@/lib/play/from-sheet";
import { isFixture, longest, mirrored, PLAY_VERSION, replay, reportOf, resultPayload, secondsOf, type Fixture } from "@/lib/play/record";
import { smaller } from "@/lib/play/small";
import { LENGTHS } from "@/lib/play/team";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getUserId } from "@/lib/supabase/server";
import { leagueRulesSchema } from "@/lib/validation/league";

export type LiveResult = { ok: boolean; message?: string };

const SIGNED_OUT: LiveResult = { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };

const openSchema = z.union([
  z.object({ minutes: z.number().refine((m) => (LENGTHS as readonly number[]).includes(m)), format: z.enum(FORMATS), friend: z.uuid().optional() }),
  z.object({ league: z.uuid(), invited: z.uuid() }),
]);

/** Invites to a live match: whoever gets the link, one friend, or one member of a league by the league's rules. */
export async function openLive(input: z.input<typeof openSchema>): Promise<LiveResult> {
  const parsed = openSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Choose a length and try again." };
  const userId = await getUserId();
  if (!userId) return SIGNED_OUT;
  // Better to hear it now than when the friend is already waiting.
  const [enough, squads, formations, cards] = await Promise.all([timeIsUp(userId), getSquads(userId), getFormations(), getSquadCards(userId)]);
  if (enough) return { ok: false, message: enough };
  const squad = squads.find((s) => s.isActive) ?? squads[0];
  const built = squad && buildTeamSheet(squad, formations[squad.formation] ?? [], cards, squad.tactic);
  if (!built?.ok) return { ok: false, message: "Fill all 11 starting places of your team first." };

  const { data: id, error } = await (await createClient()).rpc("open_live_room", "league" in parsed.data
    ? { p_league: parsed.data.league, p_invited: parsed.data.invited }
    : { p_minutes: parsed.data.minutes, p_format: parsed.data.format, p_invited: parsed.data.friend });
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
  const [enough, squads, formations, cards] = await Promise.all([timeIsUp(userId), getSquads(userId), getFormations(), getSquadCards(userId)]);
  if (enough) return { ok: false, message: enough };
  const squad = squads.find((s) => s.isActive) ?? squads[0];
  const mine = squad && buildTeamSheet(squad, formations[squad.formation] ?? [], cards, squad.tactic);
  if (!mine?.ok) return { ok: false, message: "Fill all 11 starting places of your team first." };
  const theirs = host?.squad && buildTeamSheet(host.squad, formations[host.squad.formation] ?? [], host.cards, host.squad.tactic);
  if (!theirs?.ok) return { ok: false, message: toUserMessage({ message: "OPPONENT_NOT_READY" }) };
  const ground = await getGround(host!.userId);

  // They play at the host's ground. (No home bonus: between two people it should be fair.)
  const free: Fixture = {
    play: 1, two: true, seed: randomSeed(), level: "normal", minutes: invitation.minutes, ground,
    home: playTeam(theirs.sheet, formations[theirs.sheet.formation] ?? []), away: playTeam(mine.sheet, formations[mine.sheet.formation] ?? []),
  };
  let fixture = smaller(free, invitation.format);
  if (invitation.leagueId) {
    const rules = leagueRulesSchema.safeParse((await getLeagueRules(invitation.leagueId))?.rules);
    if (!rules.success) return { ok: false, message: toUserMessage({ message: "LEAGUE_NOT_FOUND" }) };
    fixture = withRules(free, rules.data);
  }
  const about = {
    home: { teamId: host!.squad!.id, tactic: theirs.sheet.tactic, formation: theirs.sheet.formation, overall: theirs.overall, chemistry: theirs.chemistry },
    away: { teamId: squad.id, tactic: mine.sheet.tactic, formation: mine.sheet.formation, overall: mine.overall, chemistry: mine.chemistry },
  };
  const { error } = await createAdminClient().rpc("join_live_room", { p_user_id: userId, p_room: id.data, p_fixture: fixture, p_version: PLAY_VERSION, p_about: about });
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

export type Kickoff = { ok: true; match: string; seed: number } | { ok: false; message: string };

/** Both are ready: the server gives the match its dice, so that nobody can choose them. Only the host asks. */
export async function startLive(roomId: string): Promise<Kickoff> {
  const id = z.uuid().safeParse(roomId), userId = await getUserId();
  if (!id.success || !userId) return { ok: false, message: SIGNED_OUT.message! };
  const seed = randomSeed(), admin = createAdminClient();
  const { data: room } = await admin.from("live_rooms").select("guest_id").eq("id", id.data).eq("host_id", userId).maybeSingle();
  const enough = await timeIsUp(userId, room?.guest_id ? [room.guest_id] : []);
  if (enough) return { ok: false, message: enough };
  const { data, error } = await admin.rpc("start_live_match", { p_user_id: userId, p_room: id.data, p_seed: seed, p_version: PLAY_VERSION });
  return error ? { ok: false, message: toUserMessage(error) } : { ok: true, match: data, seed };
}

export type Outcome =
  /** The other player's device has not reported yet. */
  | { state: "waiting" }
  /** `league`: whether it counts for the table, when it was played in a league. */
  | { state: "settled"; id: string; coins: number; xp: number; rewarded: boolean; level: number | null; league: { name: string; counts: boolean } | null }
  | { state: "void"; message: string }
  /** Something went wrong; `retry`: asking again may help. */
  | { state: "error"; message: string; retry: boolean };

const reportSchema = z.object({
  match: z.uuid(),
  version: z.string().max(20),
  tape: z.string().max(900_000),
  print: z.number().int().nonnegative(),
  score: z.object({ home: z.number().int(), away: z.number().int() }),
});
export type LiveReport = z.infer<typeof reportSchema>;
const sawSchema = reportSchema.pick({ version: true, print: true, score: true });

const UNCONFIRMED: Outcome = { state: "void", message: "The result couldn't be confirmed, so this match doesn't count. You can play it again." };
const NO_MATCH: Outcome = { state: "error", message: "This match could not be found.", retry: false };

/**
 * Full time on one of the two devices. Each player hands in only what THEY pressed, and what their
 * device saw at the end. When both have, the server plays the match again from both tapes. It
 * counts only if that ends, down to the last bit, as both saw it. So nobody can hand in a score,
 * nobody can press for the other, and a tape that was improved afterwards ends in another match.
 */
export async function reportLive(report: LiveReport): Promise<Outcome> {
  const parsed = reportSchema.safeParse(report);
  if (!parsed.success) return { state: "error", message: "This result can't be read.", retry: false };
  const { match, tape, ...saw } = parsed.data, userId = await getUserId();
  if (!userId) return { state: "error", message: SIGNED_OUT.message!, retry: true };
  const own = Tape.from(tape);
  if (!own) return { state: "error", message: "This result can't be read.", retry: false };
  const admin = createAdminClient();
  const { data: both, error } = await admin.rpc("report_live_match", { p_user_id: userId, p_match: match, p_tape: tape, p_saw: saw });
  if (error) return later("report_live_match", match, error);
  if (both) {
    const problem = await settle(match);
    if (problem) return problem;
  }
  return outcome(match, userId);
}

/** Has the other one reported by now, and what came of it? */
export async function liveOutcome(matchId: string): Promise<Outcome> {
  const id = z.uuid().safeParse(matchId), userId = await getUserId();
  if (!id.success || !userId) return NO_MATCH;
  return outcome(id.data, userId);
}

function later(what: string, match: string, error: { message: string }): Outcome {
  console.error(`${what} refused`, { match, code: error.message });
  return { state: "error", message: toUserMessage(error), retry: true };
}

/** Both reports are in. */
async function settle(id: string): Promise<Outcome | null> {
  const admin = createAdminClient();
  const { data: m, error } = await admin.from("live_matches").select("fixture, about, version, started_at, host_tape, guest_tape, host_saw, guest_saw, outcome").eq("id", id).maybeSingle();
  if (error) return later("live match", id, error);
  if (!m || m.outcome) return null; // (the other one's report was settled at the same moment)
  const fixture = m.fixture, host = Tape.from(m.host_tape ?? ""), guest = Tape.from(m.guest_tape ?? "");
  const saw = z.tuple([sawSchema, sawSchema]).safeParse([m.host_saw, m.guest_saw]);
  const readable = isFixture(fixture) && host && guest && saw.success && host.ticks === guest.ticks && host.ticks <= longest(fixture)
    && m.version === PLAY_VERSION && saw.data.every((s) => s.version === PLAY_VERSION)
    // Nobody plays faster than the clock on the wall (with some allowance for clocks that differ).
    && (Date.now() - Date.parse(m.started_at)) / 1000 + 5 >= secondsOf(host) * 0.95;
  const game = readable ? replay(fixture, host, true, guest) : null, print = game && fingerprint(game);
  if (!readable || game?.state !== "over" || !saw.data.every((s) => s.print === print && s.score.home === game.score.home && s.score.away === game.score.away)) {
    console.error("live match could not be confirmed", { id, version: m.version, readable: Boolean(readable), ticks: [host?.ticks, guest?.ticks], server: game && { ...game.score, print, state: game.state }, saw: saw.data });
    const { error: refused } = await admin.rpc("void_live_match", { p_match: id });
    return refused ? later("void_live_match", id, refused) : UNCONFIRMED;
  }
  const report = reportOf(game, fixture), about = m.about as Record<"home" | "away", { formation: string; overall: number; chemistry: number }>;
  const stats = (me: "home" | "away", foe: "home" | "away") => ({
    homeOverall: about[me].overall, homeChemistry: about[me].chemistry, homeBonusPct: 0, homeFormation: about[me].formation, awayFormation: about[foe].formation, awayChemistry: about[foe].chemistry,
  });
  const { error: refused } = await admin.rpc("finish_live_match", {
    p_match: id, p_host: resultPayload(report, stats("home", "away")), p_guest: resultPayload(mirrored(report, fixture), stats("away", "home")),
  });
  return refused ? later("finish_live_match", id, refused) : null;
}

/** How the match stands for one of its two players. */
async function outcome(id: string, userId: string): Promise<Outcome> {
  const supabase = await createClient();
  const [live, mine, profile] = await Promise.all([
    createAdminClient().from("live_matches").select("host_id, guest_id, league_id, outcome, league:leagues(name)").eq("id", id).maybeSingle(),
    supabase.from("matches").select("id, reward_coins, xp_gained, rewarded").eq("live_id", id).eq("user_id", userId).maybeSingle(),
    supabase.from("profiles").select("xp, level").eq("id", userId).single(),
  ]);
  const failed = live.error ?? mine.error ?? profile.error;
  if (failed) return later("live outcome", id, failed);
  if (!live.data || (live.data.host_id !== userId && live.data.guest_id !== userId)) return NO_MATCH;
  if (live.data.outcome === "void") return UNCONFIRMED;
  if (!mine.data) return { state: "waiting" };
  let league = null;
  if (live.data.league_id && live.data.league) {
    // The host's home match, if it is the first of them.
    const [{ data: row }, { data: results }] = await Promise.all([
      supabase.from("matches").select("id").eq("live_id", id).eq("user_id", live.data.host_id).maybeSingle(),
      supabase.rpc("league_results", { p_league: live.data.league_id }),
    ]);
    league = { name: live.data.league.name, counts: Boolean(row && results?.some((r) => r.match_id === row.id)) };
  }
  const { reward_coins: coins, xp_gained: xp, rewarded } = mine.data, { xp: all, level } = profile.data!;
  return { state: "settled", id: mine.data.id, coins, xp, rewarded, level: xp > 0 && level > levelForXp(all - xp) ? level : null, league };
}
