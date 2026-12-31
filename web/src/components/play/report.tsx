import type { ReactNode } from "react";

import type { Goal, Stats } from "@/lib/play/game";
import { cn } from "@/lib/utils";

/** The panels over a match, and what they say about it. */

export const PANEL = "w-full overflow-y-auto rounded-2xl border border-white/15 p-4 pb-0 text-white shadow-2xl";
/** The buttons of a panel stay in sight, however little room there is for what is above them. */
export const ACTIONS = "sticky bottom-0 -mx-4 flex flex-wrap gap-2 bg-slate-950 px-4 pb-4 pt-2";

/** Who scored for one side, and when. */
export function Scorers({ goals, right }: { goals: Goal[]; right?: boolean }) {
  const names = new Map<string, string[]>();
  for (const g of goals) {
    const who = g.own ? `${g.name} (own goal)` : g.name;
    names.set(who, [...(names.get(who) ?? []), `${g.minute}'${g.penalty ? " pen." : ""}`]);
  }
  return (
    <ul className={cn("min-w-0 space-y-0.5", right && "text-right")}>
      {[...names].map(([who, when]) => (
        <li key={who}>{who} <span className="tabular-nums text-white/60">{when.join(", ")}</span></li>
      ))}
    </ul>
  );
}

/** The match in numbers. */
export function Numbers({ home, away }: { home: Stats; away: Stats }): ReactNode {
  const total = home.ball + away.ball || 1, share = Math.round((home.ball / total) * 100);
  const rate = (s: Stats) => (s.passes ? `${s.found}/${s.passes}` : "0");
  const rows: [string, string | number, string | number][] = [
    ["Ball possession", `${share}%`, `${100 - share}%`],
    ["Shots (on target)", `${home.shots} (${home.onTarget})`, `${away.shots} (${away.onTarget})`],
    ["Passes that arrived", rate(home), rate(away)],
    ["Balls won", home.won, away.won],
    ["Saves", home.saves, away.saves],
    ["Corners", home.corners, away.corners],
    ["Fouls", home.fouls, away.fouls],
    ["Offsides", home.offsides, away.offsides],
    ["Yellow / red cards", `${home.yellow} / ${home.red}`, `${away.yellow} / ${away.red}`],
  ];
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map(([name, a, b]) => (
          <tr key={name} className="border-t border-white/10">
            <td className="w-24 py-0.5 text-right font-semibold tabular-nums">{a}</td>
            <th scope="row" className="py-0.5 text-center text-xs font-normal text-white/70">{name}</th>
            <td className="w-24 py-0.5 font-semibold tabular-nums">{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
