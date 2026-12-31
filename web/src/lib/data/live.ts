import "server-only";

import type { Format } from "@/lib/match3d/pitch";
import { isFixture, type Fixture } from "@/lib/play/record";
import { createClient } from "@/lib/supabase/server";

export type LiveRoomData = { id: string; side: "home" | "away"; host: string; guest: string | null; invited: string | null; minutes: number; format: Format; league: { id: string; name: string } | null; fixture: Fixture | null };

/** A room the viewer plays in; null for everybody else, and once it is closed or a day old. */
export async function getLiveRoom(id: string, userId: string): Promise<LiveRoomData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("live_rooms")
    .select("id, host_id, guest_id, minutes, format, fixture, closed_at, created_at, host:profiles!live_rooms_host_id_fkey(username), guest:profiles!live_rooms_guest_id_fkey(username), invited:profiles!live_rooms_invited_id_fkey(username), leagues(id, name)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load live room: ${error.message}`);
  if (!data || data.closed_at || (data.host_id !== userId && data.guest_id !== userId) || Date.now() - Date.parse(data.created_at) > 24 * 3600_000) return null;
  return {
    id: data.id, side: data.host_id === userId ? "home" : "away", minutes: data.minutes, format: data.format as Format, league: data.leagues,
    host: data.host?.username ?? "A manager", guest: data.guest?.username ?? null, invited: data.invited?.username ?? null,
    fixture: isFixture(data.fixture) ? data.fixture : null,
  };
}

/** Who invites, for somebody who has the link; null when it is not (or no longer) for the viewer. */
export async function getLiveInvitation(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("live_invitation", { p_room: id }).maybeSingle();
  if (error) throw new Error(`Failed to load invitation: ${error.message}`);
  if (!data) return null;
  // (Only somebody invited by name may read the room itself, and only then is it in a league.)
  const room = data.league_name ? await supabase.from("live_rooms").select("league_id").eq("id", id).maybeSingle() : null;
  if (room?.error) throw new Error(`Failed to load invitation: ${room.error.message}`);
  return { host: data.host_username, minutes: data.minutes, format: data.format as Format, league: data.league_name as string | null, leagueId: room?.data?.league_id ?? null };
}
