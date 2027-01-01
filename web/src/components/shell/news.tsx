"use client";

import { Gamepad2, Star, Trophy, UsersRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { joinLeague } from "@/app/(game)/leagues/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import type { Format } from "@/lib/match3d/pitch";
import { lookForNews, turnDown, useNews, type Invitation } from "@/lib/news";
import { cn } from "@/lib/utils";
import { formatLabel } from "@/lib/validation/league";

const LOOK = 15_000;
/** Nothing may pop up over a match, or in the room before it. */
const PLAYING = /^\/(matches\/(play|live\/.+|[0-9a-f-]{36})|career\/friends\/.+)/;

/** A number on an entry of the menu. */
export function NewsCount({ n, label, className }: { n: number; label: string; className?: string }) {
  if (n <= 0) return null;
  return <span className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-bold leading-none tabular-nums text-slate-950", className)}>{n > 99 ? "99+" : n}<span className="sr-only"> {label}</span></span>;
}

/** How much is new behind an entry of the menu. */
export function useNewsAt(): (href: string) => { n: number; label: string } {
  const { requests, messages } = useNews();
  return (href) => (href === "/leagues" ? { n: messages, label: messages === 1 ? "new message" : "new messages" } : href === "/friends" ? { n: requests, label: requests === 1 ? "friend request" : "friend requests" } : { n: 0, label: "" });
}

/** In the top bar, on every page. */
export function FriendsLink() {
  const { requests } = useNews();
  return (
    <Link href="/friends" aria-label={requests > 0 ? `Friends (${requests} waiting)` : "Friends"} className="relative rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground">
      <UsersRound className="size-5" />
      {requests > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold leading-none text-slate-950">{requests > 9 ? "9+" : requests}</span>}
    </Link>
  );
}

/** Looks for news as long as somebody looks at the page, and shows invitations to play, wherever in the game the user is. */
export function NewsWatch() {
  const path = usePathname(), { invitations } = useNews();
  useEffect(() => {
    const look = () => void (document.hidden || lookForNews());
    look();
    const timer = setInterval(look, LOOK);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [path]);
  if (PLAYING.test(path) || invitations.length === 0) return null;
  return (
    <ul aria-label="Invitations" className="fixed inset-x-3 bottom-20 z-40 space-y-2 sm:left-auto sm:w-96 lg:bottom-5 lg:right-5">
      {invitations.slice(0, 3).map((i) => <Card key={i.kind + i.target} i={i} />)}
    </ul>
  );
}

const ICON = { live: Gamepad2, crew: Star, league: Trophy };

function Card({ i }: { i: Invitation }) {
  const [problem, setProblem] = useState<string | null>(null), [pending, start] = useTransition();
  const Icon = ICON[i.kind], game = i.format ? `${formatLabel(i.format as Format)}, ${i.minutes} minutes` : "";
  return (
    <li className="flex items-start gap-3 rounded-2xl border border-gold/50 bg-card/95 p-3 text-sm shadow-xl backdrop-blur motion-safe:animate-in motion-safe:slide-in-from-bottom-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold"><Icon className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="break-words">
          <span className="font-semibold">{i.host}</span>{" "}
          {i.kind === "live" ? <>invites you to a live match ({game}{i.league && `, ${i.league}`}).</> : i.kind === "crew" ? <>wants you in the same team ({game}).</> : <>invites you to the league <span className="font-semibold">{i.league}</span>.</>}
        </p>
        {problem && <p role="alert" className="mt-1 text-xs text-destructive">{problem}</p>}
        <div className="mt-2 flex gap-2">
          {i.kind === "league" ? (
            <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await joinLeague(i.target); setProblem(r?.message ?? null); void lookForNews(); })}>{pending ? "One moment…" : "Join"}</Button>
          ) : (
            <Link href={i.kind === "live" ? `/matches/live/${i.target}` : `/career/friends/${i.target}`} className={buttonVariants({ size: "sm" })}>Open</Link>
          )}
          <Button size="sm" variant="ghost" onClick={() => void turnDown(i)}><X className="size-3.5" /> No, thanks</Button>
        </div>
      </div>
    </li>
  );
}
