import { ArrowLeft, Shirt } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState } from "@/components/dashboard/panel";
import { PlayMatch } from "@/components/play/play-match";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getCareer } from "@/lib/data/career";
import { getPlaySetup } from "@/lib/data/play";
import { getViewer } from "@/lib/data/viewer";

export const metadata: Metadata = { title: "Practice match" };

export default function PlayPage({ searchParams }: PageProps<"/matches/play">) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Link href="/matches" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Match Centre
        </Link>
        <h1 className="text-sm font-semibold">Practice <span className="font-normal text-muted-foreground">· you move the players, your goals are the score · no coins</span></h1>
      </div>
      <Suspense fallback={<Skeleton className="aspect-square max-h-[calc(100dvh-9.5rem)] w-full rounded-2xl sm:aspect-video sm:max-h-[calc(100dvh-6.5rem)]" />}>
        <PlayContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function PlayContent({ searchParams }: Pick<PageProps<"/matches/play">, "searchParams">) {
  const viewer = await getViewer();
  const query = await searchParams;
  // `?star=1`: practice for the career, with the user's own player.
  const [setup, star] = await Promise.all([getPlaySetup(viewer.userId, one(query.team)), one(query.star) ? getCareer(viewer.username) : null]);
  if (!setup.ok) {
    return (
      <EmptyState
        icon={<Shirt className="size-5" />}
        title="Your team isn't complete yet"
        body={`Fill all 11 starting places first (${setup.missing} empty). Then you can take them onto the pitch.`}
        action={<Link href="/team" className={buttonVariants()}>Build your team</Link>}
      />
    );
  }
  const minutes = Number(one(query.minutes));
  return <PlayMatch home={setup.home} away={setup.away} seed={setup.seed} ground={setup.ground} star={star ?? undefined} minutes={minutes >= 0.2 && minutes <= 20 ? minutes : 6} />;
}
