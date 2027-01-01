import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Panel } from "@/components/dashboard/panel";
import { OpenLiveForm } from "@/components/live/live-forms";
import { Skeleton } from "@/components/ui/skeleton";
import { getFriends } from "@/lib/data/friends";
import { getViewer } from "@/lib/data/viewer";

export const metadata: Metadata = { title: "Play live" };

export default function LivePage({ searchParams }: PageProps<"/matches/live">) {
  return (
    <div className="space-y-4 sm:space-y-6">
      <Link href="/matches" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Match Centre
      </Link>
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Play live</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">You against a friend</h1>
        <p className="mt-1 text-sm text-muted-foreground">Both at the same time, each on their own device, each with their own team.</p>
      </header>
      <Panel title="Invite a friend" className="max-w-2xl">
        <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
          <Form searchParams={searchParams} />
        </Suspense>
        <p className="mt-4 text-xs text-muted-foreground">
          A friend you choose by name sees the invitation in the game; anybody else gets a link from you. They needs an account and a full team. At full time both of you get coins and XP, and the match goes into your records. If somebody leaves before the end, it doesn&apos;t count.
        </p>
      </Panel>
    </div>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/matches/live">, "searchParams">) {
  await getViewer();
  const { friend } = await searchParams, friends = await getFriends();
  const chosen = typeof friend === "string" ? friend : undefined;
  return <OpenLiveForm key={chosen} friends={friends.map(({ userId, username }) => ({ userId, username }))} chosen={chosen} />;
}
