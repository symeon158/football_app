"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { liveOutcome, reportLive, type LiveReport, type Outcome } from "@/app/(game)/matches/live/actions";
import { Coins } from "@/components/game/coins";

/** The other device reports at the same moment; ask again soon, and later less often (milliseconds). */
const SOON = 1500, LATER = 6000, HURRY = 20_000;
const TROUBLE: Outcome = { state: "error", message: "No connection to the server. Trying again…", retry: true };

/** Full time: tells the server what my user pressed, and waits until the other one has done so too. */
export function useOutcome(report: (() => LiveReport) | null): Outcome | null {
  const [now, setNow] = useState<Outcome | null>(null);
  const router = useRouter(), made = useRef(report), due = report !== null;
  useEffect(() => {
    made.current = report;
  });
  useEffect(() => {
    if (!due) return;
    // (What was pressed is written down once, at full time.)
    const mine = made.current!(), began = Date.now();
    let gone = false, told = false, timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const r = await (told ? liveOutcome(mine.match) : reportLive(mine)).catch(() => TROUBLE);
      if (r.state !== "error") told = true;
      if (gone) return;
      setNow(r);
      if (r.state === "waiting" || (r.state === "error" && r.retry)) timer = setTimeout(ask, Date.now() - began < HURRY ? SOON : LATER);
      else if (r.state === "settled") router.refresh(); // (the coins at the top)
    };
    void ask();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [due, router]);
  return now;
}

/** What the match has brought, on the panel at full time. */
export function LiveResult({ outcome, other }: { outcome: Outcome | null; other: string }) {
  if (!outcome || outcome.state === "waiting") {
    return (
      <p role="status" className="flex items-center justify-center gap-2 text-sm text-white/80">
        <Loader2 className="size-4 motion-safe:animate-spin" /> {outcome ? `Waiting for ${other}'s device to confirm the result…` : "Checking the result…"}
      </p>
    );
  }
  if (outcome.state !== "settled") return <p role="alert" className="text-center text-sm text-white/90">{outcome.message}</p>;
  const { coins, xp, rewarded, level, league } = outcome;
  return (
    <div role="status" className="space-y-1 text-center">
      {rewarded ? (
        <p className="flex flex-wrap items-center justify-center gap-3 text-lg font-bold">
          <Coins amount={coins} className="text-gold" /> <span className="text-primary">+{xp} XP</span>
          {level && <span className="rounded-full bg-gold px-3 py-0.5 text-sm font-black text-black">Level up! Now level {level}</span>}
        </p>
      ) : (
        <p className="text-sm text-white/80">Saved. No coins this time: today&apos;s paid matches are used up.</p>
      )}
      {league && <p className="text-xs text-white/80">{league.counts ? `This result counts in ${league.name}.` : `An extra match: this home match was already played in ${league.name}.`}</p>}
    </div>
  );
}
