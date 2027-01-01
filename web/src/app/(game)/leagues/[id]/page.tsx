import { ArrowLeft, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Panel } from "@/components/dashboard/panel";
import { FriendButton } from "@/components/friends/friend-forms";
import { InviteFriends } from "@/components/friends/invite-friends";
import { LeagueChat } from "@/components/league/league-chat";
import { LiveAgainst } from "@/components/live/live-forms";
import { ChangeRulesForm, InvitationCode } from "@/components/league/league-forms";
import { RulesList } from "@/components/league/rules-list";
import { Pairing, Results, Standings } from "@/components/league/standings";
import { Skeleton } from "@/components/ui/skeleton";
import { getFriendStates } from "@/lib/data/friends";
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
  const [league, known] = await Promise.all([getLeague(id), getFriendStates()]); // RLS: members only
  if (!league) notFound();
  const mine = league.ownerId === viewer.userId;

  return (
    <>
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">League</p>
        <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl">{league.name}</h1>
      </header>
      <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-2">
        <Panel title="Table" className="lg:col-span-2">
          <Standings league={league} viewerId={viewer.userId} />
        </Panel>
        <div className="space-y-4 sm:space-y-6">
        <Panel title="Chat">
          <LeagueChat league={league.id} me={viewer.userId} owner={mine} />
        </Panel>
        <Panel title="Members">
          <ul className="divide-y">
            {league.members.map((m) => {
              const state = known.get(m.userId) ?? "none";
              return (
              <li key={m.userId} className="py-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 truncate">
                    <span className="font-semibold">{m.username}</span>{" "}
                    <span className="text-muted-foreground">· Lv {m.level}{m.userId === league.ownerId ? " · owner" : ""}{m.userId === viewer.userId ? " · you" : ""}{state === "friends" ? " · friend" : ""}</span>
                  </p>
                  {m.userId !== viewer.userId && state !== "me" && <FriendButton username={m.username} state={state} small />}
                </div>
                {m.userId !== viewer.userId && (
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Pairing league={league} viewerId={viewer.userId} opponent={m} />
                    <LiveAgainst league={league.id} opponent={{ userId: m.userId, username: m.username }} />
                  </div>
                )}
              </li>
              );
            })}
          </ul>
        </Panel>
        </div>
        <div className="space-y-4 sm:space-y-6">
          <Panel title="Latest results">
            <Results league={league} />
          </Panel>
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
          <Panel title="Invite friends">
            <p className="mb-3 text-sm text-muted-foreground">{league.members.length} of {league.maxMembers} places are taken.</p>
            <InviteFriends to={{ league: league.id }} already={league.members.map((m) => m.userId)} />
            <p className="mb-2 mt-4 text-sm text-muted-foreground">Or send this code to somebody else. They enter it under Leagues.</p>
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
