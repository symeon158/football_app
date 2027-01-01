"use client";

import { Radio } from "lucide-react";
import { useState, useTransition } from "react";

import { joinLive, openLive, type LiveResult } from "@/app/(game)/matches/live/actions";
import { Button } from "@/components/ui/button";
import { FORMATS, type Format } from "@/lib/match3d/pitch";
import { LENGTHS } from "@/lib/play/team";
import { useHydrated } from "@/lib/use-hydrated";
import { formatLabel } from "@/lib/validation/league";

const optionClass = "flex cursor-pointer items-center justify-center rounded-xl border p-3 text-sm font-medium transition has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";

const Problem = ({ r }: { r: LiveResult | null }) => (r && !r.ok ? <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{r.message}</p> : null);

/** For one of the friends, who sees the invitation in the game, or for whoever gets the link. `chosen`: a friend's name, to begin with. */
export function OpenLiveForm({ friends, chosen }: { friends: { userId: string; username: string }[]; chosen?: string }) {
  const [who, setWho] = useState(() => friends.find((f) => f.username === chosen)?.userId ?? "");
  const [minutes, setMinutes] = useState<number>(LENGTHS[1]);
  const [format, setFormat] = useState<Format>("11v11");
  const [r, setR] = useState<LiveResult | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  return (
    <form onSubmit={(e) => { e.preventDefault(); start(async () => setR(await openLive({ minutes, format, friend: who || undefined }))); }} className="space-y-4">
      {friends.length > 0 && (
        <div>
          <label htmlFor="live-who" className="mb-2 block text-sm font-semibold">Against</label>
          <select id="live-who" value={who} onChange={(e) => setWho(e.target.value)} className="h-11 w-full rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm">
            <option value="">Whoever gets the link</option>
            {friends.map((f) => <option key={f.userId} value={f.userId}>{f.username}</option>)}
          </select>
        </div>
      )}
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
      <Button type="submit" size="lg" className="w-full" disabled={pending || !hydrated}>{pending ? "One moment…" : who ? `Invite ${friends.find((f) => f.userId === who)?.username}` : "Invite a friend"}</Button>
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
