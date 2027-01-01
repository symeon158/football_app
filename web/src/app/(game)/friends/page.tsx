import { Radio, Star, Swords, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { EmptyState, Panel } from "@/components/dashboard/panel";
import { AddFriendForm, AnswerRequest, FriendButton, MyCode, RemoveFriend } from "@/components/friends/friend-forms";
import { Avatar } from "@/components/game/avatar";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getFriendsPage, type Friend } from "@/lib/data/friends";
import { getViewer } from "@/lib/data/viewer";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Friends" };

export default function FriendsPage() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Friends</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your friends</h1>
        <p className="mt-1 text-sm text-muted-foreground">Add them once, then invite them to a match, a league or your team with one tap.</p>
      </header>
      <Suspense fallback={<Skeleton className="h-[36rem] rounded-2xl" />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  await getViewer();
  const { code, friends, asking, asked, suggestions } = await getFriendsPage();
  return (
    <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-2">
      <div className="space-y-4 sm:space-y-6">
        {asking.length > 0 && (
          <Panel title="They want to be your friends" className="border-gold/40">
            <ul className="divide-y">
              {asking.map((p) => <Person key={p.userId} p={p}><AnswerRequest userId={p.userId} username={p.username} /></Person>)}
            </ul>
          </Panel>
        )}
        <Panel title="Add a friend">
          <p className="mb-3 text-sm text-muted-foreground">Type the code or the manager name of your friend. With the code you are friends at once.</p>
          <AddFriendForm />
        </Panel>
        <Panel title="Your friend code">
          <p className="mb-3 text-sm text-muted-foreground">Tell your friends this code, or send them the link. It works for friends without a club, too: they make one on the way.</p>
          <MyCode code={code} />
        </Panel>
      </div>
      <div className="space-y-4 sm:space-y-6">
        <Panel title={friends.length ? `Friends (${friends.length})` : "Friends"}>
          {friends.length === 0 ? (
            <EmptyState icon={<UsersRound className="size-5" />} title="No friends yet" body="Send your link to a friend. When they open it, you are connected." />
          ) : (
            <ul className="divide-y" aria-label="Friends">
              {friends.map((p) => (
                <Person key={p.userId} p={p}>
                  <Link href={`/matches/live?friend=${p.username}`} aria-label={`Play ${p.username} live`} className={cn(buttonVariants({ size: "sm" }), "gap-1")}><Radio className="size-3.5" /> Live</Link>
                  <Link href={`/matches/challenge/${p.username}`} aria-label={`Challenge ${p.username}`} title="Play against their team; they don't have to be there" className={cn(buttonVariants({ size: "sm", variant: "outline" }), "gap-1")}><Swords className="size-3.5" /> Team</Link>
                  <RemoveFriend userId={p.userId} username={p.username} />
                </Person>
              ))}
            </ul>
          )}
          {friends.length > 0 && (
            <p className="mt-4 text-xs text-muted-foreground">
              <b>Live</b>: both of you play at the same time. <b>Team</b>: you play against your friend&apos;s team, even when they are away. All in one team? <Link href="/career/friends" className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><Star className="size-3" /> Open a room</Link>
            </p>
          )}
        </Panel>
        {asked.length > 0 && (
          <Panel title="Waiting for an answer">
            <ul className="divide-y">
              {asked.map((p) => <Person key={p.userId} p={p}><RemoveFriend userId={p.userId} username={p.username} request /></Person>)}
            </ul>
          </Panel>
        )}
        {suggestions.length > 0 && (
          <Panel title="You have met them">
            <ul className="divide-y">
              {suggestions.map((p) => <Person key={p.userId} p={p} note={p.league ? `in ${p.league}` : "you have played together"}><FriendButton username={p.username} state="none" small /></Person>)}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}

function Person({ p, note, children }: { p: Friend; note?: string; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm">
      <Link href={`/managers/${p.username}`} className="flex min-w-36 flex-1 items-center gap-3 hover:text-primary">
        <Avatar avatarKey={p.avatarKey} name={p.name} className="size-9" />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{p.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{p.name !== p.username && `@${p.username} · `}Lv {p.level}{note && ` · ${note}`}</span>
        </span>
      </Link>
      <span className="ml-auto flex items-center gap-1.5">{children}</span>
    </li>
  );
}
