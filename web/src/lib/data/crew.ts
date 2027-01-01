import "server-only";

import { getCareer } from "@/lib/data/career";
import { overallOf, type CareerPosition } from "@/lib/game/career";
import type { CrewMatch } from "@/lib/live/crew";
import type { Format } from "@/lib/match3d/pitch";
import { isFixture } from "@/lib/play/record";
import type { Level } from "@/lib/play/team";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** `star`: their career player; null when they have retired him since they came in. */
export type CrewMember = { userId: string; username: string; star: { name: string; number: number; position: CareerPosition; overall: number } | null };
export type CrewData = {
  id: string; /** To be typed instead of opening the link. */ code: string; me: string; host: string; minutes: number; format: Format; difficulty: Level; members: CrewMember[];
  /** A match of this crew that had not ended when the page was opened: a device that comes back into it needs it. */
  running: CrewMatch | null;
};

const DAY = 24 * 3600_000, HOUR = 3600_000;

/** A crew the viewer is in; null for everybody else, and once it is closed or a day old. */
export async function getCrew(id: string, userId: string): Promise<CrewData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crews")
    .select("id, code, host_id, minutes, format, difficulty, created_at, closed_at, crew_members(user_id, joined_at, profiles(username))")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load the crew: ${error.message}`);
  if (!data || data.closed_at || Date.now() - Date.parse(data.created_at) > DAY) return null;
  const rows = [...data.crew_members].sort((a, b) => Number(b.user_id === data.host_id) - Number(a.user_id === data.host_id) || a.joined_at.localeCompare(b.joined_at));
  const [members, running] = await Promise.all([
    Promise.all(rows.map(async ({ user_id, profiles }): Promise<CrewMember> => {
      const username = profiles?.username ?? "A manager", c = profiles ? await getCareer(profiles.username) : null;
      return { userId: user_id, username, star: c && { name: c.name, number: c.number, position: c.position, overall: overallOf(c.position, c) } };
    })),
    lastMatch(id, userId),
  ]);
  return { id, code: data.code, me: userId, host: data.host_id, minutes: data.minutes, format: data.format as Format, difficulty: data.difficulty as Level, members, running };
}

type Row = { id: string; fixture: unknown; players: string[] };
const matchOf = (row: Row | null, userId: string): CrewMatch | null => (row && row.players.includes(userId) && isFixture(row.fixture) && row.fixture.crew ? { id: row.id, fixture: row.fixture, players: row.players } : null);

async function lastMatch(crew: string, userId: string) {
  const { data, error } = await createAdminClient().from("crew_matches").select("id, fixture, players").eq("crew_id", crew).is("settled_at", null)
    .gt("started_at", new Date(Date.now() - HOUR).toISOString()).order("started_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`Failed to load the crew's match: ${error.message}`);
  return matchOf(data, userId);
}

/** A match that has begun, for somebody who plays in it; null for everybody else. */
export async function getCrewMatch(match: string, userId: string) {
  const { data, error } = await createAdminClient().from("crew_matches").select("id, fixture, players").eq("id", match).maybeSingle();
  if (error) throw new Error(`Failed to load the match: ${error.message}`);
  return matchOf(data, userId);
}

/** Who invites, and to what, for somebody who has the link; null when it leads nowhere (any more). */
export async function getCrewInvitation(id: string) {
  const { data, error } = await (await createClient()).rpc("crew_invitation", { p_crew: id }).maybeSingle();
  if (error) throw new Error(`Failed to load the invitation: ${error.message}`);
  return data && { host: data.host_username, minutes: data.minutes, format: data.format as Format, difficulty: data.difficulty as Level, free: data.free };
}

/** The crew the user has been in last, if it is still open: the way back from the career page. */
export async function getMyCrew(userId: string) {
  const { data, error } = await (await createClient())
    .from("crews")
    .select("id, host_id, format, profiles!crews_host_id_fkey(username), crew_members!inner(user_id, joined_at)")
    .eq("crew_members.user_id", userId).is("closed_at", null).gt("created_at", new Date(Date.now() - DAY).toISOString())
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`Failed to load your crew: ${error.message}`);
  return data && { id: data.id, mine: data.host_id === userId, host: data.profiles?.username ?? "a friend", format: data.format as Format };
}
