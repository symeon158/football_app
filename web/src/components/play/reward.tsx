"use client";

import { Loader2 } from "lucide-react";

import { Rating } from "@/components/career/rating";
import { Coins } from "@/components/game/coins";
import { Button } from "@/components/ui/button";
import type { CareerGain, Settled } from "@/lib/data/settled";
import { cn } from "@/lib/utils";

/** What a match that counts has brought, or what is still in the way. */
export function Reward({ settled, busy, onRetry }: { settled: Settled | null; busy: boolean; onRetry: () => void }) {
  const box = "flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-xl border px-3 py-2 text-center";
  if (!settled) {
    return (
      <p role="status" className={cn(box, "border-white/15 text-sm text-white/80")}>
        <Loader2 className="size-4 motion-safe:animate-spin" /> {busy ? "The server is busy. One moment…" : "The result is being checked…"}
      </p>
    );
  }
  if (!settled.ok) {
    const again = "again" in settled && settled.again;
    return (
      <div role="alert" className={cn(box, "border-gold/50 bg-gold/10 text-sm")}>
        <p>{settled.message}</p>
        <Button size="sm" variant="outline" onClick={() => (again ? window.location.reload() : onRetry())}>{again ? "Play it again" : "Try again"}</Button>
      </div>
    );
  }
  return (
    <>
      {settled.career && <Progress did={settled.career} />}
      <div role="status" className={cn(box, "border-gold/40 bg-gold/10 text-lg font-bold")}>
        {settled.rewarded ? (
          <>
            <Coins amount={settled.coins} className="text-gold" />
            <span className="text-primary">+{settled.xp} XP</span>
            {settled.level && <span className="rounded-full bg-gold px-3 py-0.5 text-sm font-black text-black">Level up! Now level {settled.level}</span>}
          </>
        ) : (
          <p className="text-sm font-normal text-white/80">Saved. No coins this time: today&apos;s paid matches are used up.</p>
        )}
      </div>
    </>
  );
}

/** What the match has brought the user's own player. */
function Progress({ did }: { did: CareerGain }) {
  const facts = [did.motm && "Man of the match", did.goals > 0 && `${did.goals} ${did.goals === 1 ? "goal" : "goals"}`, did.assists > 0 && `${did.assists} ${did.assists === 1 ? "assist" : "assists"}`].filter(Boolean);
  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left">
      <Rating value={did.rating} className="h-11 w-14 text-2xl" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{did.name}</span>
        <span className="block text-xs text-white/70">{facts.length ? facts.join(" · ") : "Your mark for this match"}</span>
      </span>
      <span className="text-right text-xs">
        <span className="block text-base font-bold text-gold">+{did.xp} career XP</span>
        {did.points > 0 ? <span className="font-semibold text-primary">+{did.points} skill {did.points === 1 ? "point" : "points"}!</span> : did.left > 0 && <span className="text-white/70">{did.left} skill {did.left === 1 ? "point" : "points"} to spend</span>}
      </span>
    </div>
  );
}
