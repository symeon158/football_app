import { ArrowLeft, Radio } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EmptyState, Panel } from "@/components/dashboard/panel";
import { JoinLive } from "@/components/live/live-forms";
import { LiveRoom } from "@/components/live/live-room";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getLiveInvitation, getLiveRoom } from "@/lib/data/live";
import { getViewer } from "@/lib/data/viewer";
import { publicEnv } from "@/lib/env";
import { PITCHES } from "@/lib/match3d/pitch";
import { uuidSchema } from "@/lib/validation/collection";
import { formatLabel } from "@/lib/validation/league";

export const metadata: Metadata = { title: "Live match" };

export default function LiveRoomPage({ params, searchParams }: PageProps<"/matches/live/[id]">) {
  return (
    <div className="space-y-4">
      <Link href="/matches/live" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Play live
      </Link>
      <Suspense fallback={<Skeleton className="mx-auto h-72 w-full max-w-2xl rounded-2xl" />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** With a local database a test can choose the way the match goes: "?only=relay". */
const local = () => /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(publicEnv().NEXT_PUBLIC_SUPABASE_URL);

async function Content({ params, searchParams }: PageProps<"/matches/live/[id]">) {
  const viewer = await getViewer(), { id } = await params, { only } = await searchParams;
  if (!uuidSchema.safeParse(id).success) notFound();
  const room = await getLiveRoom(id, viewer.userId);
  if (room) return <LiveRoom key={id} data={room} only={local() && (only === "relay" || only === "direct") ? only : undefined} />;
  const invitation = await getLiveInvitation(id);
  if (!invitation) {
    return (
      <EmptyState
        icon={<Radio className="size-5" />} title="This invitation isn't open any more" body="Somebody else has accepted it, it was taken back, or it is older than two hours."
        action={<Link href="/matches/live" className={buttonVariants()}>Invite a friend yourself</Link>}
      />
    );
  }
  return (
    <Panel title="Live match" className="mx-auto max-w-2xl">
      <h1 className="text-xl font-bold">{invitation.host} invites you</h1>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">
        {formatLabel(invitation.format)}, {invitation.minutes} minutes{invitation.league ? `, by the rules of ${invitation.league}` : ""}. {invitation.format === "11v11" ? "You play with your saved team" : `The best ${PITCHES[invitation.format].men} of your saved team play`}, and both of you move your players yourselves.
      </p>
      <JoinLive room={id} />
    </Panel>
  );
}
