-- =============================================================================
-- Football Legends — live matches count
--
-- Until now a live match was forgotten at full time. From here on its result is checked by
-- the server, pays both players, and counts in the league.
--
--   start_live_match    kick-off: the server gives the match its dice
--   report_live_match   full time: each player hands in what THEY pressed, and what their
--                       device saw at the end (score and fingerprint of the match)
--   finish_live_match   both have reported and the server, playing the match again from both
--                       tapes, has come to what both saw: the result is stored and paid
--   void_live_match     it has not: the match does not count
--
-- All four are for the server only. Nobody can hand in a score alone, and nobody can change
-- their tape afterwards: the match would end differently from what the other one saw.
--
-- A match somebody has left is never finished: it does not count, and the two play it again.
--
-- A finished match gives each of the two a row of their own in `matches`, with their own team
-- at home. So coins, XP, challenges, records and the leaderboards need no exceptions. In a
-- league only the host's row carries the league: it is the host's home match.
-- =============================================================================

alter table public.live_rooms add column about jsonb not null default '{}'::jsonb;
comment on column public.live_rooms.about is 'Per side: teamId, tactic, formation, overall, chemistry. For the records, not for the match.';

alter table public.matches add column live_id uuid;
comment on column public.matches.live_id is 'The live match this is one side of; null for a match against a saved team or the computer.';
alter table public.matches add constraint matches_live_once unique (user_id, live_id);

create table public.live_matches (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid references public.live_rooms (id) on delete set null,
  host_id     uuid not null references public.profiles (id) on delete cascade,
  guest_id    uuid not null references public.profiles (id) on delete cascade,
  league_id   uuid references public.leagues (id) on delete set null,
  fixture     jsonb not null,
  about       jsonb not null,
  version     text not null,
  started_at  timestamptz not null default now(),
  host_tape   text check (char_length(host_tape) <= 900000),
  guest_tape  text check (char_length(guest_tape) <= 900000),
  host_saw    jsonb,
  guest_saw   jsonb,
  outcome     text check (outcome in ('settled', 'void')),
  check ((host_tape is null) = (host_saw is null) or outcome is not null),
  check ((guest_tape is null) = (guest_saw is null) or outcome is not null)
);
create index live_matches_room_idx on public.live_matches (room_id);
create index live_matches_host_idx on public.live_matches (host_id);
create index live_matches_guest_idx on public.live_matches (guest_id);
create index live_matches_league_idx on public.live_matches (league_id) where league_id is not null;

-- Not even the two players may look in here: what the other one pressed is nobody's business.
revoke all on public.live_matches from public, anon, authenticated;
grant select on public.live_matches to service_role;
alter table public.live_matches enable row level security;

-- ----------------------------------------------------------------- the room
-- As before, plus p_about. (The old four arguments still work.)
drop function public.join_live_room(uuid, uuid, jsonb, text);
create function public.join_live_room(p_user_id uuid, p_room uuid, p_fixture jsonb, p_version text, p_about jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.live_rooms;
begin
  if jsonb_typeof(p_fixture) is distinct from 'object' or jsonb_typeof(p_about) is distinct from 'object' or p_version is null or char_length(p_version) not between 1 and 20 then
    raise exception 'INVALID_LIVE_ROOM' using errcode = '22023';
  end if;
  select * into v_room from public.live_rooms where id = p_room for update;
  if found and v_room.guest_id = p_user_id and v_room.closed_at is null then return; end if; -- pressed twice
  if not found or not private.live_room_waits(v_room) or v_room.host_id = p_user_id or (v_room.invited_id is not null and v_room.invited_id <> p_user_id) then
    raise exception 'LIVE_ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.live_rooms set guest_id = p_user_id, fixture = p_fixture, version = p_version, about = p_about, joined_at = now() where id = p_room;
end;
$$;

-- ----------------------------------------------------------------- kick-off
create function public.start_live_match(p_user_id uuid, p_room uuid, p_seed bigint, p_version text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room  public.live_rooms;
  v_rules jsonb;
  v_id    uuid;
begin
  if p_seed is null or p_seed < 0 or p_version is null or char_length(p_version) not between 1 and 20 then
    raise exception 'INVALID_LIVE_ROOM' using errcode = '22023';
  end if;
  select * into v_room from public.live_rooms where id = p_room for update;
  -- (A room from before this migration does not know enough about the teams.)
  if not found or v_room.host_id <> p_user_id or v_room.guest_id is null or v_room.closed_at is not null
     or v_room.created_at < now() - interval '1 day' or not (v_room.about ? 'home' and v_room.about ? 'away') then
    raise exception 'LIVE_ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_room.league_id is not null then
    select rules into v_rules from public.leagues where id = v_room.league_id;
    if v_room.fixture -> 'rules' is distinct from v_rules then
      raise exception 'LEAGUE_RULES_CHANGED' using errcode = 'P0001';
    end if;
  end if;
  -- Matches that were never finished leave nothing behind. (One that somebody has reported may still be on its way.)
  delete from public.live_matches
   where host_id = p_user_id and outcome is null
     and ((room_id = p_room and host_tape is null and guest_tape is null) or started_at < now() - interval '1 day');
  insert into public.live_matches (room_id, host_id, guest_id, league_id, fixture, about, version)
  values (p_room, v_room.host_id, v_room.guest_id, v_room.league_id, jsonb_set(v_room.fixture, '{seed}', to_jsonb(p_seed)), v_room.about, p_version)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- full time
-- The first report of each player stands. Returns whether both are here and the match can be checked.
create function public.report_live_match(p_user_id uuid, p_match uuid, p_tape text, p_saw jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.live_matches;
begin
  if p_tape is null or char_length(p_tape) > 900000 or jsonb_typeof(p_saw) is distinct from 'object' then
    raise exception 'INVALID_MATCH' using errcode = '22023';
  end if;
  select * into v_row from public.live_matches where id = p_match for update;
  if not found or p_user_id not in (v_row.host_id, v_row.guest_id) then
    raise exception 'MATCH_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_row.outcome is not null then return false; end if;
  if p_user_id = v_row.host_id and v_row.host_tape is null then
    update public.live_matches set host_tape = p_tape, host_saw = p_saw where id = p_match returning * into v_row;
  elsif p_user_id = v_row.guest_id and v_row.guest_tape is null then
    update public.live_matches set guest_tape = p_tape, guest_saw = p_saw where id = p_match returning * into v_row;
  end if;
  return v_row.host_tape is not null and v_row.guest_tape is not null;
end;
$$;

create function public.void_live_match(p_match uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.live_matches set outcome = 'void', host_tape = null, guest_tape = null where id = p_match and outcome is null;
$$;

-- One side's row in `matches`, not settled yet. p_side: which of the two teams is theirs.
create function private.open_live_row(p_live public.live_matches, p_side text, p_league uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_other text := case p_side when 'home' then 'away' else 'home' end;
  v_user  uuid := case p_side when 'home' then p_live.host_id else p_live.guest_id end;
  v_foe   uuid := case p_side when 'home' then p_live.guest_id else p_live.host_id end;
  v_mine  jsonb := p_live.about -> p_side;
  v_their jsonb := p_live.about -> v_other;
  v_id    uuid;
begin
  insert into public.matches (
    user_id, team_id, team_snapshot, opponent_name, opponent_rating, tactic, seed, engine_version,
    status, stats, difficulty, idempotency_key, rewarded, opponent_user_id, opponent_team_id, league_id, live_id
  ) values (
    v_user, (select id from public.teams where id = (v_mine ->> 'teamId')::uuid and user_id = v_user),
    p_live.fixture || jsonb_build_object('home', p_live.fixture -> p_side, 'away', p_live.fixture -> v_other),
    left(coalesce(p_live.fixture -> v_other ->> 'name', 'Opponent'), 60),
    least(99, greatest(0, coalesce((v_their ->> 'overall')::numeric, 0)))::smallint,
    (v_mine ->> 'tactic')::public.match_tactic, (p_live.fixture ->> 'seed')::bigint, p_live.version,
    'in_progress', '{}'::jsonb, 'normal', 'live-' || p_live.id, false, v_foe,
    (select id from public.teams where id = (v_their ->> 'teamId')::uuid and user_id = v_foe), p_league, p_live.id
  ) returning id into v_id;
  return v_id;
end;
$$;

-- p_host / p_guest: the result as each of them sees it, with their own team at home.
create function public.finish_live_match(p_match uuid, p_host jsonb, p_guest jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_live   public.live_matches;
  v_league uuid;
  v_rules  jsonb;
begin
  select * into v_live from public.live_matches where id = p_match for update;
  if not found then raise exception 'MATCH_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_live.outcome is not null then return; end if; -- (both asked at the same moment)
  if v_live.host_tape is null or v_live.guest_tape is null then raise exception 'MATCH_NOT_FOUND' using errcode = 'P0002'; end if;
  if p_host -> 'home_score' is distinct from p_guest -> 'away_score' or p_host -> 'away_score' is distinct from p_guest -> 'home_score' then
    raise exception 'INVALID_MATCH' using errcode = '22023';
  end if;
  -- Always in the same order, so that two matches at once never wait for each other.
  perform 1 from public.profiles where id in (v_live.host_id, v_live.guest_id) order by id for update;

  -- In the league only if both are still in it and it was played by the rules it has now.
  if v_live.league_id is not null then
    select rules into v_rules from public.leagues where id = v_live.league_id for share;
    if v_live.fixture -> 'rules' is not distinct from v_rules
       and (select count(*) from public.league_members where league_id = v_live.league_id and user_id in (v_live.host_id, v_live.guest_id)) = 2 then
      v_league := v_live.league_id;
    end if;
  end if;

  perform private.settle_match(v_live.host_id, private.open_live_row(v_live, 'home', v_league), p_host);
  perform private.settle_match(v_live.guest_id, private.open_live_row(v_live, 'away', null), p_guest);
  update public.live_matches set outcome = 'settled', host_tape = null, guest_tape = null where id = p_match;
end;
$$;

revoke execute on function private.open_live_row(public.live_matches, text, uuid) from public, anon, authenticated;
revoke execute on function public.join_live_room(uuid, uuid, jsonb, text, jsonb), public.start_live_match(uuid, uuid, bigint, text),
  public.report_live_match(uuid, uuid, text, jsonb), public.void_live_match(uuid), public.finish_live_match(uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.join_live_room(uuid, uuid, jsonb, text, jsonb), public.start_live_match(uuid, uuid, bigint, text),
  public.report_live_match(uuid, uuid, text, jsonb), public.void_live_match(uuid), public.finish_live_match(uuid, jsonb, jsonb)
  to service_role;

-- --------------------------------------------------------------- scouting
-- As before (20261125000100_friend_matches.sql), but a live match, which has a row for each of the
-- two, counts once in the head-to-head record.
create or replace function public.get_friendly_opponent(p_username text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_p    public.profiles;
  v_team public.teams;
  v_from timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select * into v_p from public.profiles where username operator(extensions.=) p_username::extensions.citext;
  if not found then return null; end if;
  if v_p.id = v_uid then raise exception 'CANNOT_CHALLENGE_SELF' using errcode = '22023'; end if;
  select * into v_team from public.teams where user_id = v_p.id and is_active;

  return jsonb_build_object(
    'user_id', v_p.id, 'username', v_p.username::text, 'display_name', v_p.display_name, 'level', v_p.level,
    'team', case when v_team.id is null then null else jsonb_build_object(
      'id', v_team.id, 'name', v_team.name, 'logo_template', v_team.logo_template,
      'primary_color', v_team.primary_color, 'secondary_color', v_team.secondary_color,
      'formation', v_team.formation, 'tactic', v_team.tactic, 'captain_ownership_id', v_team.captain_ownership_id,
      'overall', v_team.overall_cached, 'chemistry', v_team.chemistry_cached) end,
    'players', (select coalesce(jsonb_agg(jsonb_build_object(
        'slot', tp.slot, 'ownership_id', tp.ownership_id, 'player_id', c.player_id,
        'display_name', c.display_name, 'first_name', c.first_name, 'last_name', c.last_name, 'known_as', c.known_as,
        'position', c.position, 'overall', c.overall, 'rarity', c.rarity, 'nationality', c.nationality, 'club', c.club,
        'pace', c.pace, 'shooting', c.shooting, 'passing', c.passing, 'dribbling', c.dribbling,
        'defending', c.defending, 'physicality', c.physicality) order by tp.slot), '[]'::jsonb)
      from public.team_players tp
      join public.card_ownership co on co.id = tp.ownership_id
      join public.card_catalog c on c.card_id = co.card_id
     where tp.team_id = v_team.id),
    -- Head-to-head from the viewer's point of view (both directions).
    'h2h', (select jsonb_build_object(
        'won',   count(*) filter (where (m.user_id = v_uid and m.home_score > m.away_score) or (m.user_id = v_p.id and m.away_score > m.home_score)),
        'drawn', count(*) filter (where m.home_score = m.away_score),
        'lost',  count(*) filter (where (m.user_id = v_uid and m.home_score < m.away_score) or (m.user_id = v_p.id and m.away_score < m.home_score)))
      from public.matches m
     where m.status = 'completed'
       and (m.live_id is null or m.user_id = v_uid)
       and ((m.user_id = v_uid and m.opponent_user_id = v_p.id) or (m.user_id = v_p.id and m.opponent_user_id = v_uid))),
    'rewarded_today', (select count(*) from public.matches m
                        where m.user_id = v_uid and m.opponent_user_id = v_p.id and m.rewarded and m.created_at >= v_from)
  );
end;
$$;
revoke execute on function public.get_friendly_opponent(text) from public, anon;
grant execute on function public.get_friendly_opponent(text) to authenticated;
