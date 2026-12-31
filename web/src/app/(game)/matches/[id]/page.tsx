import { ArrowLeft, Hourglass, ShieldCheck, ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { EmptyState } from "@/components/dashboard/panel";
import { LiveMatch } from "@/components/match/live-match";
import { MatchViewer } from "@/components/match/match-viewer";
import { PlayMatch } from "@/components/play/play-match";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getMatch, getOwnLiveMatch } from "@/lib/data/matches";
import { getViewer } from "@/lib/data/viewer";
import { levelForXp } from "@/lib/game/progression";
import { cn } from "@/lib/utils";
import { uuidSchema } from "@/lib/validation/collection";
import { formatLabel, PITCH_LABELS } from "@/lib/validation/league";

export const metadata: Metadata = { title: "Match" };

export default function MatchPage({ params, searchParams }: PageProps<"/matches/[id]">) {
  return (
    <div className="space-y-4 sm:space-y-6">
      <Suspense fallback={<Back />}>
        <BackFrom params={params} />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-[36rem] rounded-3xl" />}>
        <MatchContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Back to where the match was chosen. */
function Back({ career = false }: { career?: boolean }) {
  return (
    <Link href={career ? "/career" : "/matches"} className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> {career ? "Career" : "Match Centre"}
    </Link>
  );
}

const LIST = new Intl.ListFormat("en");

async function BackFrom({ params }: Pick<PageProps<"/matches/[id]">, "params">) {
  const { id } = await params, match = uuidSchema.safeParse(id).success ? await getMatch(id) : null;
  return <Back career={match?.fixture?.pro !== undefined && match.user_id === (await getViewer()).userId} />;
}

async function MatchContent({ params, searchParams }: Pick<PageProps<"/matches/[id]">, "params" | "searchParams">) {
  const viewer = await getViewer();
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const match = await getMatch(id); // RLS: own matches, or challenges against the viewer's club
  if (!match) notFound();
  // A live match is in the records of both, each with their own team at home: here is the viewer's.
  const own = match.live_id && match.user_id !== viewer.userId ? await getOwnLiveMatch(match.live_id, viewer.userId) : null;
  if (own) redirect(`/matches/${own}`);
  const defending = match.user_id !== viewer.userId; // the viewer's club was challenged
  const query = await searchParams;

  if (match.status === "in_progress") {
    if (defending) {
      return <EmptyState icon={<Hourglass className="size-5" />} title="This match is being played right now" body="Check back in a minute for the result." />;
    }
    if (match.fixture) {
      const { home, away, seed, minutes, level, laws, format, ground, pro } = match.fixture;
      return <PlayMatch home={home} away={{ easy: away, normal: away, hard: away }} seed={seed} minutes={minutes} ground={ground} counts={{ id: match.id, level, laws, format, pro }} />;
    }
    return (
      <LiveMatch
        matchId={match.id}
        homeName={match.homeName}
        awayName={match.opponent_name}
        initial={match.live?.segment ?? null}
        needsFinish={match.live?.needsFinish ?? false}
        matchday={match.matchday}
        scouting={match.scouting}
        ground={match.ground}
      />
    );
  }

  const live = !defending && query.live === "1";
  const fromRaw = Number(Array.isArray(query.from) ? query.from[0] : query.from);
  const startMinute = Number.isFinite(fromRaw) ? Math.max(0, Math.min(89, Math.floor(fromRaw))) : 0;
  const challenger = match.challenger?.username ?? "A manager";
  const opponentUsername = match.opponent?.username ?? null;

  // Friends in one team: the others who were in it. (The team is the host's.)
  const { pro, crew, home } = match.fixture ?? {}, friends = home && crew ? crew.filter((place) => place !== pro).map((place) => home.cards[place].name) : [];

  // Level-up banner only for the match that caused it (the latest XP gain).
  const levelBefore = levelForXp(viewer.xp - match.xp_gained);
  const levelUp = !defending && live && match.xp_gained > 0 && viewer.level > levelBefore ? viewer.level : null;

  return (
    <>
      <MatchViewer
        homeName={match.homeName}
        awayName={match.opponent_name}
        events={match.events.map((e) => ({ seq: e.seq, minute: e.minute, type: e.event_type, side: e.side, player: e.player_name, assist: e.assist_player_name, detail: e.detail }))}
        stats={{ home: match.stats.home, away: match.stats.away }}
        ratings={match.stats.ratings}
        manOfTheMatch={match.stats.manOfTheMatch}
        rewards={{ coins: match.reward_coins, xp: match.xp_gained, rewarded: match.rewarded }}
        levelUp={levelUp}
        live={live && !match.fixture}
        replay={!match.fixture}
        startMinute={startMinute}
        defendingAgainst={defending ? challenger : null}
        challengeOpponent={opponentUsername}
        together={friends.length > 0}
      />

      <section aria-label="Match details" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border bg-card/70 px-4 py-3 text-xs text-muted-foreground">
        <span className="capitalize">
          {match.live_id ? `Live match against ${defending ? challenger : (opponentUsername ?? "a friend")}` : defending ? `Challenge from ${challenger}` : opponentUsername ? `Challenge vs ${opponentUsername}` : match.difficulty} · {match.tactic}
        </span>
        {!defending && home && pro !== undefined && <Link href="/career" className="text-primary hover:underline">Career match of {home.cards[pro].name}{friends.length > 0 && `, with ${LIST.format(friends)}`}</Link>}
        {!match.rules && match.fixture?.format && <span>{formatLabel(match.fixture.format)}</span>}
        {match.rules && (
          <span>
            {match.league ? <Link href={`/leagues/${match.league.id}`} className="text-primary hover:underline">{match.league.name}</Link> : "League match"}
            {" "}· {formatLabel(match.rules.format)} · 2 × {match.rules.halfMinutes} min · {PITCH_LABELS[match.rules.homePitch]} pitch
          </span>
        )}
        {!match.fixture?.format && <span>{match.stats.homeFormation} vs {match.stats.awayFormation}</span>}
        {defending ? (
          <span>Their rating {match.stats.homeOverall} · your club {match.opponent_rating}</span>
        ) : (
          <span>{friends.length > 0 ? "Team" : "Your"} rating {match.stats.homeOverall} · chemistry {match.stats.homeChemistry} · opponent {match.opponent_rating}</span>
        )}
        <span>Home advantage +{match.stats.homeBonusPct}%</span>
        {match.verification === "played" ? (
          <span className="flex items-center gap-1 text-primary" title="Our server played the match again from the buttons that were pressed: the same result">
            <ShieldCheck className="size-3.5" /> {match.live_id ? "Played live" : defending ? "Played by hand" : friends.length > 0 ? "You played it together" : "You played it yourself"} · result checked
          </span>
        ) : match.verification === "verified" ? (
          <span className="flex items-center gap-1 text-primary" title={`Re-simulated from seed ${match.seed} with engine ${match.engine_version}: identical result`}>
            <ShieldCheck className="size-3.5" /> Verified replay (seed {match.seed})
          </span>
        ) : match.verification === "other-version" ? (
          <span>Played on engine {match.engine_version}</span>
        ) : (
          <span className="flex items-center gap-1 text-destructive"><ShieldAlert className="size-3.5" /> Replay mismatch</span>
        )}
        {defending ? (
          match.challenger?.username && (
            <Link href={`/matches/challenge/${encodeURIComponent(match.challenger.username)}`} className={cn(buttonVariants({ size: "sm" }), "ml-auto")}>
              Challenge back
            </Link>
          )
        ) : opponentUsername ? (
          <Link href={`/matches/challenge/${encodeURIComponent(opponentUsername)}${match.league ? `?league=${match.league.id}` : ""}`} className={cn(buttonVariants({ size: "sm" }), "ml-auto")}>Rematch</Link>
        ) : (
          <Link href={friends.length > 0 ? "/career/friends" : pro === undefined ? "/matches" : "/career"} className={cn(buttonVariants({ size: "sm" }), "ml-auto")}>Play again</Link>
        )}
      </section>
    </>
  );
}
