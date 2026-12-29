/**
 * The table of a league. Everyone plays everyone twice, once at home and once away, and only the
 * first match of each such pairing counts (public.league_results picks it). So the table shows who
 * plays best, not who plays most.
 */
export type LeagueResult = {
  homeId: string;
  awayId: string;
  /** Null while the match is still being played. */
  score: { home: number; away: number } | null;
  playedAt: string | null;
  /** Only when the viewer may open the match. */
  matchId: string | null;
};

export type TableRow = {
  userId: string;
  /** Equal on points, goal difference and goals scored = the same place. */
  rank: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
};

const difference = (r: TableRow) => r.goalsFor - r.goalsAgainst;
const compare = (a: TableRow, b: TableRow) => b.points - a.points || difference(b) - difference(a) || b.goalsFor - a.goalsFor;

/** Every member has a row, also before the first match. Equal rows keep the order of `members`. */
export function leagueTable(members: string[], results: LeagueResult[]): TableRow[] {
  const rows = new Map(members.map((userId): [string, TableRow] => [userId, { userId, rank: 1, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 }]));
  for (const { homeId, awayId, score } of results) {
    const home = rows.get(homeId), away = rows.get(awayId);
    if (!score || !home || !away) continue;
    for (const [row, scored, conceded] of [[home, score.home, score.away], [away, score.away, score.home]] as const) {
      row.played++;
      row.goalsFor += scored;
      row.goalsAgainst += conceded;
      if (scored > conceded) row.won++;
      else if (scored === conceded) row.drawn++;
      else row.lost++;
      row.points = row.won * 3 + row.drawn;
    }
  }
  const table = [...rows.values()].sort(compare);
  table.forEach((row, i) => (row.rank = i > 0 && compare(table[i - 1], row) === 0 ? table[i - 1].rank : i + 1));
  return table;
}

/** How many matches count in a league of this size, how many of them are played, and who has won once all are. */
export function leagueProgress(table: TableRow[]) {
  const total = table.length * (table.length - 1);
  const played = table.reduce((sum, r) => sum + r.played, 0) / 2;
  return { total, played, winners: total > 0 && played === total ? table.filter((r) => r.rank === 1).map((r) => r.userId) : [] };
}
