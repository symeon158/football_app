"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getFriendlyOpponent } from "@/lib/data/friendly";
import { getLeagueRules } from "@/lib/data/leagues";
import { getCareerGain } from "@/lib/data/career";
import { getOwnSide } from "@/lib/data/side";
import { liveSegment, type LiveSegment } from "@/lib/engine/live";
import { DIFFICULTY_OFFSET, generateOpponent } from "@/lib/engine/opponent";
import { randomSeed } from "@/lib/engine/rng";
import { playMatch } from "@/lib/engine/simulate";
import { buildTeamSheet } from "@/lib/engine/team-sheet";
import { ENGINE_VERSION, type MatchInput, type MatchOrder } from "@/lib/engine/types";
import { toUserMessage } from "@/lib/errors";
import { withRules } from "@/lib/game/league";
import { levelForXp } from "@/lib/game/progression";
import { XP_PER_POINT } from "@/lib/game/career";
import { FORMATS } from "@/lib/match3d/pitch";
import { Tape } from "@/lib/play/controls";
import { playTeam } from "@/lib/play/from-sheet";
import { isFixture, longest, PLAY_VERSION, replay, reportOf, resultPayload, secondsOf, type Fixture } from "@/lib/play/record";
import { smaller } from "@/lib/play/small";
import { LENGTHS } from "@/lib/play/team";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getUserId } from "@/lib/supabase/server";
import { usernameSchema } from "@/lib/validation/auth";
import { leagueRulesSchema, type LeagueRules } from "@/lib/validation/league";
import { idempotencyKeySchema } from "@/lib/validation/market";

export type KickoffState = { ok: boolean; message?: string };

const kickoffSchema = z.object({
  teamId: z.uuid(),
  tactic: z.enum(["balanced", "attacking", "defensive"]),
  difficulty: z.enum(["easy", "normal", "hard"]),
  key: idempotencyKeySchema,
  opponent: usernameSchema.optional(), // friend match: another manager's username
  league: z.uuid().optional(), // league match: played by the league's house rules, between two members
  // "play": the user moves the footballers. "manage": the server plays, the user decides from the touchline.
  mode: z.enum(["play", "manage"]).default("play"),
  minutes: z.coerce.number().refine((m) => (LENGTHS as readonly number[]).includes(m)).default(6),
  format: z.enum(FORMATS).default("11v11"), // (a managed match always has eleven)
});

/**
 * Kicks off a match, played by hand or managed from the touchline. Trust boundary:
 *  1. The user is identified from the verified session (never from input).
 *  2. Their squad, cards and stadium are read through RLS (their own data).
 *  3. The seed is generated HERE and stored with both teams at kick-off
 *     (start_match, service role only), so the match is fixed from this point:
 *     only what the user does in it is still open.
 *  4. Results are computed by the server from the seed and what the user did (their
 *     decisions, or the buttons they pressed: `settlePlayed`) and settled by
 *     finish_match, which pays rewards. Users can never submit a score.
 * In a league match the rules are read here too, never taken from the form. They are copied into
 * the match, and start_match refuses it if they are not the league's rules at that moment.
 */
export async function kickOff(_prev: KickoffState, form: FormData): Promise<KickoffState> {
  const parsed = kickoffSchema.safeParse({
    teamId: form.get("teamId"),
    tactic: form.get("tactic"),
    difficulty: form.get("difficulty"),
    key: form.get("key"),
    opponent: form.get("opponent") || undefined,
    league: form.get("league") || undefined,
    mode: form.get("mode") || undefined,
    minutes: form.get("minutes") || undefined,
    format: form.get("format") || undefined,
  });
  if (!parsed.success) return { ok: false, message: "Choose a tactic and difficulty, then try again." };
  const userId = await getUserId();
  if (!userId) return { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };
  const { teamId, tactic, key, opponent, league, mode, minutes, format } = parsed.data;
  const difficulty = opponent ? "normal" : parsed.data.difficulty;

  let rules: LeagueRules | null = null;
  if (league) {
    // A managed match has no real length, so it can't keep the league's rules.
    if (mode !== "play" || !opponent) return { ok: false, message: "League matches are played by hand, against another member." };
    const found = await getLeagueRules(league);
    if (!found) return { ok: false, message: toUserMessage({ message: "LEAGUE_NOT_FOUND" }) };
    const checked = leagueRulesSchema.safeParse(found.rules);
    if (!checked.success) return { ok: false, message: `This league can't play yet. ${checked.error.issues[0].message}` };
    rules = checked.data;
  }

  const side = await getOwnSide(userId, teamId, tactic);
  if (!side.ok) return { ok: false, message: side.missing === null ? toUserMessage({ message: "TEAM_NOT_FOUND" }) : `Fill all 11 starting places first (${side.missing} empty).` };
  const { squad, built, formations, homeBonusPct, ground } = side;

  const seed = randomSeed();
  let away, opponentRating, awayChemistry: number | null = null;
  let friend: { userId: string; teamId: string } | null = null;
  if (opponent) {
    // Friend match: the other manager's saved active squad (read via the scouting function).
    let opp;
    try {
      opp = await getFriendlyOpponent(opponent);
    } catch (e) {
      return { ok: false, message: toUserMessage(e as Error) };
    }
    if (!opp?.squad) return { ok: false, message: toUserMessage({ message: "OPPONENT_NOT_FOUND" }) };
    const oppBuilt = buildTeamSheet(opp.squad, formations[opp.squad.formation] ?? [], opp.cards, opp.squad.tactic);
    if (!oppBuilt.ok) return { ok: false, message: toUserMessage({ message: "OPPONENT_NOT_READY" }) };
    away = oppBuilt.sheet;
    opponentRating = oppBuilt.overall;
    awayChemistry = oppBuilt.chemistry;
    friend = { userId: opp.userId, teamId: opp.squad.id };
  } else {
    opponentRating = built.overall + DIFFICULTY_OFFSET[difficulty];
    away = generateOpponent(seed, opponentRating);
  }
  const byHand = (): Fixture => ({
    play: 1, seed, level: difficulty, minutes, ground,
    home: playTeam(built.sheet, side.slots, homeBonusPct), away: playTeam(away, formations[away.formation] ?? []),
  });
  const input: MatchInput | Fixture =
    mode === "manage" ? { seed, home: built.sheet, away, homeBonusPct, matchday: true, duels: true, ground } : rules ? withRules(byHand(), rules) : smaller(byHand(), format);

  const admin = createAdminClient();
  const { data: matchId, error } = await admin.rpc("start_match", {
    p_user_id: userId,
    p_team_id: squad.id,
    p_idempotency_key: key,
    p_payload: {
      seed,
      engine_version: mode === "manage" ? ENGINE_VERSION : PLAY_VERSION,
      tactic,
      difficulty,
      opponent_name: away.name,
      opponent_rating: Math.round(opponentRating),
      opponent_user_id: friend?.userId ?? null,
      opponent_team_id: friend?.teamId ?? null,
      league_id: league ?? null,
      // Everything needed to replay and verify the match later.
      team_snapshot: input,
      stats: {
        homeOverall: built.overall,
        homeChemistry: built.chemistry,
        homeBonusPct,
        awayFormation: away.formation,
        awayChemistry,
        homeFormation: squad.formation,
      },
    },
  });
  if (error) return { ok: false, message: toUserMessage(error) };
  redirect(`/matches/${matchId}`);
}

/** `retry`: refused only for now (a busy database); asking the same again may work. */
type Refusal = { ok: false; message: string; retry?: boolean };

/** What a career match has brought the user's own player: `points` new skill points, `left` to spend in all. */
export type CareerGain = { name: string; rating: number; goals: number; assists: number; motm: boolean; xp: number; points: number; left: number };

/** `again`: the match can't be checked, so it does not count; it can be played once more. */
export type Settled = { ok: true; coins: number; xp: number; rewarded: boolean; level: number | null; career?: CareerGain } | (Refusal & { again?: boolean });

const playedSchema = z.object({
  matchId: z.uuid(),
  version: z.string().max(20),
  tape: z.string().max(900_000),
  score: z.object({ home: z.number().int(), away: z.number().int() }),
});
export type Played = z.infer<typeof playedSchema>;

/**
 * Full time in a match the user played by hand. The browser sends what was pressed (`tape`); the
 * server plays the match again from the fixture it stored at kick-off and that tape, and only what
 * comes out of it is the result. The score the browser saw is compared, never used.
 */
export async function settlePlayed(played: Played): Promise<Settled> {
  const parsed = playedSchema.safeParse(played);
  if (!parsed.success) return { ok: false, message: "This result can't be read." };
  const { matchId, version, tape: text, score } = parsed.data;
  const userId = await getUserId();
  if (!userId) return { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };

  const supabase = await createClient();
  const { data: match, error } = await supabase
    .from("matches")
    .select("status, team_snapshot, stats, created_at")
    .eq("id", matchId)
    .eq("user_id", userId) // only the manager who kicked off can play it
    .maybeSingle();
  if (error) {
    console.error("played match not readable", { matchId, code: error.message });
    return later(error);
  }
  if (!match || !isFixture(match.team_snapshot)) return NOT_FOUND;
  if (match.status !== "completed") {
    if (version !== PLAY_VERSION) return { ok: false, again: true, message: "The game was updated while you were playing, so this result can't be checked. The match doesn't count: you can play it again." };
    const fixture = match.team_snapshot, tape = Tape.from(text);
    if (!tape || tape.ticks > longest(fixture)) return { ok: false, message: "This result can't be read." };
    // Nobody plays faster than the clock on the wall (with some allowance for clocks that differ).
    if ((Date.now() - Date.parse(match.created_at)) / 1000 + 5 < secondsOf(tape) * 0.95) return { ok: false, message: "This match can't be over yet." };
    const game = replay(fixture, tape, true);
    if (game.state !== "over") return { ok: false, message: "This match isn't finished yet." };
    if (game.score.home !== score.home || game.score.away !== score.away) {
      console.error("played match came out differently", { matchId, version, server: game.score, browser: score, ticks: tape.ticks });
      return { ok: false, again: true, message: "This result couldn't be confirmed, so the match doesn't count. You can play it again." };
    }
    const admin = createAdminClient(), report = reportOf(game, fixture);
    const result = { p_user_id: userId, p_match: matchId, p_payload: resultPayload(report, (match.stats ?? {}) as Record<string, unknown>) };
    // A career match also goes into the career of the one player the user has played.
    const own = fixture.pro === undefined ? null : report.ratings[fixture.pro];
    const { error: refused } = own
      ? await admin.rpc("finish_career_match", { ...result, p_did: { rating: own.rating, goals: Math.min(own.goals, 20), assists: Math.min(own.assists, 20), motm: own === report.manOfTheMatch } })
      : await admin.rpc("finish_match", result);
    if (refused) {
      console.error("played match refused", { matchId, career: own !== null, code: refused.message });
      return later(refused);
    }
  }

  // What it brought (decided by the database).
  const [paid, profile] = await Promise.all([
    supabase.from("matches").select("reward_coins, xp_gained, rewarded").eq("id", matchId).single(),
    supabase.from("profiles").select("username, xp, level").eq("id", userId).single(),
  ]);
  if (paid.error || profile.error) return later((paid.error ?? profile.error)!);
  const { reward_coins: coins, xp_gained: xp, rewarded } = paid.data;
  const settled: Settled = { ok: true, coins, xp, rewarded, level: xp > 0 && profile.data.level > levelForXp(profile.data.xp - xp) ? profile.data.level : null };
  if (match.team_snapshot.pro === undefined) return settled;
  const gain = await getCareerGain(matchId, profile.data.username).catch(() => null); // (the result stands, with or without these numbers)
  if (!gain) return settled;
  const { total, points: left, ...did } = gain;
  return { ...settled, career: { ...did, left, points: Math.floor(total / XP_PER_POINT) - Math.floor((total - did.xp) / XP_PER_POINT) } };
}
export type MomentResult = { ok: true; done: boolean; segment: LiveSegment | null } | Refusal;

const matchIdSchema = z.uuid();
const decisionSchema = z.object({
  matchId: z.uuid(),
  index: z.number().int().min(0).max(9),
  choice: z.string().regex(/^[a-z_]{2,20}$/),
});
const orderSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tactic"), value: z.enum(["balanced", "attacking", "defensive"]) }),
  z.object({ kind: z.literal("shout"), value: z.enum(["press", "possession"]) }),
  z.object({ kind: z.literal("sub"), off: z.uuid(), on: z.uuid() }),
]);
export type OrderInput = z.infer<typeof orderSchema>;

const NOT_FOUND: Refusal = { ok: false, message: "This match could not be found." };
/** The database did not answer in time, or refused: that can be different in a moment. */
const later = (error: { message?: string }): Refusal => ({ ok: false, message: toUserMessage(error), retry: true });

/**
 * Shows more of the match: plays it on the server up to `toMinute` (or the next key
 * moment) and records how far it has been revealed, so orders can never reach back.
 */
export async function advanceMatch(matchId: string, toMinute: number): Promise<MomentResult> {
  if (!matchIdSchema.safeParse(matchId).success || !Number.isFinite(toMinute)) return NOT_FOUND;
  const userId = await getUserId();
  if (!userId) return { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };
  const match = await loadLiveMatch(userId, matchId);
  if ("ok" in match) return match;
  if (match.done) return { ok: true, done: true, segment: null };
  return advance(userId, matchId, match, Math.min(90, Math.max(match.revealed, Math.floor(toMinute))));
}

/**
 * The manager's decision at a key moment. It is stored BEFORE the outcome is computed,
 * so a moment can't be retried; the match then continues from that minute.
 */
export async function decideMoment(matchId: string, index: number, choice: string): Promise<MomentResult> {
  const parsed = decisionSchema.safeParse({ matchId, index, choice });
  if (!parsed.success) return { ok: false, message: "That choice isn't available." };
  const userId = await getUserId();
  if (!userId) return { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };
  const match = await loadLiveMatch(userId, parsed.data.matchId);
  if ("ok" in match) return match;
  if (match.done) return { ok: true, done: true, segment: null };

  const already = parsed.data.index < match.decisions.length && match.decisions[parsed.data.index] === parsed.data.choice;
  if (!already) {
    const step = playMatch(match.input, match.decisions, { orders: match.orders, untilMinute: match.revealed });
    const moment = step.done ? null : step.moment;
    if (!moment || moment.index !== parsed.data.index || !moment.options.some((o) => o.id === parsed.data.choice)) {
      return { ok: false, message: "That choice isn't available any more. Reloading the match…" };
    }
    const { error } = await createAdminClient().rpc("record_match_decision", {
      p_user_id: userId,
      p_match: parsed.data.matchId,
      p_index: parsed.data.index,
      p_choice: parsed.data.choice,
    });
    if (error) {
      console.error("record_match_decision refused", { matchId: parsed.data.matchId, index: parsed.data.index, code: error.message });
      return later(error);
    }
    match.decisions.push(parsed.data.choice);
  }
  return advance(userId, parsed.data.matchId, match, match.revealed);
}

/** A touchline order (tactic, shout, substitution): applies from the next minute. */
export async function giveOrder(matchId: string, order: OrderInput): Promise<MomentResult> {
  const parsed = orderSchema.safeParse(order);
  if (!matchIdSchema.safeParse(matchId).success || !parsed.success) return { ok: false, message: "That instruction isn't valid." };
  const userId = await getUserId();
  if (!userId) return { ok: false, message: toUserMessage({ message: "NOT_AUTHENTICATED" }) };
  const match = await loadLiveMatch(userId, matchId);
  if ("ok" in match) return match;
  if (match.done || !match.input.matchday) return { ok: false, message: "The match is over." };

  const step = playMatch(match.input, match.decisions, { orders: match.orders, untilMinute: match.revealed });
  if (step.done) return { ok: false, message: "The match is over." };
  if (step.moment) return { ok: false, message: "Make the key-moment decision first." };
  const o = parsed.data;
  const h = step.home;
  if (o.kind === "shout" && step.minute < h.shoutReadyAt) return { ok: false, message: `The players need a moment — shout again from ${h.shoutReadyAt}'.` };
  if (o.kind === "tactic" && o.value === h.tactic) return { ok: true, done: false, segment: liveSegment(step) };
  if (o.kind === "sub") {
    if (h.subsLeft <= 0) return { ok: false, message: "You've used all your substitutions." };
    if (!h.onPitch.some((p) => p.id === o.off) || !h.bench.some((b) => b.id === o.on)) {
      return { ok: false, message: "Pick a player on the pitch and one from the bench." };
    }
  }

  const { error } = await createAdminClient().rpc("record_match_order", {
    p_user_id: userId,
    p_match: matchId,
    p_minute: match.revealed,
    p_order: o,
  });
  if (error) return { ok: false, message: toUserMessage(error) };
  match.orders.push({ ...o, minute: match.revealed } as MatchOrder);
  return advance(userId, matchId, match, match.revealed);
}

/** Continues a match that has nothing left to decide (e.g. after a dropped connection). */
export async function resumeMatch(matchId: string): Promise<MomentResult> {
  return advanceMatch(matchId, 90);
}

type LiveRow = {
  done: boolean;
  input: MatchInput;
  decisions: string[];
  orders: MatchOrder[];
  revealed: number;
  stats: Record<string, unknown>;
};

async function loadLiveMatch(userId: string, matchId: string): Promise<LiveRow | Refusal> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("matches")
    .select("status, team_snapshot, decisions, orders, revealed_minute, stats")
    .eq("id", matchId)
    .eq("user_id", userId) // only the manager who kicked off can play it
    .maybeSingle();
  if (error) {
    console.error("live match not readable", { matchId, code: error.message });
    return later(error);
  }
  if (!data) return NOT_FOUND;
  return {
    done: data.status === "completed",
    input: data.team_snapshot as unknown as MatchInput,
    decisions: [...((data.decisions as string[] | null) ?? [])],
    orders: [...((data.orders as unknown as MatchOrder[] | null) ?? [])],
    revealed: data.revealed_minute,
    stats: (data.stats ?? {}) as Record<string, unknown>,
  };
}

async function advance(userId: string, matchId: string, match: LiveRow, target: number): Promise<MomentResult> {
  const step = playMatch(match.input, match.decisions, { orders: match.orders, untilMinute: target });
  const admin = createAdminClient();
  if (!step.done) {
    // Record how far the manager has now seen BEFORE showing it.
    if (step.minute > match.revealed) {
      const { error } = await admin.rpc("reveal_match_minute", { p_user_id: userId, p_match: matchId, p_minute: step.minute });
      if (error) {
        console.error("reveal_match_minute refused", { matchId, minute: step.minute, code: error.message });
        return later(error);
      }
    }
    return { ok: true, done: false, segment: liveSegment(step) };
  }
  const { error } = await admin.rpc("finish_match", {
    p_user_id: userId,
    p_match: matchId,
    p_payload: resultPayload(step.result, match.stats),
  });
  if (error) {
    console.error("finish_match refused", { matchId, code: error.message });
    return later(error);
  }
  refresh(); // the top bar's coins/XP (masked on screen until the result is revealed)
  return { ok: true, done: true, segment: null };
}
