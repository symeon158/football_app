"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCareer } from "@/lib/data/career";
import { getCrew, getCrewMatch } from "@/lib/data/crew";
import { timeIsUp } from "@/lib/data/play-time";
import { broughtBy, type Settled } from "@/lib/data/settled";
import { getOwnSide } from "@/lib/data/side";
import { DIFFICULTY_OFFSET, generateOpponent } from "@/lib/engine/opponent";
import { randomSeed } from "@/lib/engine/rng";
import { toUserMessage } from "@/lib/errors";
import type { CrewMatch } from "@/lib/live/crew";
import { fingerprint } from "@/lib/live/lockstep";
import { FORMATS } from "@/lib/match3d/pitch";
import { withFriends } from "@/lib/play/career";
import { GONE, Tape } from "@/lib/play/controls";
import { playTeam } from "@/lib/play/from-sheet";
import { deedsOf, isFixture, longest, PLAY_VERSION, replayCrew, reportOf, resultPayload, secondsOf } from "@/lib/play/record";
import { LENGTHS } from "@/lib/play/team";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getUserId } from "@/lib/supabase/server";

export type CrewResult = { ok: boolean; message?: string };

const refused = (code: string): { ok: false; message: string } => ({ ok: false, message: toUserMessage({ message: code }) });
const NO_ROOM = "There is no open room with this code. Check the letters, or ask your friend for a new one.";
const TEAM = "Fill all 11 starting places of your team first.";

const openSchema = z.object({
  minutes: z.number().refine((m) => (LENGTHS as readonly number[]).includes(m)),
  format: z.enum(FORMATS),
  difficulty: z.enum(["easy", "normal", "hard"]),
});

/** Opens a room for a match with friends in the user's own team. */
export async function openCrew(input: z.input<typeof openSchema>): Promise<CrewResult> {
  const parsed = openSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Choose a match, then try again." };
  const userId = await getUserId();
  if (!userId) return refused("NOT_AUTHENTICATED");
  // Better to hear it now than when the friends are already waiting.
  const [enough, side] = await Promise.all([timeIsUp(userId), getOwnSide(userId)]);
  if (enough) return { ok: false, message: enough };
  if (!side.ok) return { ok: false, message: TEAM };
  const { minutes, format, difficulty } = parsed.data;
  const { data: id, error } = await (await createClient()).rpc("open_crew", { p_minutes: minutes, p_format: format, p_difficulty: difficulty });
  if (error) return { ok: false, message: toUserMessage(error) };
  redirect(`/career/friends/${id}`);
}

/** Leads to the room with this code. (Somebody may also paste the whole link.) */
export async function findCrew(text: string): Promise<CrewResult> {
  const typed = z.string().max(300).safeParse(text);
  if (!typed.success) return { ok: false, message: NO_ROOM };
  if (!(await getUserId())) return refused("NOT_AUTHENTICATED");
  let id: string | null = typed.data.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i)?.[0] ?? null;
  if (!id) {
    const { data, error } = await (await createClient()).rpc("find_crew", { p_code: typed.data });
    if (error) return { ok: false, message: toUserMessage(error) };
    id = data;
  }
  if (!id) return { ok: false, message: NO_ROOM };
  redirect(`/career/friends/${id}`);
}

export async function joinCrew(crew: string): Promise<CrewResult> {
  const id = z.uuid().safeParse(crew);
  if (!id.success) return refused("CREW_NOT_FOUND");
  const userId = await getUserId();
  if (!userId) return refused("NOT_AUTHENTICATED");
  const enough = await timeIsUp(userId);
  if (enough) return { ok: false, message: enough };
  const { error } = await (await createClient()).rpc("join_crew", { p_crew: id.data });
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true };
}

const usernameSchema = z.string().min(1).max(40);

/** Leaves the room; the host closes it for everybody, or sends one of them away (`username`). */
export async function leaveCrew(crew: string, username?: string): Promise<CrewResult> {
  const id = z.uuid().safeParse(crew), who = usernameSchema.optional().safeParse(username);
  if (!id.success || !who.success) return refused("CREW_NOT_FOUND");
  if (!(await getUserId())) return refused("NOT_AUTHENTICATED");
  const { error } = await (await createClient()).rpc("leave_crew", { p_crew: id.data, ...(who.data && { p_username: who.data }) });
  if (error) return { ok: false, message: toUserMessage(error) };
  if (!who.data) redirect("/career/friends");
  refresh();
  return { ok: true };
}

export type CrewStart = { ok: true; match: CrewMatch } | { ok: false; message: string };
const whoSchema = z.array(z.uuid()).min(2).max(4);

/**
 * Kick-off. The host only says who is ready; the team, their players with everything they can do,
 * the opponent and the dice come from here, and are stored before anybody has pressed anything.
 */
export async function startCrew(crewId: string, players: string[]): Promise<CrewStart> {
  const id = z.uuid().safeParse(crewId), who = whoSchema.safeParse(players), userId = await getUserId();
  if (!userId) return refused("NOT_AUTHENTICATED");
  if (!id.success || !who.success) return refused("INVALID_CREW");
  const [crew, side, enough] = await Promise.all([getCrew(id.data, userId), getOwnSide(userId), timeIsUp(userId, who.data.filter((u) => u !== userId))]);
  if (!crew || crew.host !== userId) return refused("CREW_NOT_FOUND");
  if (enough) return { ok: false, message: enough };
  if (!side.ok) return { ok: false, message: TEAM };
  const names = who.data.map((u) => crew.members.find((m) => m.userId === u)?.username);
  const stars = await Promise.all(names.map((n) => (n ? getCareer(n) : null)));
  if (stars.some((s) => s === null)) return { ok: false, message: "One of you has no career player any more. Load the page again." };

  const { squad, built, formations, slots, homeBonusPct, ground } = side, seed = randomSeed();
  const rating = built.overall + DIFFICULTY_OFFSET[crew.difficulty], away = generateOpponent(seed, rating);
  const fixture = withFriends(
    { play: 1, seed, level: crew.difficulty, minutes: crew.minutes, ground, home: playTeam(built.sheet, slots, homeBonusPct), away: playTeam(away, formations[away.formation] ?? []) },
    crew.format, stars.map((s) => s!),
  );
  const about = {
    teamId: squad.id, tactic: squad.tactic, opponentRating: Math.round(rating),
    stats: { homeOverall: built.overall, homeChemistry: built.chemistry, homeBonusPct, homeFormation: squad.formation, awayFormation: away.formation, awayChemistry: null },
  };
  const { data: match, error } = await createAdminClient().rpc("start_crew_match", { p_user_id: userId, p_crew: id.data, p_players: who.data, p_fixture: fixture, p_about: about, p_version: PLAY_VERSION });
  return error ? { ok: false, message: toUserMessage(error) } : { ok: true, match: { id: match, fixture, players: who.data } };
}

/** The match the host has begun, for one of those who play in it. */
export async function loadCrew(matchId: string): Promise<CrewStart> {
  const id = z.uuid().safeParse(matchId), userId = await getUserId();
  if (!userId) return refused("NOT_AUTHENTICATED");
  const match = id.success ? await getCrewMatch(id.data, userId).catch(() => null) : null;
  return match ? { ok: true, match } : refused("MATCH_NOT_FOUND");
}

export type CrewOutcome =
  /** Nobody has handed in the result yet. */
  | { state: "waiting" }
  /** `id`: the match in the user's own records. */
  | { state: "settled"; id: string; settled: Settled }
  /** The user was away for most of the match. */
  | { state: "missed" }
  | { state: "error"; message: string; retry: boolean };

const reportSchema = z.object({
  match: z.uuid(),
  version: z.string().max(20),
  tapes: z.array(z.string().max(900_000)).min(2).max(4).refine((t) => t.reduce((n, x) => n + x.length, 0) <= 900_000),
  print: z.number().int().nonnegative(),
  score: z.object({ home: z.number().int(), away: z.number().int() }),
});
export type CrewReport = z.infer<typeof reportSchema>;

const error = (message: string, retry = false): CrewOutcome => ({ state: "error", message, retry });
const NOT_READABLE = error("This result can't be read.");

/** For how much of the match somebody was there. */
function presence(tape: Tape) {
  let away = 0;
  tape.changes.forEach(([tick, code], i) => {
    if (code === GONE) away += (tape.changes[i + 1]?.[0] ?? tape.ticks) - tick;
  });
  return 1 - away / Math.max(1, tape.ticks);
}

/**
 * Full time on one of the devices. All of them know what everybody has pressed, so one report is
 * enough: the server plays the match again from the tapes, and what comes out of it is the
 * result. A report that can't be confirmed changes nothing, another device may still hand in its own.
 */
export async function reportCrew(report: CrewReport): Promise<CrewOutcome> {
  const parsed = reportSchema.safeParse(report);
  if (!parsed.success) return NOT_READABLE;
  const { match: id, version, tapes: texts, print, score } = parsed.data, userId = await getUserId();
  if (!userId) return error(toUserMessage({ message: "NOT_AUTHENTICATED" }), true);
  const admin = createAdminClient();
  const { data: m, error: failed } = await admin.from("crew_matches").select("fixture, about, players, version, started_at, settled_at").eq("id", id).maybeSingle();
  if (failed) return later("crew match", id, failed);
  if (!m || !m.players.includes(userId) || !isFixture(m.fixture) || !m.fixture.crew) return error(toUserMessage({ message: "MATCH_NOT_FOUND" }));
  if (m.settled_at) return outcome(id, userId);
  if (version !== PLAY_VERSION || m.version !== PLAY_VERSION) return error("The game was updated while you were playing, so this match doesn't count. You can play it again.");

  const { fixture } = m, tapes = texts.map((t) => Tape.from(t, true)), first = tapes[0];
  if (!first || tapes.length !== m.players.length || tapes.some((t) => t?.ticks !== first.ticks) || first.ticks > longest(fixture)) return NOT_READABLE;
  // Nobody plays faster than the clock on the wall (with some allowance for clocks that differ).
  if ((Date.now() - Date.parse(m.started_at)) / 1000 + 5 < secondsOf(first) * 0.95) return error("This match can't be over yet.");
  const all = tapes.map((t) => t!), game = replayCrew(fixture, all, true), seen = fingerprint(game);
  if (game.state !== "over" || seen !== print || game.score.home !== score.home || game.score.away !== score.away) {
    console.error("crew match could not be confirmed", { id, ticks: first.ticks, server: { ...game.score, print: seen, state: game.state }, saw: { ...score, print } });
    return error("The result couldn't be confirmed, so this match doesn't count. You can play it again.");
  }
  const result = reportOf(game, fixture), { stats } = m.about as { stats?: Record<string, unknown> };
  const did = fixture.crew!.map((place, i) => (presence(all[i]) >= 0.5 ? deedsOf(result, place) : null));
  const { error: refusal } = await admin.rpc("finish_crew_match", { p_match: id, p_payload: resultPayload(result, stats ?? {}), p_did: did });
  return refusal ? later("finish_crew_match", id, refusal) : outcome(id, userId);
}

/** Has somebody handed in the result by now, and what did it bring me? */
export async function crewOutcome(matchId: string): Promise<CrewOutcome> {
  const id = z.uuid().safeParse(matchId), userId = await getUserId();
  return id.success && userId ? outcome(id.data, userId) : error(toUserMessage({ message: "MATCH_NOT_FOUND" }));
}

function later(what: string, match: string, e: { message: string }): CrewOutcome {
  console.error(`${what} refused`, { match, code: e.message });
  return error(toUserMessage(e), true);
}

async function outcome(id: string, userId: string): Promise<CrewOutcome> {
  const [match, mine] = await Promise.all([
    createAdminClient().from("crew_matches").select("players, settled_at").eq("id", id).maybeSingle(),
    (await createClient()).from("matches").select("id").eq("user_id", userId).eq("idempotency_key", `crew-${id}`).maybeSingle(),
  ]);
  const failed = match.error ?? mine.error;
  if (failed) return later("crew outcome", id, failed);
  if (!match.data?.players.includes(userId)) return error(toUserMessage({ message: "MATCH_NOT_FOUND" }));
  if (!match.data.settled_at) return { state: "waiting" };
  if (!mine.data) return { state: "missed" };
  const settled = await broughtBy(mine.data.id, userId);
  return settled.ok ? { state: "settled", id: mine.data.id, settled } : error(settled.message, true);
}
