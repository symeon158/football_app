"use client";

import { Radio } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";

import { joinLive, openLive, type LiveResult } from "@/app/(game)/matches/live/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { FORMATS, type Format } from "@/lib/match3d/pitch";
import { LENGTHS } from "@/lib/play/team";
import { createClient } from "@/lib/supabase/client";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { formatLabel } from "@/lib/validation/league";

const optionClass = "flex cursor-pointer items-center justify-center rounded-xl border p-3 text-sm font-medium transition has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";

const Problem = ({ r }: { r: LiveResult | null }) => (r && !r.ok ? <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{r.message}</p> : null);

export function OpenLiveForm() {
  const [minutes, setMinutes] = useState<number>(LENGTHS[1]);
  const [format, setFormat] = useState<Format>("11v11");
  const [r, setR] = useState<LiveResult | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  return (
    <form onSubmit={(e) => { e.preventDefault(); start(async () => setR(await openLive({ minutes, format }))); }} className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Players</legend>
        <div className="grid grid-cols-3 gap-2">
          {FORMATS.map((f) => (
            <label key={f} className={optionClass}>
              <input type="radio" name="format" value={f} checked={format === f} onChange={() => setFormat(f)} className="sr-only" />
              {formatLabel(f)}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Length</legend>
        <div className="grid grid-cols-3 gap-2">
          {LENGTHS.map((m) => (
            <label key={m} className={optionClass}>
              <input type="radio" name="minutes" value={m} checked={minutes === m} onChange={() => setMinutes(m)} className="sr-only" />
              {m} min
            </label>
          ))}
        </div>
      </fieldset>
      <Problem r={r} />
      <Button type="submit" size="lg" className="w-full" disabled={pending || !hydrated}>{pending ? "One moment…" : "Invite a friend"}</Button>
    </form>
  );
}

export function JoinLive({ room }: { room: string }) {
  const [r, setR] = useState<LiveResult | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  return (
    <div className="space-y-3">
      <Problem r={r} />
      <Button size="lg" className="w-full" disabled={pending || !hydrated} onClick={() => start(async () => setR(await joinLive(room)))}>{pending ? "One moment…" : "Accept and play"}</Button>
    </div>
  );
}

/** On the league page: a live match against this member, by the league's rules. */
export function LiveAgainst({ league, opponent }: { league: string; opponent: { userId: string; username: string } }) {
  const [r, setR] = useState<LiveResult | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  return (
    <>
      <Button size="sm" variant="outline" className="gap-1.5" disabled={pending || !hydrated} aria-label={`Play ${opponent.username} live`} onClick={() => start(async () => setR(await openLive({ league, invited: opponent.userId })))}>
        <Radio className="size-3.5" /> Live
      </Button>
      {r && !r.ok && <span role="alert" className="text-xs text-destructive">{r.message}</span>}
    </>
  );
}

type Invitation = { id: string; host: string; minutes: number; format: Format };
const LOOK = 15_000;

/** Invitations meant for me. Looks again now and then, as long as somebody looks at the page. */
export function Invitations({ userId }: { userId: string }) {
  const [list, setList] = useState<Invitation[]>([]);
  useEffect(() => {
    let gone = false;
    const look = async () => {
      if (document.hidden) return;
      const { data } = await createClient()
        .from("live_rooms")
        .select("id, minutes, format, host:profiles!live_rooms_host_id_fkey(username)")
        .eq("invited_id", userId).is("guest_id", null).is("closed_at", null)
        .gt("created_at", new Date(Date.now() - 2 * 3600_000).toISOString())
        .order("created_at", { ascending: false }).limit(5);
      if (!gone && data) setList(data.map((r) => ({ id: r.id, minutes: r.minutes, format: r.format as Format, host: r.host?.username ?? "A manager" })));
    };
    void look();
    const timer = setInterval(look, LOOK), back = () => void look();
    document.addEventListener("visibilitychange", back);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [userId]);
  if (list.length === 0) return null;
  return (
    <ul aria-label="Invitations" className="space-y-2">
      {list.map((i) => (
        <li key={i.id} className="flex items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm">
          <span className="min-w-0"><span className="font-semibold">{i.host}</span> invites you to a live match ({formatLabel(i.format)}, {i.minutes} minutes).</span>
          <Link href={`/matches/live/${i.id}`} className={cn(buttonVariants({ size: "sm" }), "shrink-0")}>Open</Link>
        </li>
      ))}
    </ul>
  );
}
