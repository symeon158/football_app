/** A career match: the user's own player takes a place in the team, and stays the one the user plays. */
import type { Position } from "../game/team-rating";
import { overallOf, positionOf, type Abilities, type CareerPosition } from "../game/career";
import type { Look } from "../match3d/look";
import { PITCHES, type Format } from "../match3d/pitch";
import type { Fixture } from "./record";
import { smaller } from "./small";
import type { PlayCard, PlayTeam } from "./team";

export type Star = { name: string; number: number; position: CareerPosition; foot: "left" | "right"; look: Look } & Abilities;

/** His card for the pitch. */
export const cardOf = ({ name, number, position, foot, look, pace, shooting, passing, dribbling, defending, physicality }: Star): PlayCard & { position: CareerPosition } => {
  const a = { pace, shooting, passing, dribbling, defending, physicality };
  return { id: null, name, number, position, foot, look, overall: overallOf(position, a), ...a };
};

/** So many friends can play in one team: the goalkeeper is always the computer's. */
export const mostFriends = (format: Format) => Math.min(4, PITCHES[format].men - 1);

/** Where he fits in best: his own position, from whoever is weakest there; in a formation without it, or on a small pitch, the place nearest to it. */
function placeFor(team: PlayTeam, star: Star, taken: readonly number[]) {
  const { spot, id } = positionOf(star.position);
  let place = -1, best = Infinity;
  team.cards.forEach((c, i) => {
    if (i === 0 || taken.includes(i)) return; // the goalkeeper stays
    const s = team.slots[i], same = team.cards.length > 5 && (c.position as Position | undefined) === id;
    const far = same ? c.overall - 1000 : Math.abs(s.y - spot.y) + 0.4 * Math.abs(s.x - spot.x);
    if (far < best) [best, place] = [far, i];
  });
  return place;
}

/** The team with these players in it, and their places on the team sheet. Who comes first chooses first: the place, and the number on the shirt. */
export function joined(team: PlayTeam, stars: readonly Star[]): { team: PlayTeam; places: number[] } {
  const places: number[] = [], cards = [...team.cards], worn = new Set<number>();
  for (const star of stars) {
    const place = placeFor(team, star, places);
    let { number } = star;
    // Two men can't wear the same number.
    if (worn.has(number)) number = place + 1;
    while (worn.has(number)) number++;
    worn.add(number);
    places.push(place);
    cards[place] = { ...cardOf(star), number };
  }
  // Whoever of the others has one of theirs takes one that is left.
  const left = places.map((p) => p + 1).filter((n) => !worn.has(n));
  cards.forEach((c, i) => {
    if (!places.includes(i) && worn.has(i + 1)) cards[i] = { ...c, number: left.shift() };
  });
  return { team: { ...team, cards }, places };
}

/** The same match as a career match, with as many players as the format says. */
export function withStar(f: Fixture, format: Format, star: Star): Fixture {
  const g = smaller(f, format), { team, places } = joined(g.home, [star]);
  return { ...g, home: team, pro: places[0] };
}

/** … and with friends: each of them plays their own man in the home team, the first of them the host. */
export function withFriends(f: Fixture, format: Format, stars: readonly Star[]): Fixture {
  const g = smaller(f, format), { team, places } = joined(g.home, stars.slice(0, mostFriends(format)));
  return { ...g, home: team, crew: places };
}
