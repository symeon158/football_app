import { Gamepad2, Radio, Star, Swords, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, Panel } from "@/components/dashboard/panel";
import { Coins } from "@/components/game/coins";
import { Invitations } from "@/components/live/live-forms";
import { KickoffForm } from "@/components/match/kickoff-form";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getChallengeActivity } from "@/lib/data/friendly";
import { getMatchCentre } from "@/lib/data/matches";
import { getViewer } from "@/lib/data/viewer";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Match Centre" };

export default function MatchesPage() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Match Centre</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Play a match</h1>
      </header>
      <Suspense fallback={<MatchesSkeleton />}>
        <MatchesContent />
      </Suspense>
    </div>
  );
}

const resultOf = (h: number, a: number) =>
  h > a ? { label: "W", className: "bg-primary/20 text-primary" } : h === a ? { label: "D", className: "bg-muted text-muted-foreground" } : { label: "L", className: "bg-destructive/20 text-destructive" };

async function MatchesContent() {
  const viewer = await getViewer();
  const now = new Date();
  const [c, activity] = await Promise.all([getMatchCentre(viewer.userId, now), getChallengeActivity(viewer.userId)]);
  // One key per rendered form: resubmitting the same form can't play twice.
  const idempotencyKey = crypto.randomUUID();

  return (
    <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {c.unfinished && (
        <Link
          href={`/matches/${c.unfinished.id}`}
          className="flex items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm hover:bg-gold/15 lg:col-span-2"
        >
          <span><span className="font-semibold">Unfinished match</span> vs {c.unfinished.opponent_name} — {c.unfinished.byHand ? "your team is waiting on the pitch." : "your decisions are waiting."}</span>
          <span className="font-semibold text-gold">Continue →</span>
        </Link>
      )}
      <section aria-label="Kick off" className="rounded-2xl border bg-card/70 p-4 backdrop-blur sm:p-6">
        <KickoffForm
          squads={c.squads.map((s) => ({
            id: s.id, name: s.name, logoTemplate: s.logoTemplate, primaryColor: s.primaryColor, secondaryColor: s.secondaryColor,
            formation: s.formation, tactic: s.tactic, isActive: s.isActive, ready: s.ready, missing: s.missing, overall: s.overall, chemistry: s.chemistry,
          }))}
          idempotencyKey={idempotencyKey}
          rewards={c.rewards}
          goalBonus={c.limits.goal_bonus}
          goalBonusCap={c.limits.goal_bonus_cap}
          matchdayIncome={c.stadium.income}
          rewardedLeft={Math.max(0, c.limits.rewarded_per_day - c.today.rewarded)}
          rewardedPerDay={c.limits.rewarded_per_day}
          playsLeft={Math.max(0, c.limits.max_per_day - c.today.played)}
        />
        <p className="mt-4 text-xs text-muted-foreground">
          Your saved line-up, chemistry, tactic and {c.stadium.name}&apos;s home advantage (+{c.stadium.bonus}%) count in every match.
          In a match you play yourself the ball decides: at full time our server plays it again from the buttons you pressed, so
          every result is a real one.
        </p>
      </section>

      <div className="space-y-4 sm:space-y-6">
        <Invitations userId={viewer.userId} />
        <Panel title="Play live">
          <p className="text-sm text-muted-foreground">You against a friend, both at the same time, each on their own device.</p>
          <Link href="/matches/live" className={cn(buttonVariants(), "mt-3 w-full gap-2")}>
            <Radio className="size-4" /> Play a friend live
          </Link>
        </Panel>

        <Panel title="Career">
          <p className="text-sm text-muted-foreground">Make your own footballer and play every match as that one player.</p>
          <Link href="/career" className={cn(buttonVariants({ variant: "outline" }), "mt-3 w-full gap-2")}>
            <Star className="size-4" /> Your own player
          </Link>
        </Panel>

        <Panel title="Practice">
          <p className="text-sm text-muted-foreground">Learn the controls or try a harder level. No coins, no records, as often as you like.</p>
          <Link href="/matches/play" className={cn(buttonVariants({ variant: "outline" }), "mt-3 w-full gap-2")}>
            <Gamepad2 className="size-4" /> Practice match
          </Link>
        </Panel>

        <Panel title="Challenge a manager">
          <p className="text-sm text-muted-foreground">Play your friends&apos; real squads. They don&apos;t need to be online.</p>
          <Link href="/matches/challenge" className={cn(buttonVariants(), "mt-3 w-full gap-2")}>
            <Swords className="size-4" /> Find a manager to challenge
          </Link>
          {activity.againstMe.length > 0 && (
            <ul className="mt-3 divide-y border-t text-sm">
              {activity.againstMe.slice(0, 3).map((m) => (
                <li key={m.id}>
                  <Link href={`/matches/${m.id}`} className="flex items-center gap-2 py-2 hover:text-primary">
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-semibold">{m.challenger}</span> challenged you
                    </span>
                    <span className={cn("font-bold tabular-nums", m.myGoals > m.theirGoals ? "text-primary" : m.myGoals < m.theirGoals ? "text-destructive" : "text-muted-foreground")}>
                      {m.myGoals}–{m.theirGoals}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Season record">
          <dl className="grid grid-cols-4 gap-2 text-center">
            {[["P", c.totals.played], ["W", c.totals.won], ["D", c.totals.drawn], ["L", c.totals.lost]].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-background/40 py-2">
                <dt className="text-[11px] font-semibold text-muted-foreground">{k}</dt>
                <dd className="text-xl font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-muted-foreground">
            Goals {c.totals.goalsFor} for · {c.totals.goalsAgainst} against · Today {c.today.played}/{c.limits.max_per_day} played
          </p>
        </Panel>

        <Panel title="Recent results">
          {c.recent.length === 0 ? (
            <EmptyState icon={<Trophy className="size-5" />} title="No matches yet" body="Your results will appear here." />
          ) : (
            <ul className="divide-y">
              {c.recent.map((m) => {
                const r = resultOf(m.home_score, m.away_score);
                return (
                  <li key={m.id}>
                    <Link href={`/matches/${m.id}`} className="flex items-center gap-3 py-2.5 text-sm hover:text-primary">
                      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md text-xs font-black", r.className)}>{r.label}</span>
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-bold tabular-nums">{m.home_score}–{m.away_score}</span>{" "}
                        <span className="text-muted-foreground">vs {m.opponent_name}</span>
                        {m.opponent_user_id && <span className="ml-1.5 rounded bg-primary/15 px-1 py-px text-[10px] font-semibold uppercase text-primary">{m.live_id ? "Live" : "Challenge"}</span>}
                      </span>
                      {m.reward_coins > 0 && <Coins amount={m.reward_coins} className="text-xs text-gold" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function MatchesSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]" aria-busy="true" aria-label="Loading Match Centre">
      <Skeleton className="h-[34rem] rounded-2xl" />
      <div className="space-y-4"><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>
    </div>
  );
}
