import { z } from "zod";

import { POSITIONS, STYLES, type CareerPosition, type Style } from "@/lib/game/career";
import { STAT_KEYS } from "@/lib/game/player";
import { BOOTS, BUILDS, HEADS, HEIGHT } from "@/lib/match3d/look";

/** What a user may make of a player. The form and the server actions share this file; the database checks the same once more. */
export const NAME = { min: 2, max: 14 } as const;

export const lookSchema = z.strictObject({
  head: z.number().int().min(0).max(HEADS - 1),
  height: z.number().int().min(HEIGHT.least).max(HEIGHT.most),
  build: z.number().int().min(0).max(BUILDS.length - 1),
  boots: z.number().int().min(0).max(BOOTS.length - 1),
});

export const playerSchema = z.strictObject({
  name: z.string().trim().min(NAME.min, `A name has at least ${NAME.min} letters.`).max(NAME.max, `A name has at most ${NAME.max} letters.`)
    .regex(/^\p{L}[\p{L}\p{M} '’.-]*$/u, "Use letters only, please."),
  number: z.number("Choose a number from 1 to 99.").int("Choose a number from 1 to 99.").min(1, "Choose a number from 1 to 99.").max(99, "Choose a number from 1 to 99."),
  position: z.enum(POSITIONS.map((p) => p.id) as [CareerPosition, ...CareerPosition[]]),
  foot: z.enum(["left", "right"]),
  look: lookSchema,
});
export type PlayerInput = z.infer<typeof playerSchema>;

export const newPlayerSchema = playerSchema.extend({ style: z.enum(STYLES.map((s) => s.id) as [Style, ...Style[]]) });
export type NewPlayerInput = z.infer<typeof newPlayerSchema>;

export const abilitiesSchema = z.strictObject(Object.fromEntries(STAT_KEYS.map((k) => [k, z.number().int().min(30).max(95)])) as Record<(typeof STAT_KEYS)[number], z.ZodNumber>);
