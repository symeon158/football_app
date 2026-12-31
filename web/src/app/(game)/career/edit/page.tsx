import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { PlayerMaker, Retire } from "@/components/career/player-maker";
import { Skeleton } from "@/components/ui/skeleton";
import { getCareer } from "@/lib/data/career";
import { getSquads } from "@/lib/data/team";
import { getViewer } from "@/lib/data/viewer";

export const metadata: Metadata = { title: "Change your player" };

export default function EditPlayerPage() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <header>
        <Link href="/career" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Career</Link>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Change your player</h1>
      </header>
      <Suspense fallback={<Skeleton className="h-[40rem] rounded-3xl" />}>
        <EditContent />
      </Suspense>
    </div>
  );
}

async function EditContent() {
  const viewer = await getViewer();
  const [career, squads] = await Promise.all([getCareer(viewer.username), getSquads(viewer.userId)]);
  if (!career) redirect("/career");
  const { name, number, position, foot, look } = career;
  return (
    <>
      <PlayerMaker club={(squads.find((s) => s.isActive) ?? squads[0])?.name ?? viewer.username} player={{ name, number, position, foot, look }} />
      <Retire name={name} />
    </>
  );
}
