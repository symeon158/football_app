import { z } from "zod";

import type { Format } from "@/lib/match3d/pitch";

/**
 * House rules of a league: the match can keep all of them. The forms and the server actions share this
 * file; the database checks the same things once more and has the last word (private.assert_playable_rules).
 */
export const LEAGUE_FORMATS = ["3v3", "5v5", "11v11"] as const satisfies Format[];
export const HOME_PITCHES = ["grass", "street"] as const;
export const HALF_MINUTES = { min: 1, max: 10 } as const;
export const FIRST_TO = { min: 0, max: 20 } as const;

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

export const DEFAULT_RULES: LeagueRules = { format: "11v11", halfMinutes: 3, offside: true, goldenGoal: false, firstTo: 0, homePitch: "grass" };


/** Must match the CHECK constraint on leagues.name. */
export const leagueNameSchema = z.string().trim().min(3, "Use at least 3 characters.").max(30, "Use at most 30 characters.");

export const createLeagueSchema = z.object({ name: leagueNameSchema, rules: leagueRulesSchema });
export const changeRulesSchema = z.object({ leagueId: z.uuid(), rules: leagueRulesSchema });

export const formatLabel = (f: Format) => f.replace("v", " v ");
export const PITCH_LABELS: Record<LeagueRules["homePitch"], string> = { grass: "Grass", street: "Street" };
