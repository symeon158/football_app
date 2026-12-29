import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { TestRoom } from "@/components/live/test-room";
import { Skeleton } from "@/components/ui/skeleton";
import { getPlaySetup } from "@/lib/data/play";
import { getViewer } from "@/lib/data/viewer";
import { publicEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Live match test" };

/** For developers: two browsers in one match. Exists only with the local database, so it can't go live half finished. */
const here = () => /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(publicEnv().NEXT_PUBLIC_SUPABASE_URL);

export default function LiveTestPage({ searchParams }: PageProps<"/matches/live-test">) {
  if (!here()) notFound();
  return (
    <div className="space-y-4">
      <h1 className="text-sm font-semibold">Live match test <span className="font-normal text-muted-foreground">· two devices, one match · nothing is stored</span></h1>
      <Suspense fallback={<Skeleton className="aspect-video w-full rounded-2xl" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Content({ searchParams }: Pick<PageProps<"/matches/live-test">, "searchParams">) {
  const viewer = await getViewer(), query = await searchParams;
  const room = typeof query.room === "string" && /^[a-z0-9-]{4,40}$/.test(query.room) ? query.room : null;
  if (!room) {
    const name = crypto.randomUUID().slice(0, 13);
    return (
      <ul className="space-y-2 rounded-2xl border bg-card/70 p-6 text-sm">
        <li>First device: <Link className="font-semibold text-primary underline" href={`/matches/live-test?room=${name}&host=1`}>/matches/live-test?room={name}&amp;host=1</Link></li>
        <li>Second device: <Link className="font-semibold text-primary underline" href={`/matches/live-test?room=${name}`}>/matches/live-test?room={name}</Link></li>
      </ul>
    );
  }
  const setup = await getPlaySetup(viewer.userId);
  if (!setup.ok) return <p className="rounded-2xl border bg-card/70 p-6 text-sm">Fill all 11 starting places of your team first.</p>;
  const minutes = Number(query.minutes);
  return (
    <TestRoom
      name={room} host={query.host === "1"} team={setup.home} seed={setup.seed} minutes={minutes >= 0.2 && minutes <= 20 ? minutes : 3}
      only={query.only === "relay" || query.only === "direct" ? query.only : undefined}
    />
  );
}
