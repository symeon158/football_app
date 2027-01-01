import { ChevronRight, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, Panel } from "@/components/dashboard/panel";
import { CreateLeagueForm, JoinLeagueForm } from "@/components/league/league-forms";
import { NewsCount } from "@/components/shell/news";
import { Skeleton } from "@/components/ui/skeleton";
import { getLeagues } from "@/lib/data/leagues";
import { getViewer } from "@/lib/data/viewer";
import { formatLabel } from "@/lib/validation/league";

export const metadata: Metadata = { title: "Leagues" };

export default function LeaguesPage() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Leagues</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your friends, your rules</h1>
        <p className="mt-1 text-sm text-muted-foreground">Everyone in a league plays by the same house rules, and has a chat with the others.</p>
      </header>
      <Suspense fallback={<Skeleton className="h-[36rem] rounded-2xl" />}>
        <LeaguesContent />
      </Suspense>
    </div>
  );
}

async function LeaguesContent() {
  const viewer = await getViewer();
  const { leagues, limits } = await getLeagues();
  // Next keeps this page while another one is open: with a new league (a new key) the forms are empty again.
  const owned = leagues.filter((l) => l.ownerId === viewer.userId).length;
  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
      <div className="space-y-4 sm:space-y-6">
        <Panel title="Your leagues">
          {leagues.length === 0 ? (
            <EmptyState icon={<Trophy className="size-5" />} title="No leagues yet" body="Create one, or join a friend's with its invitation code." />
          ) : (
            <ul className="divide-y">
              {leagues.map((l) => (
                <li key={l.id}>
                  <Link href={`/leagues/${l.id}${l.unread ? "#chat" : ""}`} className="flex items-center gap-3 py-2.5 text-sm hover:text-primary">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{l.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {l.members} of {limits.members} members · {formatLabel(l.rules.format)} · 2 × {l.rules.halfMinutes} min
                      </span>
                    </span>
                    <NewsCount n={l.unread} label={l.unread === 1 ? "new message" : "new messages"} />
                    <ChevronRight className="size-4 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Join a league">
          <JoinLeagueForm key={leagues.length} />
        </Panel>
      </div>
      <Panel title="Create a league">
        {owned >= limits.owned_per_manager ? (
          <p className="text-sm text-muted-foreground">You own {owned} leagues, which is the most one manager can have.</p>
        ) : (
          <CreateLeagueForm key={leagues.length} />
        )}
      </Panel>
    </div>
  );
}
