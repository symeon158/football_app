import { ArrowLeft, ChevronRight, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Panel } from "@/components/dashboard/panel";
import { ChangeRulesForm, InvitationCode } from "@/components/league/league-forms";
import { RulesList } from "@/components/league/rules-list";
import { Skeleton } from "@/components/ui/skeleton";
import { getLeague } from "@/lib/data/leagues";
import { getViewer } from "@/lib/data/viewer";
import { uuidSchema } from "@/lib/validation/collection";

export const metadata: Metadata = { title: "League" };

export default function LeaguePage({ params }: PageProps<"/leagues/[id]">) {
  return (
    <div className="space-y-4 sm:space-y-6">
      <Link href="/leagues" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Leagues
      </Link>
      <Suspense fallback={<Skeleton className="h-[36rem] rounded-2xl" />}>
        <LeagueContent params={params} />
      </Suspense>
    </div>
  );
}

async function LeagueContent({ params }: Pick<PageProps<"/leagues/[id]">, "params">) {
  const viewer = await getViewer();
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const league = await getLeague(id); // RLS: members only
  if (!league) notFound();
  const mine = league.ownerId === viewer.userId;

  return (
    <>
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">League</p>
        <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl">{league.name}</h1>
      </header>
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <Panel title="House rules">
          <RulesList rules={league.rules} />
          <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
            {league.started && <Lock className="mt-0.5 size-3.5 shrink-0" />}
            {league.started
              ? "The league has played its first match, so the rules can't change any more."
              : mine
                ? "You can change the rules until the league's first match."
                : "The owner can change the rules until the league's first match."}
          </p>
        </Panel>
        <div className="space-y-4 sm:space-y-6">
          <Panel title="Members">
            <ul className="divide-y">
              {league.members.map((m) => (
                <li key={m.userId} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-semibold">{m.username}</span>{" "}
                    <span className="text-muted-foreground">· Lv {m.level}{m.userId === league.ownerId ? " · owner" : ""}</span>
                  </span>
                  {m.userId === viewer.userId ? (
                    <span className="text-xs text-muted-foreground">You</span>
                  ) : (
                    <Link href={`/matches/challenge/${encodeURIComponent(m.username)}?league=${league.id}`} aria-label={`Play ${m.username}`} className="flex items-center gap-0.5 text-xs font-medium text-primary hover:underline">
                      Play <ChevronRight className="size-3.5" />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Invite friends">
            <p className="mb-3 text-sm text-muted-foreground">
              Send them this code. They enter it under Leagues. {league.members.length} of {league.maxMembers} places are taken.
            </p>
            <InvitationCode code={league.id} />
          </Panel>
        </div>
        {mine && !league.started && (
          <Panel title="Change the rules" className="lg:col-span-2">
            <ChangeRulesForm leagueId={league.id} rules={league.rules} />
          </Panel>
        )}
      </div>
    </>
  );
}
