-- =============================================================================
-- Football Legends — career: a player of one's own
--
-- Every user can make one footballer: name, number, position, foot, looks and a style
-- of play, which decides what he (or she) is good at in the beginning. In career matches
-- the user plays just this one, with the active squad around him. A career match is an
-- ordinary match (same coins, XP and daily limits); it also earns the player career XP,
-- and every 25 of them are a skill point to train with.
--
--   career_styles             the styles and what they start with (also shown in the UI)
--   create_career_player      one per user
--   update_career_player      name, number, position, foot and looks, at any time
--   train_career_player       spends skill points: the abilities as they shall be
--   retire_career_player      goodbye: a new one can be made
--   get_career                a manager's player and his numbers, for everybody
--   start_career_match        service role only: a match and its line in the career
--   finish_career_match       service role only: its result, and what the player did in it
--
-- Nothing here is written by the user directly. What a player has done and earned is the sum
-- of `career_matches`; there are no totals that could drift away from it.
-- =============================================================================

create table public.career_players (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null unique references public.profiles (id) on delete cascade,
  name         text not null check (char_length(name) between 2 and 14 and name = btrim(name) and name !~ '[[:cntrl:][:digit:]<>]'),
  shirt_number smallint not null check (shirt_number between 1 and 99),
  -- (Goalkeepers can't be played by hand for a whole match.)
  position     public.player_position not null check (position <> 'GK'),
  foot         public.preferred_foot not null,
  style        text not null,
  head         smallint not null check (head between 0 and 15),
  height       smallint not null check (height between 165 and 200),
  build        smallint not null check (build between 0 and 4),
  boots        smallint not null check (boots between 0 and 7),
  pace         smallint not null check (pace between 30 and 95),
  shooting     smallint not null check (shooting between 30 and 95),
  passing      smallint not null check (passing between 30 and 95),
  dribbling    smallint not null check (dribbling between 30 and 95),
  defending    smallint not null check (defending between 30 and 95),
  physicality  smallint not null check (physicality between 30 and 95),
  points_spent integer not null default 0 check (points_spent >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.career_matches (
  match_id  uuid primary key references public.matches (id) on delete cascade,
  player_id uuid not null references public.career_players (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  -- Empty until the match is over.
  rating    numeric(3, 1) check (rating between 4 and 10),
  goals     smallint not null default 0 check (goals between 0 and 20),
  assists   smallint not null default 0 check (assists between 0 and 20),
  motm      boolean not null default false,
  xp        integer not null default 0 check (xp >= 0)
);
create index career_matches_player_idx on public.career_matches (player_id);
create index career_matches_user_idx on public.career_matches (user_id);

revoke all on public.career_players, public.career_matches from public, anon, authenticated;
grant select on public.career_players, public.career_matches to authenticated;
alter table public.career_players enable row level security;
alter table public.career_matches enable row level security;
create policy "career_players: read own" on public.career_players for select to authenticated using ((select auth.uid()) = user_id);
create policy "career_matches: read own" on public.career_matches for select to authenticated using ((select auth.uid()) = user_id);

-- ------------------------------------------------------------------- styles
-- Everybody starts equally good (360 in all); the style decides at what.
create or replace function public.career_styles()
returns table (style text, pace integer, shooting integer, passing integer, dribbling integer, defending integer, physicality integer)
language sql immutable set search_path = ''
as $$
  values ('finisher',  66, 70, 56, 62, 44, 62),
         ('speedster', 74, 60, 58, 68, 44, 56),
         ('playmaker', 60, 60, 72, 68, 50, 50),
         ('engine',    62, 56, 62, 58, 60, 62),
         ('rock',      60, 44, 56, 52, 74, 74)
$$;

-- What it costs to bring an ability from one value to another: a point each up to 79, two each
-- up to 89, three each up to 95, where it ends.
create or replace function private.career_cost(p_from integer, p_to integer)
returns integer language sql immutable set search_path = ''
as $$ select coalesce(sum(case when v < 80 then 1 when v < 90 then 2 else 3 end), 0)::integer from generate_series(p_from + 1, p_to) v $$;

-- Skill points a player has earned so far.
create or replace function private.career_points(p_player uuid)
returns integer language sql stable security definer set search_path = ''
as $$ select (coalesce(sum(xp), 0) / 25)::integer from public.career_matches where player_id = p_player $$;

-- -------------------------------------------------------------- the player
create or replace function public.create_career_player(p_name text, p_number integer, p_position text, p_foot text, p_style text, p_look jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_start record;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if exists (select 1 from public.career_players where user_id = v_uid) then
    raise exception 'CAREER_EXISTS' using errcode = 'P0001';
  end if;
  select * into v_start from public.career_styles() s where s.style = p_style;
  if not found then raise exception 'INVALID_CAREER_PLAYER' using errcode = '22023'; end if;
  begin
    insert into public.career_players (user_id, name, shirt_number, position, foot, style, head, height, build, boots, pace, shooting, passing, dribbling, defending, physicality)
    values (v_uid, btrim(p_name), p_number, p_position::public.player_position, p_foot::public.preferred_foot, p_style,
            (p_look ->> 'head')::integer, (p_look ->> 'height')::integer, (p_look ->> 'build')::integer, (p_look ->> 'boots')::integer,
            v_start.pace, v_start.shooting, v_start.passing, v_start.dribbling, v_start.defending, v_start.physicality);
  exception
    when unique_violation then raise exception 'CAREER_EXISTS' using errcode = 'P0001';
    when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
      raise exception 'INVALID_CAREER_PLAYER' using errcode = '22023';
  end;
  perform private.audit(v_uid, 'career_started', jsonb_build_object('style', p_style));
end;
$$;

create or replace function public.update_career_player(p_name text, p_number integer, p_position text, p_foot text, p_look jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  begin
    update public.career_players
       set name = btrim(p_name), shirt_number = p_number, position = p_position::public.player_position, foot = p_foot::public.preferred_foot,
           head = (p_look ->> 'head')::integer, height = (p_look ->> 'height')::integer, build = (p_look ->> 'build')::integer, boots = (p_look ->> 'boots')::integer,
           updated_at = now()
     where user_id = v_uid;
  exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'INVALID_CAREER_PLAYER' using errcode = '22023';
  end;
  if not found then raise exception 'CAREER_NOT_FOUND' using errcode = 'P0002'; end if;
end;
$$;

-- `p_to`: all six abilities as they shall be. Asking for the same twice therefore costs nothing the second time.
create or replace function public.train_career_player(p_to jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_row  public.career_players;
  v_want public.career_players;
  v_cost integer;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select * into v_row from public.career_players where user_id = v_uid for update;
  if not found then raise exception 'CAREER_NOT_FOUND' using errcode = 'P0002'; end if;
  begin
    v_want.pace := (p_to ->> 'pace')::smallint;
    v_want.shooting := (p_to ->> 'shooting')::smallint;
    v_want.passing := (p_to ->> 'passing')::smallint;
    v_want.dribbling := (p_to ->> 'dribbling')::smallint;
    v_want.defending := (p_to ->> 'defending')::smallint;
    v_want.physicality := (p_to ->> 'physicality')::smallint;
  exception when others then
    raise exception 'INVALID_TRAINING' using errcode = '22023';
  end;
  -- (Nobody gets worse, nobody gets better than 95, and nothing may be left out.)
  if (v_want.pace between v_row.pace and 95 and v_want.shooting between v_row.shooting and 95 and v_want.passing between v_row.passing and 95
      and v_want.dribbling between v_row.dribbling and 95 and v_want.defending between v_row.defending and 95
      and v_want.physicality between v_row.physicality and 95) is not true then
    raise exception 'INVALID_TRAINING' using errcode = '22023';
  end if;
  v_cost := private.career_cost(v_row.pace, v_want.pace) + private.career_cost(v_row.shooting, v_want.shooting) + private.career_cost(v_row.passing, v_want.passing)
          + private.career_cost(v_row.dribbling, v_want.dribbling) + private.career_cost(v_row.defending, v_want.defending) + private.career_cost(v_row.physicality, v_want.physicality);
  if v_cost > private.career_points(v_row.id) - v_row.points_spent then
    raise exception 'NOT_ENOUGH_POINTS' using errcode = 'P0001';
  end if;
  update public.career_players
     set pace = v_want.pace, shooting = v_want.shooting, passing = v_want.passing, dribbling = v_want.dribbling,
         defending = v_want.defending, physicality = v_want.physicality, points_spent = points_spent + v_cost, updated_at = now()
   where id = v_row.id;
end;
$$;

create or replace function public.retire_career_player()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  delete from public.career_players where user_id = v_uid; -- (his matches stay in the club's records)
  if found then perform private.audit(v_uid, 'career_ended'); end if;
end;
$$;

-- A manager's player, for anybody who looks at the profile; null when there is none. The skill
-- points that are left to spend are only for the owner's eyes.
create or replace function public.get_career(p_username text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'name', c.name, 'number', c.shirt_number, 'position', c.position, 'foot', c.foot, 'style', c.style,
           'look', jsonb_build_object('head', c.head, 'height', c.height, 'build', c.build, 'boots', c.boots),
           'pace', c.pace, 'shooting', c.shooting, 'passing', c.passing, 'dribbling', c.dribbling, 'defending', c.defending, 'physicality', c.physicality,
           'since', c.created_at, 'xp', t.xp, 'played', t.played, 'won', t.won, 'drawn', t.drawn, 'lost', t.played - t.won - t.drawn,
           'goals', t.goals, 'assists', t.assists, 'motm', t.motm, 'average', t.average, 'best', t.best)
         || case when c.user_id = auth.uid() then jsonb_build_object('points', t.xp / 25 - c.points_spent) else '{}'::jsonb end
    from public.profiles p
    join public.career_players c on c.user_id = p.id
   cross join lateral (
     select count(*)::integer as played, count(*) filter (where m.home_score > m.away_score)::integer as won, count(*) filter (where m.home_score = m.away_score)::integer as drawn,
            coalesce(sum(r.goals), 0)::integer as goals, coalesce(sum(r.assists), 0)::integer as assists, count(*) filter (where r.motm)::integer as motm,
            coalesce(sum(r.xp), 0)::integer as xp, round(avg(r.rating), 1) as average, max(r.rating) as best
       from public.career_matches r join public.matches m on m.id = r.match_id
      where r.player_id = c.id and r.rating is not null
   ) t
   where auth.uid() is not null and lower(p.username) = lower(p_username)
$$;

-- ------------------------------------------------------------- the matches
create or replace function public.start_career_match(p_user_id uuid, p_team_id uuid, p_idempotency_key text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player uuid;
  v_match  uuid;
begin
  select id into v_player from public.career_players where user_id = p_user_id;
  if not found then raise exception 'CAREER_NOT_FOUND' using errcode = 'P0002'; end if;
  v_match := private.open_match(p_user_id, p_team_id, p_idempotency_key, p_payload);
  insert into public.career_matches (match_id, player_id, user_id) values (v_match, v_player, p_user_id) on conflict (match_id) do nothing;
  return v_match;
end;
$$;

-- `p_did`: {"rating": 7.4, "goals": 1, "assists": 0, "motm": false}, as the server found it when it played the match again.
-- Career XP for how he played and how it ended, more against a stronger opponent, and only in a match that is
-- rewarded at all (the daily limit). Once settled a match stays as it is.
create or replace function public.finish_career_match(p_user_id uuid, p_match uuid, p_payload jsonb, p_did jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.matches;
  v_rating numeric;
begin
  perform public.finish_match(p_user_id, p_match, p_payload); -- (locks the profile: one match at a time)
  select * into v_row from public.matches where id = p_match;
  begin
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
  return p_match;
end;
$$;

revoke execute on function private.career_cost(integer, integer), private.career_points(uuid) from public, anon, authenticated;
revoke execute on function public.career_styles(), public.create_career_player(text, integer, text, text, text, jsonb), public.update_career_player(text, integer, text, text, jsonb),
  public.train_career_player(jsonb), public.retire_career_player(), public.get_career(text) from public, anon;
grant execute on function public.career_styles(), public.create_career_player(text, integer, text, text, text, jsonb), public.update_career_player(text, integer, text, text, jsonb),
  public.train_career_player(jsonb), public.retire_career_player(), public.get_career(text) to authenticated;
revoke execute on function public.start_career_match(uuid, uuid, text, jsonb), public.finish_career_match(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.start_career_match(uuid, uuid, text, jsonb), public.finish_career_match(uuid, uuid, jsonb, jsonb) to service_role;
