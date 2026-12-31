"use client";

import { Minus, Plus } from "lucide-react";
import { useState, useTransition } from "react";

import { trainPlayer, type CareerResult } from "@/app/(game)/career/actions";
import { Button } from "@/components/ui/button";
import { BEST, costBetween, costOf, overallOf, XP_PER_POINT, type Abilities, type CareerPosition } from "@/lib/game/career";
import { STAT_KEYS, statLabels, type StatKey } from "@/lib/game/player";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

/** What each ability does on the pitch. */
const HINTS: Record<StatKey, string> = {
  pace: "Runs faster, turns quicker", shooting: "Harder and straighter shots", passing: "Passes that arrive",
  dribbling: "Keeps the ball close, takes it down softly", defending: "Wins the ball more often", physicality: "Stronger in duels and in the air",
};

/** The six abilities, and the skill points to make them better. Nothing is spent until it is saved. Give it a new `key` when the player has changed. */
export function Training({ abilities, position, points, xp }: { abilities: Abilities; position: CareerPosition; points: number; xp: number }) {
  const [to, setTo] = useState(abilities);
  const [r, setR] = useState<CareerResult | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  const spent = STAT_KEYS.reduce((sum, k) => sum + costBetween(abilities[k], to[k]), 0), left = points - spent;
  const now = overallOf(position, abilities), then = overallOf(position, to), rest = xp % XP_PER_POINT;
  const change = (k: StatKey, by: 1 | -1) => {
    setTo((t) => ({ ...t, [k]: t[k] + by }));
    setR(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gold/10 px-4 py-3">
        <p aria-live="polite"><span className="text-3xl font-black tabular-nums text-gold">{left}</span> <span className="text-sm font-semibold">skill {left === 1 ? "point" : "points"} to spend</span></p>
        <div className="min-w-32 flex-1 sm:max-w-52">
          <p className="flex justify-between text-[11px] text-muted-foreground"><span>Next point</span><span className="tabular-nums">{rest} / {XP_PER_POINT} career XP</span></p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-gold" style={{ width: `${(100 * rest) / XP_PER_POINT}%` }} /></div>
        </div>
      </div>
      <ul className="space-y-3">
        {statLabels(position).map(({ key, name }) => {
          const value = to[key], gained = value - abilities[key], price = costOf(value + 1), top = value >= BEST;
          return (
            <li key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div>
                <p className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0"><span className="font-semibold">{name}</span> <span className="hidden text-xs text-muted-foreground sm:inline">{HINTS[key]}</span></span>
                  <span className={cn("font-bold tabular-nums", gained > 0 && "text-primary")}>{value}</span>
                </p>
                <div className="relative mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="absolute inset-y-0 left-0 bg-primary transition-[width]" style={{ width: `${value}%` }} />
                  <div className="absolute inset-y-0 left-0 bg-emerald-300/80" style={{ width: `${abilities[key]}%` }} />
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button type="button" variant="outline" size="icon" aria-label={`Less ${name}`} disabled={gained === 0 || pending} onClick={() => change(key, -1)}><Minus className="size-4" /></Button>
                <Button type="button" size="icon" className="w-12 gap-0.5" aria-label={top ? `${name} is at its best` : `More ${name}, for ${price} skill ${price === 1 ? "point" : "points"}`} disabled={top || price > left || pending || !hydrated} onClick={() => change(key, 1)}>
                  <Plus className="size-4" /><span className="text-[11px] tabular-nums">{top ? "max" : price}</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {r?.message && <p role={r.ok ? "status" : "alert"} className={cn("rounded-md px-3 py-2 text-sm", r.ok ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive")}>{r.message}</p>}
      {spent > 0 ? (
        <Button type="button" size="lg" className="w-full" disabled={pending} onClick={() => start(async () => setR(await trainPlayer(to)))}>
          {pending ? "Training…" : `Train for ${spent} ${spent === 1 ? "point" : "points"}${then > now ? `: overall ${now} → ${then}` : ""}`}
        </Button>
      ) : (
        points === 0 && <p className="text-xs text-muted-foreground">Play career matches: goals, assists, won balls and good passes make a good mark, and a good mark brings career XP.</p>
      )}
    </div>
  );
}
