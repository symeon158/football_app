import { Pencil, Star, Trophy, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CareerKickoff } from "@/components/career/career-kickoff";
import { PlayerMaker } from "@/components/career/player-maker";
import { PlayerStage } from "@/components/career/player-stage";
import { Rating } from "@/components/career/rating";
import { Training } from "@/components/career/training";
import { EmptyState, Panel } from "@/components/dashboard/panel";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getCareer, getCareerMatches, getStyles, type Career } from "@/lib/data/career";
import { getOwnSide } from "@/lib/data/side";
import { getViewer } from "@/lib/data/viewer";
import { overallOf, positionOf, STYLES, titleOf } from "@/lib/game/career";
import { STAT_KEYS } from "@/lib/game/player";

export const metadata: Metadata = { title: "Career" };

export default function CareerPage() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Career</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your own player</h1>
      </header>
      <Suspense fallback={<Skeleton className="h-[40rem] rounded-3xl" />}>
        <CareerContent />
      </Suspense>
    </div>
  );
}

async function CareerContent() {
  const viewer = await getViewer();
  const [career, side] = await Promise.all([getCareer(viewer.username), getOwnSide(viewer.userId)]);
  const club = side.ok ? side.built.sheet.name : viewer.username;
  if (!career) {
    return (
      <>
        <p className="max-w-2xl text-sm text-muted-foreground">Make a footballer, take a place in your own team and play every match as that one player. The better you play, the better your player gets.</p>
        <PlayerMaker club={club} styles={await getStyles()} />
      </>
    );
  }
  const { last, waiting, paidLeft } = await getCareerMatches(viewer.userId, new Date());
  const abilities = Object.fromEntries(STAT_KEYS.map((k) => [k, career[k]])) as Pick<Career, (typeof STAT_KEYS)[number]>;

  return (
    <>
      <Hero career={career} club={club} />
      <div className="grid items-start gap-4 sm:gap-6 lg:grid-cols-2">
        <Panel title="Play a match">
          {waiting ? (
            <div className="space-y-3">
              <p className="text-sm"><span className="font-semibold">Unfinished match</span> against {waiting.opponent}: your team is waiting on the pitch.</p>
              <Link href={`/matches/${waiting.id}`} className={buttonVariants({ size: "lg", className: "h-11 w-full text-base" })}>Continue the match</Link>
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Start another one instead</summary>
                <div className="pt-4"><Kickoff side={side} paidLeft={paidLeft} /></div>
              </details>
            </div>
          ) : (
            <Kickoff side={side} paidLeft={paidLeft} />
          )}
          <Link href="/career/friends" className="mt-4 flex items-center gap-3 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm transition hover:border-gold">
            <Users className="size-5 shrink-0 text-gold" />
            <span><span className="block font-semibold">Play with friends</span><span className="text-xs text-muted-foreground">Up to four of you in one team, each as their own player</span></span>
          </Link>
        </Panel>
        <Panel title="Training">
          <Training key={STAT_KEYS.map((k) => career[k]).join()} abilities={abilities} position={career.position} points={career.points ?? 0} xp={career.xp} />
        </Panel>
      </div>
      <Panel title="Last matches">
        {last.length === 0 ? (
          <EmptyState icon={<Trophy className="size-5" />} title="No career match yet" body="Your marks, goals and assists will appear here." />
        ) : (
          <ul className="divide-y">
            {last.map((m) => (
              <li key={m.id}>
                <Link href={`/matches/${m.id}`} className="flex items-center gap-3 py-2.5 text-sm hover:text-primary">
                  <Rating value={m.rating} />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-bold tabular-nums">{m.goalsFor}–{m.goalsAgainst}</span> <span className="text-muted-foreground">vs {m.opponent}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    {m.motm && <Star className="size-4 fill-gold text-gold" aria-label="Man of the match" />}
                    {m.goals > 0 && <span>{m.goals} {m.goals === 1 ? "goal" : "goals"}</span>}
                    {m.assists > 0 && <span>{m.assists} {m.assists === 1 ? "assist" : "assists"}</span>}
                    <span className="w-14 text-right font-semibold text-gold">{m.xp > 0 ? `+${m.xp} XP` : "–"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

function Kickoff({ side, paidLeft }: { side: Awaited<ReturnType<typeof getOwnSide>>; paidLeft: number }) {
  if (!side.ok) {
    return <EmptyState icon={<Trophy className="size-5" />} title="Your team isn't complete yet" body="Your player needs ten team-mates. Fill all 11 starting places first." action={<Link href="/team" className={buttonVariants()}>Build your team</Link>} />;
  }
  // One key per rendered form: sending it twice plays one match.
  return <CareerKickoff idempotencyKey={crypto.randomUUID()} team={side.built.sheet.name} paidLeft={paidLeft} />;
}

function Hero({ career: c, club }: { career: Career; club: string }) {
  const overall = overallOf(c.position, c), { title, next } = titleOf(overall);
  const stats = [
    ["Matches", c.played], ["W–D–L", `${c.won}–${c.drawn}–${c.lost}`], ["Goals", c.goals], ["Assists", c.assists],
    ["Average mark", c.average?.toFixed(1) ?? "–"], ["Best mark", c.best?.toFixed(1) ?? "–"], ["Man of the match", c.motm], ["Career XP", c.xp],
  ] as const;
  return (
    <section aria-label="Your player" className="grid gap-4 rounded-3xl border bg-gradient-to-br from-emerald-950/70 via-card to-card p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-6 sm:p-5">
      <PlayerStage club={club} wear={{ name: c.name, number: c.number, look: c.look }} className="h-80 sm:h-full sm:min-h-96" />
      <div className="flex min-w-0 flex-col gap-5 p-1 sm:py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gold">{title}</p>
            <h2 className="truncate text-3xl font-black tracking-tight sm:text-4xl"><span className="text-muted-foreground">{c.number}</span> {c.name}</h2>
            <p className="text-sm text-muted-foreground">{positionOf(c.position).name} · {STYLES.find((s) => s.id === c.style)?.name} · {c.foot} foot · {c.look.height} cm</p>
          </div>
          <div className="flex shrink-0 flex-col items-center rounded-2xl bg-gold px-3.5 py-1.5 text-slate-950">
            <span className="text-3xl font-black leading-none tabular-nums">{overall}</span>
            <span className="text-xs font-bold">{c.position}</span>
          </div>
        </div>
        {next && (
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-gold" style={{ width: `${Math.max(4, 100 - (next.at - overall) * 10)}%` }} /></div>
            <p className="mt-1.5 text-xs text-muted-foreground">Overall {next.at} makes {c.name} a <span className="font-semibold text-foreground">{next.title.toLowerCase()}</span></p>
          </div>
        )}
        <dl className="grid grid-cols-2 gap-2 xl:grid-cols-4">
          {stats.map(([label, value]) => (
            <div key={label} className="rounded-xl bg-background/40 px-3 py-2">
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
              <dd className="text-lg font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <Link href="/career/edit" className={buttonVariants({ variant: "outline", className: "mt-auto gap-1.5 self-start" })}><Pencil className="size-3.5" /> Change name, position or looks</Link>
      </div>
    </section>
  );
}
