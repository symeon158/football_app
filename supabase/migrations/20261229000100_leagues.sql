-- =============================================================================
-- Football Legends — leagues with house rules
--
-- A league is a group of friends who play each other by the same rules. Its owner
-- chooses the rules, and may change them only until the league's first match.
--
--   create_league      a new league; its owner is the first member
--   set_league_rules   owner only, before the first match
--   join_league        with the league's id, which works as the invitation code
--   league_started     whether the rules are fixed (members only)
--   start_match        now takes an optional league_id. The match must carry a copy
--                      of the league's rules, so it is always replayed with the rules
--                      it was played with
--
-- Two different checks: valid_league_rules() says what a rules object looks like;
-- assert_playable_rules() lets through only what the match can already do. The second
-- one is loosened when the match learns something new. web/src/lib/validation/league.ts
-- has the same two checks for the forms; this file is the one that counts.
-- =============================================================================

-- -------------------------------------------------------------------- rules
-- Exactly these six keys with these values. Compared as jsonb, so a "5" is not a 5.
create or replace function private.valid_league_rules(p_rules jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_rules) = 'object' then coalesce(
    p_rules - array['format', 'halfMinutes', 'offside', 'goldenGoal', 'firstTo', 'homePitch'] = '{}'::jsonb
    and p_rules -> 'format' in ('"3v3"'::jsonb, '"5v5"'::jsonb, '"11v11"'::jsonb)
    and p_rules -> 'halfMinutes' in (select to_jsonb(n) from generate_series(1, 10) n)
    and jsonb_typeof(p_rules -> 'offside') = 'boolean'
    and jsonb_typeof(p_rules -> 'goldenGoal') = 'boolean'
    and p_rules -> 'firstTo' in (select to_jsonb(n) from generate_series(0, 20) n)
    and p_rules -> 'homePitch' in ('"grass"'::jsonb, '"street"'::jsonb),
  false) else false end;
$$;

-- What the match can't do yet is refused, never quietly ignored. (homePitch is let through
-- although it has no effect: it is only shown, and the ball rolls the same on both.)
create or replace function private.assert_playable_rules(p_rules jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_rule text;
begin
  if p_rules is null or not private.valid_league_rules(p_rules) then
    raise exception 'INVALID_LEAGUE_RULES' using errcode = '22023';
  end if;
  v_rule := case
    when p_rules -> 'format' <> '"11v11"'::jsonb then 'format'
    when p_rules -> 'offside' <> 'false'::jsonb then 'offside'
    when p_rules -> 'goldenGoal' <> 'false'::jsonb then 'goldenGoal'
    when p_rules -> 'firstTo' <> '0'::jsonb then 'firstTo'
  end;
  if v_rule is not null then
    raise exception 'LEAGUE_RULE_NOT_SUPPORTED' using errcode = '22023', detail = v_rule;
  end if;
end;
$$;

revoke execute on function private.valid_league_rules(jsonb), private.assert_playable_rules(jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------------- tables
create table public.leagues (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 3 and 30),
  rules      jsonb not null check (private.valid_league_rules(rules)),
  created_at timestamptz not null default now()
);
create index leagues_owner_idx on public.leagues (owner_id);

create table public.league_members (
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);
create index league_members_user_idx on public.league_members (user_id);

alter table public.matches
  add column league_id uuid references public.leagues (id) on delete set null;
create index matches_league_idx on public.matches (league_id) where league_id is not null;

-- ---------------------------------------------------------------- privileges
-- Members read; nobody writes except through the functions below.
revoke all on public.leagues, public.league_members from public, anon, authenticated;
grant select on public.leagues, public.league_members to authenticated;
alter table public.leagues        enable row level security;
alter table public.league_members enable row level security;

-- Only ever about the caller. (A policy on league_members that read league_members
-- itself would go round in circles.)
create or replace function public.is_league_member(p_league uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.league_members where league_id = p_league and user_id = auth.uid());
$$;

create policy "leagues: members read" on public.leagues
  for select to authenticated using (public.is_league_member(id));
create policy "league_members: members read" on public.league_members
  for select to authenticated using (public.is_league_member(league_id));

-- ---------------------------------------------------------------- functions
create or replace function public.league_limits()
returns table (owned_per_manager integer, members integer)
language sql immutable set search_path = ''
as $$ select 5, 20 $$;

create or replace function public.create_league(p_name text, p_rules jsonb)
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
  if p_name is null or char_length(btrim(p_name)) not between 3 and 30 then
    raise exception 'INVALID_LEAGUE_NAME' using errcode = '22023';
  end if;
  perform private.assert_playable_rules(p_rules);
  perform 1 from public.profiles where id = v_uid for update; -- two at once can't slip past the limit
  if (select count(*) from public.leagues where owner_id = v_uid) >= (select owned_per_manager from public.league_limits()) then
    raise exception 'LEAGUE_LIMIT_REACHED' using errcode = 'P0001';
  end if;

  insert into public.leagues (owner_id, name, rules) values (v_uid, btrim(p_name), p_rules) returning id into v_id;
  insert into public.league_members (league_id, user_id) values (v_id, v_uid);
  perform private.audit(v_uid, 'league_created', jsonb_build_object('league_id', v_id, 'rules', p_rules));
  return v_id;
end;
$$;

create or replace function public.set_league_rules(p_league uuid, p_rules jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  -- The lock makes a kick-off that is under way (start_match) finish first, or wait.
  select owner_id into v_owner from public.leagues where id = p_league for update;
  if not found or not public.is_league_member(p_league) then
    raise exception 'LEAGUE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_owner <> v_uid then raise exception 'NOT_LEAGUE_OWNER' using errcode = '42501'; end if;
  perform private.assert_playable_rules(p_rules);
  if exists (select 1 from public.matches where league_id = p_league) then
    raise exception 'LEAGUE_STARTED' using errcode = 'P0001';
  end if;

  update public.leagues set rules = p_rules where id = p_league;
  perform private.audit(v_uid, 'league_rules_changed', jsonb_build_object('league_id', p_league, 'rules', p_rules));
end;
$$;

create or replace function public.join_league(p_league uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  perform 1 from public.profiles where id = v_uid for update; -- same order of locks as start_match
  perform 1 from public.leagues where id = p_league for update;
  if not found then raise exception 'LEAGUE_NOT_FOUND' using errcode = 'P0002'; end if;
  if public.is_league_member(p_league) then return p_league; end if;
  if (select count(*) from public.league_members where league_id = p_league) >= (select members from public.league_limits()) then
    raise exception 'LEAGUE_FULL' using errcode = 'P0001';
  end if;
  insert into public.league_members (league_id, user_id) values (p_league, v_uid);
  perform private.audit(v_uid, 'league_joined', jsonb_build_object('league_id', p_league));
  return p_league;
end;
$$;

-- Members can't read each other's matches, but everybody may know that the rules are fixed.
create or replace function public.league_started(p_league uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_league_member(p_league) and exists (select 1 from public.matches where league_id = p_league);
$$;

revoke execute on function public.is_league_member(uuid), public.league_limits(), public.create_league(text, jsonb),
  public.set_league_rules(uuid, jsonb), public.join_league(uuid), public.league_started(uuid)
  from public, anon;
grant execute on function public.is_league_member(uuid), public.league_limits(), public.create_league(text, jsonb),
  public.set_league_rules(uuid, jsonb), public.join_league(uuid), public.league_started(uuid)
  to authenticated;

-- ----------------------------------------------------------- open (kick-off)
-- As before (20261126000100_live_matches.sql), plus the optional payload key league_id.
create or replace function private.open_match(
  p_user_id         uuid,
  p_team_id         uuid,
  p_idempotency_key text,
  p_payload         jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing   uuid;
  v_match      uuid;
  v_difficulty text := p_payload ->> 'difficulty';
  v_today      int;
  v_last       timestamptz;
  v_limits     record;
  v_opponent   uuid;
  v_opp_team   uuid;
  v_league     uuid;
  v_rules      jsonb;
begin
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{8,100}$' then
    raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = '22023';
  end if;

  -- Serialise this user's matches (cooldown, daily counts, rewards).
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select id into v_existing from public.matches where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    return v_existing;
  end if;

  if not exists (select 1 from public.teams where id = p_team_id and user_id = p_user_id) then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  begin
    v_opponent := nullif(p_payload ->> 'opponent_user_id', '')::uuid;
    v_opp_team := nullif(p_payload ->> 'opponent_team_id', '')::uuid;
    v_league   := nullif(p_payload ->> 'league_id', '')::uuid;
  exception when others then
    raise exception 'INVALID_MATCH' using errcode = '22023';
  end;
  if v_difficulty not in ('easy', 'normal', 'hard')
     or (p_payload ->> 'tactic') not in ('balanced', 'attacking', 'defensive')
     or (p_payload ->> 'seed') is null or (p_payload ->> 'engine_version') is null then
    raise exception 'INVALID_MATCH' using errcode = '22023';
  end if;

  -- Friend match: a real, different manager's own squad; always "normal" rewards.
  if v_opponent is not null or v_opp_team is not null then
    if v_opponent is null or v_opp_team is null then
      raise exception 'INVALID_MATCH' using errcode = '22023';
    end if;
    if v_opponent = p_user_id then
      raise exception 'CANNOT_CHALLENGE_SELF' using errcode = '22023';
    end if;
    if not exists (select 1 from public.teams where id = v_opp_team and user_id = v_opponent) then
      raise exception 'OPPONENT_NOT_FOUND' using errcode = 'P0002';
    end if;
    v_difficulty := 'normal';
  end if;

  -- League match: between two members, and the match carries the league's rules as they are now.
  if v_league is not null then
    -- The lock keeps the owner from changing the rules until this match is stored.
    select rules into v_rules from public.leagues where id = v_league for share;
    if not found or not exists (select 1 from public.league_members where league_id = v_league and user_id = p_user_id) then
      raise exception 'LEAGUE_NOT_FOUND' using errcode = 'P0002';
    end if;
    if v_opponent is null or not exists (select 1 from public.league_members where league_id = v_league and user_id = v_opponent) then
      raise exception 'OPPONENT_NOT_IN_LEAGUE' using errcode = '22023';
    end if;
    perform private.assert_playable_rules(v_rules);
    if p_payload -> 'team_snapshot' -> 'rules' is distinct from v_rules then
      raise exception 'LEAGUE_RULES_CHANGED' using errcode = 'P0001';
    end if;
  end if;

  select * into v_limits from public.match_limits();
  select max(created_at) into v_last from public.matches where user_id = p_user_id;
  if v_last is not null and v_last > now() - make_interval(secs => v_limits.cooldown_seconds) then
    raise exception 'MATCH_COOLDOWN' using errcode = 'P0001';
  end if;
  select count(*) into v_today
    from public.matches
   where user_id = p_user_id and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  if v_today >= v_limits.max_per_day then
    raise exception 'MATCH_DAILY_LIMIT' using errcode = 'P0001';
  end if;

  insert into public.matches (
    user_id, team_id, team_snapshot, opponent_name, opponent_rating, tactic, seed, engine_version,
    status, stats, difficulty, idempotency_key, rewarded, opponent_user_id, opponent_team_id, league_id
  ) values (
    p_user_id, p_team_id, coalesce(p_payload -> 'team_snapshot', '{}'::jsonb),
    left(coalesce(p_payload ->> 'opponent_name', 'Opponent'), 60),
    least(99, greatest(0, coalesce((p_payload ->> 'opponent_rating')::int, 0))),
    (p_payload ->> 'tactic')::public.match_tactic, (p_payload ->> 'seed')::bigint, left(p_payload ->> 'engine_version', 20),
    'in_progress', coalesce(p_payload -> 'stats', '{}'::jsonb), v_difficulty, p_idempotency_key, false, v_opponent, v_opp_team, v_league
  ) returning id into v_match;

  perform private.audit(p_user_id, 'match_started', jsonb_build_object('match_id', v_match, 'opponent_user_id', v_opponent, 'league_id', v_league));
  return v_match;
end;
$$;

revoke execute on function private.open_match(uuid, uuid, text, jsonb) from public, anon, authenticated;
