import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Panel } from "@/components/dashboard/panel";
import { Invitations, OpenLiveForm } from "@/components/live/live-forms";
import { getViewer } from "@/lib/data/viewer";

export const metadata: Metadata = { title: "Play live" };

export default function LivePage() {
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
      <Suspense>
        <Mine />
      </Suspense>
      <Panel title="Invite a friend" className="max-w-2xl">
        <OpenLiveForm />
        <p className="mt-4 text-xs text-muted-foreground">
          You get a link to send. Your friend needs an account and a full team. At full time both of you get coins and XP, and the match goes into your records. If somebody leaves before the end, it doesn&apos;t count.
        </p>
      </Panel>
    </div>
  );
}

async function Mine() {
  const viewer = await getViewer();
  return <Invitations userId={viewer.userId} />;
}
