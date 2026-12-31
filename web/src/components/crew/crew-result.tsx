"use client";

import { Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { crewOutcome, reportCrew, type CrewOutcome, type CrewReport } from "@/app/(game)/career/friends/actions";
import { Rating } from "@/components/career/rating";
import { Reward } from "@/components/play/reward";
import type { Report } from "@/lib/play/record";
import { deedsOf } from "@/lib/play/record";

/** Asked again soon, and later less often (milliseconds). */
const SOON = 1500, LATER = 6000, HURRY = 20_000;
/** The host's device hands in the result. If nothing has come by then, somebody else's does. */
const PATIENCE = 8000;
const TROUBLE: CrewOutcome = { state: "error", message: "No connection to the server. Trying again…", retry: true };

/** Full time: the host tells the server what everybody pressed, and each device hears what its user gets for it. */
export function useCrewOutcome(report: (() => CrewReport) | null, host: boolean): CrewOutcome | null {
  const [now, setNow] = useState<CrewOutcome | null>(null);
  const router = useRouter(), made = useRef(report), due = report !== null;
  useEffect(() => {
    made.current = report;
  });
  useEffect(() => {
    if (!due) return;
    const mine = made.current!(), began = Date.now();
    let gone = false, timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const passed = Date.now() - began, r = await (host || passed > PATIENCE ? reportCrew(mine) : crewOutcome(mine.match)).catch(() => TROUBLE);
      if (gone) return void (r.state === "settled" && router.refresh());
      setNow(r);
      if (r.state === "waiting" || (r.state === "error" && r.retry)) timer = setTimeout(ask, passed < HURRY ? SOON : LATER);
      else if (r.state === "settled") router.refresh(); // (the coins at the top)
    };
    void ask();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [due, host, router]);
  return now;
}

/** What the match has brought me. */
export function CrewReward({ outcome }: { outcome: CrewOutcome | null }) {
  if (outcome?.state === "missed") return <p role="status" className="text-center text-sm text-white/80">You were away for most of this match, so it isn&apos;t in your career.</p>;
  if (outcome?.state === "error") return <p role="alert" className="text-center text-sm text-white/90">{outcome.message}</p>;
  return <Reward settled={outcome?.state === "settled" ? outcome.settled : null} busy={false} onRetry={() => {}} />;
}

/** How everybody has played. */
export function Marks({ report, places, me }: { report: Report; places: readonly number[]; me: number }) {
  return (
    <ul aria-label="Marks" className="grid gap-1.5 @lg:grid-cols-2">
      {places.map((place, i) => {
        const { rating, goals, assists, motm } = deedsOf(report, place);
        const facts = [goals > 0 && `${goals} ${goals === 1 ? "goal" : "goals"}`, assists > 0 && `${assists} ${assists === 1 ? "assist" : "assists"}`].filter(Boolean);
        return (
          <li key={place} className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-sm">
            <Rating value={rating} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 truncate font-semibold">{report.ratings[place].name}{i === me && <span className="text-[10px] uppercase text-primary">you</span>}{motm && <Star className="size-3.5 shrink-0 fill-gold text-gold" aria-label="Man of the match" />}</span>
              {facts.length > 0 && <span className="block text-xs text-white/70">{facts.join(" · ")}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
