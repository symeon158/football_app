import { ArrowLeft, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CodeForm, OpenCrewForm } from "@/components/crew/crew-forms";
import { EmptyState, Panel } from "@/components/dashboard/panel";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getCareer } from "@/lib/data/career";
import { getMyCrew } from "@/lib/data/crew";
import { getOwnSide } from "@/lib/data/side";
import { getViewer } from "@/lib/data/viewer";
import { cn } from "@/lib/utils";
import { formatLabel } from "@/lib/validation/league";

export const metadata: Metadata = { title: "Play with friends" };

export default function FriendsPage() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <Link href="/career" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Career
      </Link>
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Career</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Friends in one team</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Up to four of you, each on their own device, each as their own player, together against the computer.</p>
      </header>
      <Suspense fallback={<Skeleton className="h-96 max-w-2xl rounded-2xl" />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const viewer = await getViewer();
  const [career, side, open] = await Promise.all([getCareer(viewer.username), getOwnSide(viewer.userId), getMyCrew(viewer.userId)]);
  if (!career) {
    return <EmptyState icon={<Users className="size-5" />} title="You need a player first" body="Make your own footballer. Then come back here and type your friend's code, or open their link." action={<Link href="/career" className={buttonVariants()}>Make a player</Link>} />;
  }
  return (
    <>
      {open && (
        <div className="flex max-w-2xl items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm">
          <span className="min-w-0">{open.mine ? "Your room" : <>The room of <span className="font-semibold">{open.host}</span></>} ({formatLabel(open.format)}) is still open.</span>
          <Link href={`/career/friends/${open.id}`} className={cn(buttonVariants({ size: "sm" }), "shrink-0")}>Open</Link>
        </div>
      )}
      <Panel title="Join with a code" className="max-w-2xl">
        <p className="mb-3 text-sm text-muted-foreground">A friend has opened a room? Type the code they see there.</p>
        <CodeForm />
      </Panel>
      <Panel title="Play in your team" className="max-w-2xl">
        {side.ok ? (
          <>
            <OpenCrewForm />
            <p className="mt-4 text-xs text-muted-foreground">In your room you invite your friends with one tap, or send a link or a short code. They need an account and a career player; the rest of the team is yours. Each of you gets coins, XP and career XP, as in a match of your own.</p>
          </>
        ) : (
          <EmptyState icon={<Users className="size-5" />} title="Your team isn't complete yet" body="You and your friends need team-mates. Fill all 11 starting places first, or join a friend's team with their code." action={<Link href="/team" className={buttonVariants()}>Build your team</Link>} />
        )}
      </Panel>
    </>
  );
}
