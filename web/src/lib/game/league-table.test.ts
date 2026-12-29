import { describe, expect, it } from "vitest";

import { leagueProgress, leagueTable, type LeagueResult } from "./league-table";

const game = (homeId: string, awayId: string, home?: number, away?: number): LeagueResult => ({
  homeId, awayId, score: home === undefined ? null : { home, away: away! }, playedAt: null, matchId: null,
});
const short = (rows: ReturnType<typeof leagueTable>) => rows.map((r) => `${r.rank} ${r.userId} ${r.played} ${r.won}-${r.drawn}-${r.lost} ${r.goalsFor}:${r.goalsAgainst} ${r.points}`);

describe("leagueTable", () => {
  it("gives both sides of a match their points and goals", () => {
    expect(short(leagueTable(["ann", "bob", "cat"], [game("ann", "bob", 0, 2), game("bob", "cat", 1, 1)]))).toEqual([
      "1 bob 2 1-1-0 3:1 4",
      "2 cat 1 0-1-0 1:1 1",
      "3 ann 1 0-0-1 0:2 0",
    ]);
  });

  it("separates equal points by goal difference, then by goals scored", () => {
    const rows = leagueTable(["a", "b", "c", "x", "y", "z"], [game("a", "x", 1, 0), game("b", "y", 3, 0), game("c", "z", 3, 2)]);
    expect(rows.slice(0, 3).map((r) => r.userId)).toEqual(["b", "c", "a"]);
  });

  it("puts equal managers on the same place, and counts on behind them", () => {
    const rows = leagueTable(["a", "b", "c"], [game("a", "c", 2, 0), game("b", "c", 2, 0)]);
    expect(rows.map((r) => [r.userId, r.rank])).toEqual([["a", 1], ["b", 1], ["c", 3]]);
  });

  it("shows everybody before the first match, and leaves out unfinished ones and people who are gone", () => {
    expect(short(leagueTable(["a", "b"], [game("a", "b"), game("a", "gone", 5, 0)]))).toEqual(["1 a 0 0-0-0 0:0 0", "1 b 0 0-0-0 0:0 0"]);
    expect(leagueTable([], [])).toEqual([]);
  });

  it("adds up: every goal is scored by one and conceded by another", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const all = ids.flatMap((h, i) => ids.filter((a) => a !== h).map((a, j) => game(h, a, (i * 3 + j) % 5, (i + j * 2) % 4)));
    const rows = leagueTable(ids, all), sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
    expect(sum((r) => r.goalsFor)).toBe(sum((r) => r.goalsAgainst));
    expect(sum((r) => r.won)).toBe(sum((r) => r.lost));
    expect(rows.every((r) => r.played === 8 && r.won + r.drawn + r.lost === 8)).toBe(true);
  });
});

describe("leagueProgress", () => {
  it("is over when everybody has played everybody at home and away", () => {
    const first = [game("a", "b", 1, 0)], both = [...first, game("b", "a", 0, 0)];
    expect(leagueProgress(leagueTable(["a", "b"], first))).toEqual({ total: 2, played: 1, winners: [] });
    expect(leagueProgress(leagueTable(["a", "b"], both))).toEqual({ total: 2, played: 2, winners: ["a"] });
  });
  it("can have more than one winner, and none with a single member", () => {
    expect(leagueProgress(leagueTable(["a", "b"], [game("a", "b", 1, 0), game("b", "a", 1, 0)])).winners).toEqual(["a", "b"]);
    expect(leagueProgress(leagueTable(["a"], []))).toEqual({ total: 0, played: 0, winners: [] });
  });
});
