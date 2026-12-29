import { z } from "zod";

/**
 * House rules of a league. The forms and the server actions share this file; the database checks
 * the same things once more and has the last word (private.assert_playable_rules).
 */
export const LEAGUE_FORMATS = ["3v3", "5v5", "11v11"] as const;
export const HOME_PITCHES = ["grass", "street"] as const;
export const HALF_MINUTES = { min: 1, max: 10 } as const;
export const FIRST_TO = { min: 0, max: 20 } as const;

/** What a rules object looks like, whether the match can already be played that way or not. */
export const leagueRulesSchema = z.strictObject({
  format: z.enum(LEAGUE_FORMATS, "Choose 3v3, 5v5 or 11v11."),
  /** Real minutes in each half. */
  halfMinutes: z.number().int("Use whole minutes.").min(HALF_MINUTES.min, "A half takes at least 1 minute.").max(HALF_MINUTES.max, "A half takes at most 10 minutes."),
  offside: z.boolean(),
  goldenGoal: z.boolean(),
  /** The match ends when a team has this many goals; 0 = off. */
  firstTo: z.number().int("Use a whole number of goals.").min(FIRST_TO.min, "Use 0 (off) to 20 goals.").max(FIRST_TO.max, "Use 0 (off) to 20 goals."),
  /** Stored and shown only: it has no effect on the match yet. The ball rolls and bounces the same on both. */
  homePitch: z.enum(HOME_PITCHES, "Choose grass or street."),
});
export type LeagueRules = z.infer<typeof leagueRulesSchema>;

export const DEFAULT_RULES: LeagueRules = { format: "11v11", halfMinutes: 3, offside: false, goldenGoal: false, firstTo: 0, homePitch: "grass" };

/**
 * The rules the match (lib/play) can't keep yet. Teams always have eleven players, there is no
 * offside, a match always lasts its full time, and a draw stays a draw. When the match learns one
 * of these, take its line out here and in private.assert_playable_rules.
 */
export function notPlayable(rules: LeagueRules): { rule: keyof LeagueRules; message: string }[] {
  const all: [boolean, keyof LeagueRules, string][] = [
    [rules.format !== "11v11", "format", `${rules.format} can't be played yet: every match is 11 against 11.`],
    [rules.offside, "offside", "Offside can't be played yet: the match has no offside rule."],
    [rules.goldenGoal, "goldenGoal", "A golden goal can't be played yet: there is no extra time."],
    [rules.firstTo !== 0, "firstTo", "“First to” can't be played yet: a match always lasts its full time."],
  ];
  return all.filter(([broken]) => broken).map(([, rule, message]) => ({ rule, message }));
}

/** Rules a league may really have: the right shape, and only what the match can keep. */
export const playableRulesSchema = leagueRulesSchema.superRefine((rules, ctx) => {
  for (const { rule, message } of notPlayable(rules)) ctx.addIssue({ code: "custom", path: [rule], message });
});

/** Must match the CHECK constraint on leagues.name. */
export const leagueNameSchema = z.string().trim().min(3, "Use at least 3 characters.").max(30, "Use at most 30 characters.");

export const createLeagueSchema = z.object({ name: leagueNameSchema, rules: playableRulesSchema });
export const changeRulesSchema = z.object({ leagueId: z.uuid(), rules: playableRulesSchema });

export const formatLabel = (f: LeagueRules["format"]) => f.replace("v", " v ");
export const PITCH_LABELS: Record<LeagueRules["homePitch"], string> = { grass: "Grass", street: "Street" };
