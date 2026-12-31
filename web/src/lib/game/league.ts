import type { Fixture } from "@/lib/play/record";
import type { LeagueRules } from "@/lib/validation/league";

/** A match between two members of a league: it carries the rules it is played with. */
export type LeagueFixture = Fixture & { rules: LeagueRules };

/**
 * Copies the league's rules into a match at kick-off. From then on the match has nothing to do with
 * the league any more: whatever happens to the league's rules, it is replayed with these.
 *
 * `halfMinutes` reaches the match through `minutes`; offside, golden goal and "first to" through `laws`.
 * The format can only have the value the match is played with anyway (`notPlayable`).
 * `homePitch` is stored and shown, but has NO effect on physics yet: grass and street play the same.
 */
export const withRules = (fixture: Fixture, rules: LeagueRules): LeagueFixture => ({
  ...fixture, minutes: rules.halfMinutes * 2, laws: { offside: rules.offside, golden: rules.goldenGoal, first: rules.firstTo }, rules: { ...rules },
});

/** The rules a stored match was played with; null for a match outside a league. */
export const rulesOf = (fixture: Fixture | LeagueFixture | null): LeagueRules | null => (fixture && "rules" in fixture ? fixture.rules : null);
