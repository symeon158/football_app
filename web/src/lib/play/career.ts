/** A career match: the user's own player takes a place in the team, and stays the one the user plays. */
import type { Position } from "../game/team-rating";
import { overallOf, positionOf, type Abilities, type CareerPosition } from "../game/career";
import type { Look } from "../match3d/look";
import type { Format } from "../match3d/pitch";
import type { Fixture } from "./record";
import { smaller } from "./small";
import type { PlayCard, PlayTeam } from "./team";

export type Star = { name: string; number: number; position: CareerPosition; foot: "left" | "right"; look: Look } & Abilities;

/** His card for the pitch. */
export const cardOf = ({ name, number, position, foot, look, pace, shooting, passing, dribbling, defending, physicality }: Star): PlayCard & { position: CareerPosition } => {
  const a = { pace, shooting, passing, dribbling, defending, physicality };
  return { id: null, name, number, position, foot, look, overall: overallOf(position, a), ...a };
};

/**
 * The team with him in it, and his place on the team sheet. He takes his own position, from whoever
 * is weakest there; in a formation without it, or on a small pitch, the place nearest to it.
 */
export function joined(team: PlayTeam, star: Star): { team: PlayTeam; pro: number } {
  const { spot, id } = positionOf(star.position);
  let pro = 1, best = Infinity;
  team.cards.forEach((c, i) => {
    if (i === 0) return; // the goalkeeper stays
    const s = team.slots[i], same = team.cards.length > 5 && (c.position as Position | undefined) === id;
    const far = same ? c.overall - 1000 : Math.abs(s.y - spot.y) + 0.4 * Math.abs(s.x - spot.x);
    if (far < best) [best, pro] = [far, i];
  });
  const card = cardOf(star), cards = team.cards.map((c, i) => (i === pro ? card : c));
  // Two men can't wear the same number: whoever has his takes the one that is left.
  const twin = star.number - 1;
  if (twin !== pro && cards[twin]) cards[twin] = { ...cards[twin], number: pro + 1 };
  return { team: { ...team, cards }, pro };
}

/** The same match as a career match, with as many players as the format says. */
export function withStar(f: Fixture, format: Format, star: Star): Fixture {
  const g = smaller(f, format), { team, pro } = joined(g.home, star);
  return { ...g, home: team, pro };
}
