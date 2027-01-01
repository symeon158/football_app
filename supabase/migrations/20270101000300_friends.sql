-- =============================================================================
-- Football Legends — friends
--
-- Two ways to become friends:
--   * a friend code (or the link with it). Whoever gives it to somebody wants them as a
--     friend, so using it is enough: both are friends at once. A new code makes the old one
--     useless
--   * a manager's name. That is a request, and the other one answers it. Whoever is refused
--     is not told, and can't ask again
-- Whoever ends a friendship is left in peace, too: the other one gets no further with the code
-- or the name. They themselves can change their mind at any time.
--
--   my_friend_code, renew_friend_code     my code
--   friend_invitation, add_friend         whose code is this; we are friends
--   ask_friend, answer_friend             the request and its answer
--   remove_friend                         not friends any more, or a request taken back
--   get_friends, get_friend_requests, friend_suggestions, friend_state     what the pages show
--
-- What friends can do with one tap: invite each other into a league or into a career room
-- (invite_friend), and to a live match (open_live_room, which until now needed a league for
-- that). my_news tells every page what is waiting.
-- =============================================================================

-- Once per pair, the smaller id first.
create table public.friendships (
  user_a     uuid not null references public.profiles (id) on delete cascade,
  user_b     uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
create index friendships_b_idx on public.friendships (user_b);

create table public.friend_requests (
  from_id     uuid not null references public.profiles (id) on delete cascade,
  to_id       uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  declined_at timestamptz,
  -- Never asked: `to_id` has ended the friendship, and `from_id` can't simply come back.
  ended       boolean not null default false,
  primary key (from_id, to_id),
  check (not ended or declined_at is not null),
  check (from_id <> to_id)
);
create index friend_requests_to_idx on public.friend_requests (to_id) where declined_at is null;

-- (32 signs, eight of them: a million million codes.)
create or replace function private.friend_code()
returns text
language sql volatile set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b.bytes, i) % 32 + 1, 1), '' order by i)
    from (select extensions.gen_random_bytes(8) as bytes) b, generate_series(0, 7) i;
$$;
create table public.friend_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code    text not null default private.friend_code() unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$')
);

-- An invitation into a league or a career room. (A live match keeps its own in live_rooms.invited_id.)
create table public.friend_invites (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid not null references public.profiles (id) on delete cascade,
  to_id      uuid not null references public.profiles (id) on delete cascade,
  league_id  uuid references public.leagues (id) on delete cascade,
  crew_id    uuid references public.crews (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (from_id <> to_id),
  check (num_nonnulls(league_id, crew_id) = 1),
  unique nulls not distinct (to_id, league_id, crew_id)
);
create index friend_invites_from_idx on public.friend_invites (from_id);
create index friend_invites_league_idx on public.friend_invites (league_id) where league_id is not null;
create index friend_invites_crew_idx on public.friend_invites (crew_id) where crew_id is not null;

-- No policies: everything about friends goes through the functions below, which tell everybody
-- only what concerns them (and never that somebody refused).
revoke all on public.friendships, public.friend_requests, public.friend_codes, public.friend_invites from public, anon, authenticated;
alter table public.friendships     enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friend_codes    enable row level security;
alter table public.friend_invites  enable row level security;

-- ------------------------------------------------------------------- helpers
create or replace function private.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.friendships where user_a = least(a, b) and user_b = greatest(a, b)) $$;

create or replace function public.friend_limits()
returns table (friends integer, requests integer)
language sql immutable set search_path = ''
as $$ select 200, 30 $$;

-- Both locks in the same order everywhere, so two who add each other at the same moment wait and don't block.
create or replace function private.befriend(a uuid, b uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.profiles where id in (a, b) order by id for update;
  if private.are_friends(a, b) then return; end if;
  if exists (select 1 from unnest(array[a, b]) u(id) where (select count(*) from public.friendships where u.id in (user_a, user_b)) >= (select friends from public.friend_limits())) then
    raise exception 'FRIENDS_FULL' using errcode = 'P0001';
  end if;
  insert into public.friendships (user_a, user_b) values (least(a, b), greatest(a, b));
  delete from public.friend_requests where (from_id = a and to_id = b) or (from_id = b and to_id = a);
end;
$$;

-- ---------------------------------------------------------------- my code
create or replace function public.my_friend_code()
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_code text;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  insert into public.friend_codes (user_id) values (v_uid) on conflict (user_id) do nothing;
  select code into v_code from public.friend_codes where user_id = v_uid;
  return v_code;
end;
$$;

create or replace function public.renew_friend_code()
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_code text;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  insert into public.friend_codes as c (user_id) values (v_uid)
    on conflict (user_id) do update set code = private.friend_code() returning c.code into v_code;
  return v_code;
end;
$$;

-- However it is typed: small letters, spaces and dashes do no harm. Nobody's for those this manager has left.
create or replace function private.friend_by_code(p_code text, p_for uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select c.user_id from public.friend_codes c
   where c.code = regexp_replace(upper(left(p_code, 40)), '[^A-Z0-9]', '', 'g')
     and not exists (select 1 from public.friend_requests r where r.from_id = p_for and r.to_id = c.user_id and r.ended);
$$;

-- Whose code is this? Nothing when it is nobody's.
create or replace function public.friend_invitation(p_code text)
returns table (username text, display_name text, avatar_key text, level integer, mine boolean, friends boolean)
language sql stable security definer set search_path = ''
as $$
  select p.username::text, p.display_name, p.avatar_key, p.level::integer, p.id = auth.uid(), private.are_friends(p.id, auth.uid())
    from public.profiles p where p.id = private.friend_by_code(p_code, auth.uid()) and auth.uid() is not null;
$$;

-- Returns the new friend's name.
create or replace function public.add_friend(p_code text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_who uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  v_who := private.friend_by_code(p_code, v_uid);
  if v_who is null then raise exception 'FRIEND_CODE_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_who = v_uid then raise exception 'CANNOT_BEFRIEND_SELF' using errcode = '22023'; end if;
  perform private.befriend(v_uid, v_who);
  return (select username::text from public.profiles where id = v_who);
end;
$$;

-- -------------------------------------------------------------- by name
-- 'friends' when the other one has asked as well, otherwise 'asked'.
create or replace function public.ask_friend(p_username text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_who uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select id into v_who from public.profiles where lower(username::text) = lower(btrim(left(p_username, 40), ' @'));
  if not found then raise exception 'MANAGER_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_who = v_uid then raise exception 'CANNOT_BEFRIEND_SELF' using errcode = '22023'; end if;
  perform 1 from public.profiles where id in (v_uid, v_who) order by id for update;
  if private.are_friends(v_uid, v_who) then return 'friends'; end if;
  if exists (select 1 from public.friend_requests where from_id = v_who and to_id = v_uid and declined_at is null) then
    perform private.befriend(v_uid, v_who);
    return 'friends';
  end if;
  if not exists (select 1 from public.friend_requests where from_id = v_uid and to_id = v_who) then
    if (select count(*) from public.friend_requests where from_id = v_uid and (declined_at is null or created_at > now() - interval '1 day')) >= (select requests from public.friend_limits()) then
      raise exception 'TOO_MANY_REQUESTS' using errcode = 'P0001';
    end if;
    insert into public.friend_requests (from_id, to_id) values (v_uid, v_who);
  else
    -- Asked before, and refused or not answered yet: nobody hears of it again, and it sounds the same.
    update public.friend_requests set ended = false where from_id = v_uid and to_id = v_who and ended;
  end if;
  return 'asked';
end;
$$;

create or replace function public.answer_friend(p_user uuid, p_yes boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if private.are_friends(v_uid, p_user) then return; end if; -- pressed twice
  perform 1 from public.friend_requests where from_id = p_user and to_id = v_uid and declined_at is null;
  if not found then raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  if coalesce(p_yes, false) then
    perform private.befriend(v_uid, p_user);
  else
    update public.friend_requests set declined_at = now() where from_id = p_user and to_id = v_uid;
  end if;
end;
$$;

create or replace function public.remove_friend(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  delete from public.friendships where user_a = least(v_uid, p_user) and user_b = greatest(v_uid, p_user);
  if found then
    insert into public.friend_requests (from_id, to_id, declined_at, ended) values (p_user, v_uid, now(), true)
      on conflict (from_id, to_id) do update set declined_at = now(), ended = true;
    delete from public.friend_invites where (from_id = v_uid and to_id = p_user) or (from_id = p_user and to_id = v_uid);
  else
    delete from public.friend_requests where from_id = v_uid and to_id = p_user and declined_at is null; -- my own, taken back
  end if;
end;
$$;

-- ---------------------------------------------------------- what the pages show
create or replace function public.get_friends()
returns table (user_id uuid, username text, display_name text, avatar_key text, level integer, since timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.username::text, p.display_name, p.avatar_key, p.level::integer, f.created_at
    from public.friendships f join public.profiles p on p.id = case when f.user_a = auth.uid() then f.user_b else f.user_a end
   where auth.uid() in (f.user_a, f.user_b)
   order by lower(coalesce(p.display_name, p.username::text));
$$;

-- `incoming`: they have asked me. Otherwise I am waiting for an answer.
create or replace function public.get_friend_requests()
returns table (user_id uuid, username text, display_name text, avatar_key text, level integer, created_at timestamptz, incoming boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.username::text, p.display_name, p.avatar_key, p.level::integer, r.created_at, r.to_id = auth.uid()
    from public.friend_requests r join public.profiles p on p.id = case when r.to_id = auth.uid() then r.from_id else r.to_id end
   where (r.from_id = auth.uid() and not r.ended) or (r.to_id = auth.uid() and r.declined_at is null)
   order by r.created_at desc;
$$;

-- Managers I have met: in a league, in a live match, in a career room. Nobody who has asked, was asked or has been left.
create or replace function public.friend_suggestions()
returns table (user_id uuid, username text, display_name text, avatar_key text, level integer, league text)
language sql stable security definer set search_path = ''
as $$
  with met as (
    select m.user_id as id, l.name as league, m.joined_at as at
      from public.league_members mine
      join public.league_members m on m.league_id = mine.league_id
      join public.leagues l on l.id = m.league_id
     where mine.user_id = auth.uid()
    union all
    select case when r.host_id = auth.uid() then r.guest_id else r.host_id end, null, r.joined_at
      from public.live_rooms r where auth.uid() in (r.host_id, r.guest_id) and r.guest_id is not null
    union all
    select u.id, null, c.started_at
      from public.crew_matches c cross join lateral unnest(c.players) u(id) where auth.uid() = any (c.players)
  )
  select p.id, p.username::text, p.display_name, p.avatar_key, p.level::integer, max(met.league)
    from met join public.profiles p on p.id = met.id
   where p.id <> auth.uid() and not private.are_friends(p.id, auth.uid())
     and not exists (select 1 from public.friend_requests r where (r.from_id = p.id and r.to_id = auth.uid()) or (r.from_id = auth.uid() and r.to_id = p.id))
   group by p.id
   order by max(met.at) desc
   limit 12;
$$;

-- For the button on a manager's page: 'me', 'friends', 'asked' (I have), 'asks' (they have) or 'none'.
create or replace function public.friend_state(p_username text)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
      when p.id = auth.uid() then 'me'
      when private.are_friends(p.id, auth.uid()) then 'friends'
      when exists (select 1 from public.friend_requests where from_id = p.id and to_id = auth.uid() and declined_at is null) then 'asks'
      when exists (select 1 from public.friend_requests where from_id = auth.uid() and to_id = p.id and not ended) then 'asked'
      else 'none' end
    from public.profiles p where lower(p.username::text) = lower(p_username) and auth.uid() is not null;
$$;

-- --------------------------------------------------------------- invitations
create or replace function public.invite_friend(p_user uuid, p_league uuid default null, p_crew uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_crew public.crews;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if num_nonnulls(p_league, p_crew) <> 1 then raise exception 'INVALID_INVITATION' using errcode = '22023'; end if;
  if p_user is null or not private.are_friends(v_uid, p_user) then raise exception 'NOT_FRIENDS' using errcode = '42501'; end if;
  if p_league is not null then
    if not public.is_league_member(p_league) then raise exception 'LEAGUE_NOT_FOUND' using errcode = 'P0002'; end if;
    if exists (select 1 from public.league_members where league_id = p_league and user_id = p_user) then return; end if;
  else
    select * into v_crew from public.crews where id = p_crew;
    if not found or not private.crew_open(v_crew) or not public.is_crew_member(p_crew) then raise exception 'CREW_NOT_FOUND' using errcode = 'P0002'; end if;
    if exists (select 1 from public.crew_members where crew_id = p_crew and user_id = p_user) then return; end if;
    if not exists (select 1 from public.career_players where user_id = p_user) then raise exception 'FRIEND_HAS_NO_PLAYER' using errcode = 'P0002'; end if;
  end if;
  insert into public.friend_invites (from_id, to_id, league_id, crew_id) values (v_uid, p_user, p_league, p_crew)
    on conflict (to_id, league_id, crew_id) do update set from_id = v_uid, created_at = now();
end;
$$;

create or replace function public.dismiss_invitation(p_id uuid)
returns void
language sql security definer set search_path = ''
as $$ delete from public.friend_invites where id = p_id and to_id = auth.uid() $$;

-- What waits for me. `kind`: 'live' (`target`: the room), 'crew' (the crew) or 'league'. `id`: for dismiss_invitation; null for a live match, which goes by itself.
create or replace function public.my_invitations()
returns table (kind text, target uuid, id uuid, host text, minutes integer, format text, league text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select * from (
    select 'live', r.id, null::uuid, h.username::text, r.minutes::integer, r.format, l.name, r.created_at
      from public.live_rooms r join public.profiles h on h.id = r.host_id left join public.leagues l on l.id = r.league_id
     where r.invited_id = auth.uid() and private.live_room_waits(r)
    union all
    select 'crew', c.id, i.id, h.username::text, c.minutes::integer, c.format, null, i.created_at
      from public.friend_invites i join public.crews c on c.id = i.crew_id join public.profiles h on h.id = i.from_id
     where i.to_id = auth.uid() and private.crew_open(c) and not public.is_crew_member(c.id)
    union all
    select 'league', l.id, i.id, h.username::text, null, null, l.name, i.created_at
      from public.friend_invites i join public.leagues l on l.id = i.league_id join public.profiles h on h.id = i.from_id
     where i.to_id = auth.uid() and i.created_at > now() - interval '30 days' and not public.is_league_member(l.id)
  ) x (kind, target, id, host, minutes, format, league, created_at)
  order by x.created_at desc limit 10;
$$;

-- For every page at once: friend requests, new messages in the leagues, invitations.
create or replace function public.my_news()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'requests', (select count(*) from public.friend_requests where to_id = auth.uid() and declined_at is null),
    'messages', (select coalesce(sum(unread), 0) from public.league_unread()),
    'invitations', (select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at desc), '[]') from public.my_invitations() i));
$$;

-- -------------------------------------------- a live match against a friend
-- Until now only members of a league could be invited by name.
alter table public.live_rooms drop constraint live_rooms_check2;
alter table public.live_rooms add constraint live_rooms_league_check check (league_id is null or invited_id is not null);

-- As before (20261231000200_small_formats.sql), and `p_invited` without a league: one of the caller's friends.
create or replace function public.open_live_room(p_minutes integer default null, p_league uuid default null, p_invited uuid default null, p_format text default '11v11')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_minutes integer := p_minutes;
  v_format  text := p_format;
  v_rules   jsonb;
  v_id      uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if p_league is not null and p_invited is null then raise exception 'INVALID_LIVE_ROOM' using errcode = '22023'; end if;
  if p_league is not null then
    select rules into v_rules from public.leagues where id = p_league;
    if not found or not public.is_league_member(p_league) then raise exception 'LEAGUE_NOT_FOUND' using errcode = 'P0002'; end if;
    if p_invited = v_uid then raise exception 'CANNOT_CHALLENGE_SELF' using errcode = '22023'; end if;
    if not exists (select 1 from public.league_members where league_id = p_league and user_id = p_invited) then
      raise exception 'OPPONENT_NOT_IN_LEAGUE' using errcode = '22023';
    end if;
    perform private.assert_playable_rules(v_rules);
    v_minutes := 2 * (v_rules ->> 'halfMinutes')::integer;
    v_format := v_rules ->> 'format';
  elsif v_minutes is null or v_minutes not between 2 and 20 or v_format is null or v_format not in ('3v3', '5v5', '11v11') then
    raise exception 'INVALID_LIVE_ROOM' using errcode = '22023';
  elsif p_invited is not null and not private.are_friends(v_uid, p_invited) then
    raise exception 'NOT_FRIENDS' using errcode = '42501';
  end if;

  perform 1 from public.profiles where id = v_uid for update; -- one after the other
  -- One invitation at a time: the new one takes the place of those nobody has come to.
  delete from public.live_rooms where host_id = v_uid and (guest_id is null or created_at < now() - interval '1 day');
  insert into public.live_rooms (host_id, invited_id, league_id, minutes, format) values (v_uid, p_invited, p_league, v_minutes, v_format) returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- privileges
revoke execute on function private.friend_code(), private.are_friends(uuid, uuid), private.befriend(uuid, uuid), private.friend_by_code(text, uuid) from public, anon, authenticated;
revoke execute on function public.friend_limits(), public.my_friend_code(), public.renew_friend_code(), public.friend_invitation(text), public.add_friend(text),
  public.ask_friend(text), public.answer_friend(uuid, boolean), public.remove_friend(uuid), public.get_friends(), public.get_friend_requests(),
  public.friend_suggestions(), public.friend_state(text), public.invite_friend(uuid, uuid, uuid), public.dismiss_invitation(uuid), public.my_invitations(), public.my_news() from public, anon;
grant execute on function public.friend_limits(), public.my_friend_code(), public.renew_friend_code(), public.friend_invitation(text), public.add_friend(text),
  public.ask_friend(text), public.answer_friend(uuid, boolean), public.remove_friend(uuid), public.get_friends(), public.get_friend_requests(),
  public.friend_suggestions(), public.friend_state(text), public.invite_friend(uuid, uuid, uuid), public.dismiss_invitation(uuid), public.my_invitations(), public.my_news() to authenticated;
