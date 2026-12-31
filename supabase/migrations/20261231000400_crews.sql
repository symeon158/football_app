-- =============================================================================
-- Football Legends — friends in the same team
--
-- Up to four friends play one match together against the computer: in the host's team, each
-- of them as their own career player. A crew is the room they meet in; its id is the secret
-- in the link.
--
--   open_crew           a new crew; the caller is the host
--   crew_invitation     who invites and to what, for somebody who has the link
--   join_crew           comes in, if there is room and they have a career player
--   leave_crew          goes, or is sent away by the host; when the host goes it is closed
--   start_crew_match    service role only: the server has built the teams
--   finish_crew_match   service role only: the server has played the match again from what
--                       everybody pressed. Everybody who took part gets a row of their own in
--                       `matches` and in their career: the same coins, XP and daily limits as
--                       in a career match they play alone
--
-- The devices find each other over a PRIVATE Realtime channel, "crew:<crew id>", which only
-- its members may read and write.
-- =============================================================================

create table public.crews (
  id         uuid primary key default gen_random_uuid(),
  host_id    uuid not null references public.profiles (id) on delete cascade,
  minutes    smallint not null check (minutes between 2 and 20),
  format     text not null check (format in ('3v3', '5v5', '11v11')),
  difficulty text not null check (difficulty in ('easy', 'normal', 'hard')),
  created_at timestamptz not null default now(),
  closed_at  timestamptz
);
create index crews_host_idx on public.crews (host_id);

create table public.crew_members (
  crew_id   uuid not null references public.crews (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (crew_id, user_id)
);
create index crew_members_user_idx on public.crew_members (user_id);

create table public.crew_matches (
  id         uuid primary key default gen_random_uuid(),
  crew_id    uuid references public.crews (id) on delete set null,
  -- In the order of the fixture's `crew`: the host first.
  players    uuid[] not null check (cardinality(players) between 2 and 4),
  fixture    jsonb not null,
  about      jsonb not null,
  version    text not null check (char_length(version) between 1 and 20),
  started_at timestamptz not null default now(),
  settled_at timestamptz
);
create index crew_matches_crew_idx on public.crew_matches (crew_id);

-- How many friends fit in: the goalkeeper is always the computer's. (mostFriends in web/src/lib/play/career.ts)
create or replace function private.crew_size(p_format text)
returns integer language sql immutable set search_path = ''
as $$ select case p_format when '3v3' then 2 else 4 end $$;

-- A crew can be used for a day.
create or replace function private.crew_open(c public.crews)
returns boolean language sql stable set search_path = ''
as $$ select c.closed_at is null and c.created_at > now() - interval '1 day' $$;

create or replace function public.is_crew_member(p_crew uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.crew_members where crew_id = p_crew and user_id = auth.uid()) $$;

revoke all on public.crews, public.crew_members, public.crew_matches from public, anon, authenticated;
grant select on public.crews, public.crew_members to authenticated;
grant select on public.crew_matches to service_role;
alter table public.crews enable row level security;
alter table public.crew_members enable row level security;
-- (No policy: what is in here the server hands out, to those who play in it.)
alter table public.crew_matches enable row level security;
create policy "crews: members read" on public.crews for select to authenticated using ((select public.is_crew_member(id)));
create policy "crew_members: members read" on public.crew_members for select to authenticated using (public.is_crew_member(crew_id));

-- ----------------------------------------------------------------- the room
create or replace function public.open_crew(p_minutes integer, p_format text, p_difficulty text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if not exists (select 1 from public.career_players where user_id = v_uid) then raise exception 'CAREER_NOT_FOUND' using errcode = 'P0002'; end if;
  perform 1 from public.profiles where id = v_uid for update; -- one after the other
  -- One crew at a time: the new one takes the place of those before.
  delete from public.crews where host_id = v_uid;
  begin
    insert into public.crews (host_id, minutes, format, difficulty) values (v_uid, p_minutes, p_format, p_difficulty) returning id into v_id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range then
    raise exception 'INVALID_CREW' using errcode = '22023';
  end;
  insert into public.crew_members (crew_id, user_id) values (v_id, v_uid);
  return v_id;
end;
$$;

-- Nothing when there is no such crew (any more).
create or replace function public.crew_invitation(p_crew uuid)
returns table (host_username text, minutes smallint, format text, difficulty text, free integer)
language sql stable security definer set search_path = ''
as $$
  select h.username::text, c.minutes, c.format, c.difficulty, private.crew_size(c.format) - (select count(*) from public.crew_members m where m.crew_id = c.id)::integer
    from public.crews c join public.profiles h on h.id = c.host_id
   where c.id = p_crew and private.crew_open(c) and auth.uid() is not null;
$$;

create or replace function public.join_crew(p_crew uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_crew public.crews;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select * into v_crew from public.crews where id = p_crew for update; -- (two at once can't take the last place)
  if not found or not private.crew_open(v_crew) then raise exception 'CREW_NOT_FOUND' using errcode = 'P0002'; end if;
  if exists (select 1 from public.crew_members where crew_id = p_crew and user_id = v_uid) then return; end if; -- pressed twice
  if not exists (select 1 from public.career_players where user_id = v_uid) then raise exception 'CAREER_NOT_FOUND' using errcode = 'P0002'; end if;
  if (select count(*) from public.crew_members where crew_id = p_crew) >= private.crew_size(v_crew.format) then
    raise exception 'CREW_FULL' using errcode = 'P0001';
  end if;
  insert into public.crew_members (crew_id, user_id) values (p_crew, v_uid);
end;
$$;

-- `p_username`: somebody the host sends away; left out: the caller leaves.
create or replace function public.leave_crew(p_crew uuid, p_username text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_host uuid;
  v_who  uuid := v_uid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select host_id into v_host from public.crews where id = p_crew for update;
  if not found then return; end if;
  if p_username is not null then
    if v_uid <> v_host then raise exception 'CREW_NOT_FOUND' using errcode = 'P0002'; end if;
    select id into v_who from public.profiles where lower(username::text) = lower(p_username);
  end if;
  if v_who = v_host then
    update public.crews set closed_at = now() where id = p_crew and closed_at is null;
  else
    delete from public.crew_members where crew_id = p_crew and user_id = v_who;
  end if;
end;
$$;

-- As before (20261229000300_live_rooms.sql), and the channel of a crew the caller is in. The two policies on
-- realtime.messages ask this one function.
create or replace function public.is_live_channel(p_topic text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when p_topic ~ '^live:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then exists (
      select 1 from public.live_rooms
       where id = substr(p_topic, 6)::uuid and auth.uid() in (host_id, guest_id)
         and closed_at is null and created_at > now() - interval '1 day')
    when p_topic ~ '^crew:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then exists (
      select 1 from public.crews c join public.crew_members m on m.crew_id = c.id
       where c.id = substr(p_topic, 6)::uuid and m.user_id = auth.uid() and private.crew_open(c))
    else false end;
$$;

-- ------------------------------------------------------------- the matches
-- `p_about`: tactic, opponentRating, teamId (the host's).
create or replace function public.start_crew_match(p_user_id uuid, p_crew uuid, p_players uuid[], p_fixture jsonb, p_about jsonb, p_version text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_crew public.crews;
  v_id   uuid;
begin
  select * into v_crew from public.crews where id = p_crew for update;
  if not found or v_crew.host_id <> p_user_id or not private.crew_open(v_crew) then raise exception 'CREW_NOT_FOUND' using errcode = 'P0002'; end if;
  if p_players is null or p_players[1] is distinct from p_user_id or cardinality(p_players) not between 2 and private.crew_size(v_crew.format)
     or (select count(distinct m.user_id) from public.crew_members m where m.crew_id = p_crew and m.user_id = any (p_players)) <> cardinality(p_players)
     or jsonb_typeof(p_fixture) is distinct from 'object' or jsonb_typeof(p_about) is distinct from 'object'
     or jsonb_typeof(p_fixture -> 'crew') is distinct from 'array' or jsonb_array_length(p_fixture -> 'crew') <> cardinality(p_players)
     or (p_about ->> 'tactic') is null or p_about ->> 'tactic' not in ('balanced', 'attacking', 'defensive')
     or p_version is null or char_length(p_version) not between 1 and 20 then
    raise exception 'INVALID_CREW' using errcode = '22023';
  end if;
  -- A match of this crew that never ended leaves nothing behind, and those of yesterday neither.
  delete from public.crew_matches where settled_at is null and (crew_id = p_crew or (players[1] = p_user_id and started_at < now() - interval '1 day'));
  insert into public.crew_matches (crew_id, players, fixture, about, version) values (p_crew, p_players, p_fixture, p_about || jsonb_build_object('difficulty', v_crew.difficulty), p_version) returning id into v_id;
  return v_id;
end;
$$;

-- What a player has done in a match that has just been settled, and the career XP for it: for how he played and how it
-- ended, more against a stronger opponent, and only in a match that is rewarded at all (the daily limit).
create or replace function private.settle_career(p_user_id uuid, p_match uuid, p_did jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.matches;
  v_rating numeric;
begin
  select * into v_row from public.matches where id = p_match;
  v_rating := round((p_did ->> 'rating')::numeric, 1);
  -- (Not found when he has retired in the meantime: then it was just a match.)
  update public.career_matches
     set rating = v_rating, goals = (p_did ->> 'goals')::smallint, assists = (p_did ->> 'assists')::smallint, motm = (p_did ->> 'motm')::boolean,
         xp = case when v_row.rewarded then round((greatest(0, v_rating - 5) * 12 + case when v_row.home_score > v_row.away_score then 20 when v_row.home_score = v_row.away_score then 10 else 5 end)
                * case v_row.difficulty when 'easy' then 0.75 when 'hard' then 1.5 else 1 end)::integer else 0 end
   where match_id = p_match and user_id = p_user_id and rating is null;
exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
  raise exception 'INVALID_MATCH' using errcode = '22023';
end;
$$;

-- As before (20261231000300_career.sql).
create or replace function public.finish_career_match(p_user_id uuid, p_match uuid, p_payload jsonb, p_did jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.finish_match(p_user_id, p_match, p_payload); -- (locks the profile: one match at a time)
  perform private.settle_career(p_user_id, p_match, p_did);
  return p_match;
end;
$$;

-- `p_did`: for every player, in the order of `players`, what they did ({"rating", "goals", "assists", "motm"}), or null when
-- they were away for most of the match: then it is not theirs. The first result stands.
create or replace function public.finish_crew_match(p_match uuid, p_payload jsonb, p_did jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m     public.crew_matches;
  v_user  uuid;
  v_seat  integer;
  v_id    uuid;
begin
  select * into v_m from public.crew_matches where id = p_match for update;
  if not found then raise exception 'MATCH_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_m.settled_at is not null then return; end if; -- (somebody else's device was faster)
  if jsonb_typeof(p_did) is distinct from 'array' or jsonb_array_length(p_did) <> cardinality(v_m.players) then
    raise exception 'INVALID_MATCH' using errcode = '22023';
  end if;
  -- Always in the same order, so that two matches at once never wait for each other.
  perform 1 from public.profiles where id = any (v_m.players) order by id for update;

  for v_seat in 1 .. cardinality(v_m.players) loop
    v_user := v_m.players[v_seat];
    continue when jsonb_typeof(p_did -> (v_seat - 1)) <> 'object' or not exists (select 1 from public.profiles where id = v_user);
    insert into public.matches (
      user_id, team_id, team_snapshot, opponent_name, opponent_rating, tactic, seed, engine_version,
      status, stats, difficulty, idempotency_key, rewarded
    ) values (
      v_user, (select id from public.teams where id = (v_m.about ->> 'teamId')::uuid and user_id = v_user),
      v_m.fixture || jsonb_build_object('pro', v_m.fixture -> 'crew' -> (v_seat - 1)),
      left(coalesce(v_m.fixture -> 'away' ->> 'name', 'Opponent'), 60),
      least(99, greatest(0, coalesce((v_m.about ->> 'opponentRating')::numeric, 0)))::smallint,
      (v_m.about ->> 'tactic')::public.match_tactic, (v_m.fixture ->> 'seed')::bigint, v_m.version,
      'in_progress', '{}'::jsonb, v_m.about ->> 'difficulty', 'crew-' || p_match, false
    ) returning id into v_id;
    insert into public.career_matches (match_id, player_id, user_id) select v_id, c.id, v_user from public.career_players c where c.user_id = v_user;
    perform private.settle_match(v_user, v_id, p_payload);
    perform private.settle_career(v_user, v_id, p_did -> (v_seat - 1));
  end loop;
  update public.crew_matches set settled_at = now() where id = p_match;
end;
$$;

revoke execute on function private.crew_size(text), private.crew_open(public.crews), private.settle_career(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.is_crew_member(uuid), public.open_crew(integer, text, text), public.crew_invitation(uuid), public.join_crew(uuid), public.leave_crew(uuid, text) from public, anon;
grant execute on function public.is_crew_member(uuid), public.open_crew(integer, text, text), public.crew_invitation(uuid), public.join_crew(uuid), public.leave_crew(uuid, text) to authenticated;
revoke execute on function public.start_crew_match(uuid, uuid, uuid[], jsonb, jsonb, text), public.finish_crew_match(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.start_crew_match(uuid, uuid, uuid[], jsonb, jsonb, text), public.finish_crew_match(uuid, jsonb, jsonb) to service_role;
