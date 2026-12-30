import { Trophy } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import type { League } from "@/lib/data/leagues";
import { leagueProgress, leagueTable, type LeagueResult } from "@/lib/game/league-table";
import { cn } from "@/lib/utils";

const names = (league: League) => new Map(league.members.map((m) => [m.userId, m.username]));
const list = new Intl.ListFormat("en-GB");

/** The table. The narrowest phones see played, goal difference and points; wider screens everything. */
export function Standings({ league, viewerId }: { league: League; viewerId: string }) {
  const table = leagueTable(league.members.map((m) => m.userId), league.results);
  const { total, played, winners } = leagueProgress(table), name = names(league);
  const wide = "hidden sm:table-cell";
  return (
    <>
      {winners.length > 0 && (
        <p className="mb-4 flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm">
          <Trophy className="size-5 shrink-0 text-gold" />
          <span><span className="font-bold">{list.format(winners.map((id) => name.get(id)!))}</span> {winners.length === 1 ? "wins" : "share"} the league. All matches are played.</span>
        </p>
      )}
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b text-xs text-muted-foreground [&>th]:px-1.5 [&>th]:pb-2 [&>th]:font-medium">
            <Head short="#" long="Place" />
            <th scope="col" className="w-full text-left">Manager</th>
            <Head short="P" long="Played" />
            <Head short="W" long="Won" className={wide} />
            <Head short="D" long="Drawn" className={wide} />
            <Head short="L" long="Lost" className={wide} />
            <Head short="Goals" long="Goals for and against" className={wide} />
            <Head short="+/−" long="Goal difference" className="whitespace-nowrap" />
            <Head short="Pts" long="Points" />
          </tr>
        </thead>
        <tbody>
          {table.map((r) => {
            const diff = r.goalsFor - r.goalsAgainst, me = r.userId === viewerId;
            return (
              <tr key={r.userId} className={cn("border-b text-center last:border-b-0 [&>td]:px-1.5 [&>td]:py-2.5", me && "bg-primary/10")}>
                <td className={cn("font-black", r.rank === 1 && played > 0 ? "text-gold" : "text-muted-foreground")}>{r.rank}</td>
                <th scope="row" className="max-w-0 truncate px-1.5 py-2.5 text-left font-semibold">
                  <Link href={`/managers/${encodeURIComponent(name.get(r.userId)!)}`} className="hover:text-primary">{name.get(r.userId)}</Link>
                  {me && <span className="ml-1.5 text-[10px] font-semibold uppercase text-primary">you</span>}
                </th>
                <td>{r.played}</td>
                <td className={wide}>{r.won}</td>
                <td className={wide}>{r.drawn}</td>
                <td className={wide}>{r.lost}</td>
                <td className={cn(wide, "whitespace-nowrap")}>{r.goalsFor}:{r.goalsAgainst}</td>
                <td>{diff > 0 ? `+${diff}` : diff < 0 ? `−${-diff}` : 0}</td>
                <td className="font-bold">{r.points}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted-foreground">
        {total === 0 ? "The table starts when a friend joins." : `${played} of ${total} matches played.`} Everyone plays everyone twice, once at home and once away.
        Only the first match counts each time, also when it is played live (then it is the home match of the one who invites); you can play more just for fun. A win gives 3 points, a draw 1.
      </p>
    </>
  );
}

function Head({ short, long, className }: { short: string; long: string; className?: string }) {
  return (
    <th scope="col" className={className}>
      <abbr title={long} aria-label={long} className="no-underline">{short}</abbr>
    </th>
  );
}

const SHOWN = 8;

/** Everybody's results that count, the latest first. */
export function Results({ league }: { league: League }) {
  const done = league.results.filter((r) => r.score), name = names(league);
  if (done.length === 0) return <p className="text-sm text-muted-foreground">No results yet. The first match you play shows up here for everyone.</p>;
  const rows = (some: LeagueResult[]) => (
    <ul className="divide-y text-sm">
      {some.map((r) => {
        const line = (
          <>
            <Side won={r.score!.home > r.score!.away} className="text-right">{name.get(r.homeId)}</Side>
            <span className="shrink-0 rounded-md bg-muted/60 px-2 py-0.5 font-bold tabular-nums">{r.score!.home}–{r.score!.away}</span>
            <Side won={r.score!.away > r.score!.home}>{name.get(r.awayId)}</Side>
          </>
        );
        return (
          <li key={`${r.homeId} ${r.awayId}`}>
            {r.matchId ? <Link href={`/matches/${r.matchId}`} className="flex items-center gap-3 py-2 hover:text-primary">{line}</Link> : <div className="flex items-center gap-3 py-2">{line}</div>}
          </li>
        );
      })}
    </ul>
  );
  return (
    <>
      {rows(done.slice(0, SHOWN))}
      {done.length > SHOWN && (
        <details className="mt-2 border-t pt-2">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">{done.length - SHOWN} more</summary>
          {rows(done.slice(SHOWN))}
        </details>
      )}
    </>
  );
}

const Side = ({ won, className, children }: { won: boolean; className?: string; children: ReactNode }) => (
  <span className={cn("min-w-0 flex-1 truncate", won && "font-semibold", className)}>{children}</span>
);

/** The viewer's two matches against one member, and the way to the next one. */
export function Pairing({ league, viewerId, opponent }: { league: League; viewerId: string; opponent: { userId: string; username: string } }) {
  const home = league.results.find((r) => r.homeId === viewerId && r.awayId === opponent.userId);
  const away = league.results.find((r) => r.homeId === opponent.userId && r.awayId === viewerId);
  // Always seen from the viewer's side: their own goals first.
  const say = (r: LeagueResult | undefined, mine: "home" | "away") => (!r ? "not played" : !r.score ? "not finished" : `${r.score[mine]}–${r.score[mine === "home" ? "away" : "home"]}`);
  const unfinished = home && !home.score ? home.matchId : null;
  const label = unfinished ? "Finish" : home ? "Play again" : "Play";
  return (
    <>
      <span className="text-xs tabular-nums text-muted-foreground">Home {say(home, "home")} · Away {say(away, "away")}</span>
      <Link
        href={unfinished ? `/matches/${unfinished}` : `/matches/challenge/${encodeURIComponent(opponent.username)}?league=${league.id}`}
        aria-label={`${label} ${opponent.username}`}
        className={cn(buttonVariants({ size: "sm", variant: home?.score ? "ghost" : "default" }), "ml-auto")}
      >
        {label}
      </Link>
    </>
  );
}
