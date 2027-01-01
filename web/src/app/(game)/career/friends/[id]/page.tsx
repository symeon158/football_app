import { ArrowLeft, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { JoinCrew } from "@/components/crew/crew-forms";
import { CrewRoom } from "@/components/crew/crew-room";
import { EmptyState, Panel } from "@/components/dashboard/panel";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getCareer } from "@/lib/data/career";
import { getCrew, getCrewInvitation } from "@/lib/data/crew";
import { getViewer } from "@/lib/data/viewer";
import { publicEnv } from "@/lib/env";
import { uuidSchema } from "@/lib/validation/collection";
import { formatLabel } from "@/lib/validation/league";

export const metadata: Metadata = { title: "Friends in one team" };

export default function CrewPage({ params, searchParams }: PageProps<"/career/friends/[id]">) {
  return (
    <div className="space-y-4">
      <Link href="/career/friends" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Play with friends
      </Link>
      <Suspense fallback={<Skeleton className="mx-auto h-72 w-full max-w-2xl rounded-2xl" />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** With a local database a test can choose the way the match goes: "?only=relay". */
const local = () => /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(publicEnv().NEXT_PUBLIC_SUPABASE_URL);

async function Content({ params, searchParams }: PageProps<"/career/friends/[id]">) {
  const viewer = await getViewer(), { id } = await params, { only } = await searchParams;
  if (!uuidSchema.safeParse(id).success) notFound();
  const crew = await getCrew(id, viewer.userId);
  if (crew) return <CrewRoom key={id} data={crew} only={local() && (only === "relay" || only === "direct") ? only : undefined} />;
  const invitation = await getCrewInvitation(id);
  if (!invitation) {
    return <EmptyState icon={<Users className="size-5" />} title="This invitation isn't open any more" body="The room has been closed, or it is older than a day." action={<Link href="/career/friends" className={buttonVariants()}>Invite friends yourself</Link>} />;
  }
  const { host, format, minutes, difficulty, free } = invitation, career = await getCareer(viewer.username);
  return (
    <Panel title="Friends in one team" className="mx-auto max-w-2xl">
      <h1 className="text-xl font-bold">{host} wants you in the team</h1>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">{formatLabel(format)}, {minutes} minutes, against the computer ({difficulty}). You play in {host}&apos;s team, only as your own player.</p>
      {free <= 0 ? (
        <p role="status" className="text-sm font-semibold">This team is full already. Ask {host} to open a bigger match.</p>
      ) : career ? (
        <JoinCrew crew={id} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm">You don&apos;t have a player yet. Make one, then open this link or type the code again.</p>
          <Link href="/career" className={buttonVariants()}>Make a player</Link>
        </div>
      )}
    </Panel>
  );
}
