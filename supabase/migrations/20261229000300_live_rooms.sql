-- =============================================================================
-- Football Legends — live rooms: two friends meet for a live match
--
-- A room is an invitation to one live match. Its id is the secret in the link.
--
--   open_live_room    a new room; the caller is the host. With a league it is for one
--                     member of that league only, and as long as the league's rules say
--   live_invitation   who invites, for somebody who has the link but is not in the room
--   join_live_room    the guest comes in. Service role only: the server builds both teams
--                     from the saved squads and stores them with the room
--   close_live_room   host or guest: nobody comes in any more
--
-- The devices find each other over a PRIVATE Realtime channel, "live:<room id>", which
-- only the two players of that room may read and write.
--
-- Live matches don't count yet: no result is stored and nothing is paid. Rooms are
-- short-lived; a host's old ones are deleted when they open the next.
-- =============================================================================

create table public.live_rooms (
  id         uuid primary key default gen_random_uuid(),
  host_id    uuid not null references public.profiles (id) on delete cascade,
  guest_id   uuid references public.profiles (id) on delete cascade,
  invited_id uuid references public.profiles (id) on delete cascade,
  league_id  uuid references public.leagues (id) on delete cascade,
  minutes    smallint not null check (minutes between 2 and 20),
  fixture    jsonb,
  version    text,
  created_at timestamptz not null default now(),
  joined_at  timestamptz,
  closed_at  timestamptz,
  check (guest_id is null or guest_id <> host_id),
  check (invited_id is null or guest_id is null or guest_id = invited_id),
  check ((invited_id is null) = (league_id is null)),
  check ((guest_id is null) = (fixture is null) and (guest_id is null) = (version is null) and (guest_id is null) = (joined_at is null))
);
create index live_rooms_host_idx on public.live_rooms (host_id);
create index live_rooms_guest_idx on public.live_rooms (guest_id) where guest_id is not null;
create index live_rooms_invited_idx on public.live_rooms (invited_id) where invited_id is not null;
create index live_rooms_league_idx on public.live_rooms (league_id) where league_id is not null;

revoke all on public.live_rooms from public, anon, authenticated;
grant select on public.live_rooms to authenticated;
alter table public.live_rooms enable row level security;
create policy "live_rooms: host, guest and the one invited read" on public.live_rooms
  for select to authenticated using ((select auth.uid()) in (host_id, guest_id, invited_id));

-- An invitation is open for two hours; the two players can use their room for a day.
create or replace function private.live_room_waits(r public.live_rooms)
returns boolean language sql stable set search_path = ''
as $$ select r.guest_id is null and r.closed_at is null and r.created_at > now() - interval '2 hours' $$;

revoke execute on function private.live_room_waits(public.live_rooms) from public, anon, authenticated;

create or replace function public.open_live_room(p_minutes integer default null, p_league uuid default null, p_invited uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_minutes integer := p_minutes;
  v_rules   jsonb;
  v_id      uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if (p_league is null) <> (p_invited is null) then raise exception 'INVALID_LIVE_ROOM' using errcode = '22023'; end if;
  if p_league is not null then
    select rules into v_rules from public.leagues where id = p_league;
    if not found or not public.is_league_member(p_league) then raise exception 'LEAGUE_NOT_FOUND' using errcode = 'P0002'; end if;
    if p_invited = v_uid then raise exception 'CANNOT_CHALLENGE_SELF' using errcode = '22023'; end if;
    if not exists (select 1 from public.league_members where league_id = p_league and user_id = p_invited) then
      raise exception 'OPPONENT_NOT_IN_LEAGUE' using errcode = '22023';
    end if;
    perform private.assert_playable_rules(v_rules);
    v_minutes := 2 * (v_rules ->> 'halfMinutes')::integer;
  elsif v_minutes is null or v_minutes not between 2 and 20 then
    raise exception 'INVALID_LIVE_ROOM' using errcode = '22023';
  end if;

  perform 1 from public.profiles where id = v_uid for update; -- one after the other
  -- One invitation at a time: the new one takes the place of those nobody has come to.
  delete from public.live_rooms where host_id = v_uid and (guest_id is null or created_at < now() - interval '1 day');
  insert into public.live_rooms (host_id, invited_id, league_id, minutes) values (v_uid, p_invited, p_league, v_minutes) returning id into v_id;
  return v_id;
end;
$$;

-- Null when there is no such invitation, or it is not (or no longer) for the caller: which of these is not told.
create or replace function public.live_invitation(p_room uuid)
returns table (host_id uuid, host_username text, minutes smallint, league_name text)
language sql stable security definer set search_path = ''
as $$
  select r.host_id, h.username::text, r.minutes, l.name
    from public.live_rooms r
    join public.profiles h on h.id = r.host_id
    left join public.leagues l on l.id = r.league_id
   where r.id = p_room and private.live_room_waits(r)
     and auth.uid() is not null and r.host_id <> auth.uid() and (r.invited_id is null or r.invited_id = auth.uid());
$$;

create or replace function public.join_live_room(p_user_id uuid, p_room uuid, p_fixture jsonb, p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.live_rooms;
begin
  if jsonb_typeof(p_fixture) is distinct from 'object' or p_version is null or char_length(p_version) not between 1 and 20 then
    raise exception 'INVALID_LIVE_ROOM' using errcode = '22023';
  end if;
  select * into v_room from public.live_rooms where id = p_room for update;
  if found and v_room.guest_id = p_user_id and v_room.closed_at is null then return; end if; -- pressed twice
  if not found or not private.live_room_waits(v_room) or v_room.host_id = p_user_id or (v_room.invited_id is not null and v_room.invited_id <> p_user_id) then
    raise exception 'LIVE_ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.live_rooms set guest_id = p_user_id, fixture = p_fixture, version = p_version, joined_at = now() where id = p_room;
end;
$$;

create or replace function public.close_live_room(p_room uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.live_rooms set closed_at = now()
   where id = p_room and closed_at is null and auth.uid() in (host_id, guest_id);
$$;

-- For the policies below: is this the channel of a room the caller plays in?
create or replace function public.is_live_channel(p_topic text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case when p_topic ~ '^live:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then exists (
    select 1 from public.live_rooms
     where id = substr(p_topic, 6)::uuid and auth.uid() in (host_id, guest_id)
       and closed_at is null and created_at > now() - interval '1 day'
  ) else false end;
$$;

revoke execute on function public.open_live_room(integer, uuid, uuid), public.live_invitation(uuid), public.close_live_room(uuid),
  public.is_live_channel(text), public.join_live_room(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.open_live_room(integer, uuid, uuid), public.live_invitation(uuid), public.close_live_room(uuid),
  public.is_live_channel(text) to authenticated;
grant execute on function public.join_live_room(uuid, uuid, jsonb, text) to service_role;

-- Realtime asks these two when a device enters a private channel (reading = receiving, inserting = sending).
create policy "live: the two players receive" on realtime.messages
  for select to authenticated using (extension = 'broadcast' and (select public.is_live_channel((select realtime.topic()))));
create policy "live: the two players send" on realtime.messages
  for insert to authenticated with check (extension = 'broadcast' and (select public.is_live_channel((select realtime.topic()))));
