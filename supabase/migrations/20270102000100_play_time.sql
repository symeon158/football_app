-- =============================================================================
-- Football Legends — how long somebody plays in a day
--
-- At the first visit of the day everybody says how long they will play: some minutes, or no
-- limit. After that it can be made shorter at any time, but only once longer, by 15 minutes.
-- A parent can lay a code of four digits over it: then there is a maximum for every day, and
-- more than that needs the code.
--
--   play_time              how things stand today; also counts the seconds the game was in sight
--   choose_play_time       the answer of the day, or a shorter time later on
--   extend_play_time       15 more minutes, once a day
--   save_parent_code       a parent's code and the longest time for a day (new, or changed)
--   remove_parent_code     no code any more
--   allow_play_time        a parent gives more time, just for today
--   may_play               asked by the server before a match begins
--
-- A match that has begun is always played to its end: nothing here stops a result from being
-- recorded. The time is kept here and not in the browser, so another device or a new window
-- doesn't bring new time. What no game can prevent is a second account.
--
-- A day ends at four in the morning where the user lives: not in the middle of an evening, as
-- midnight in UTC (the day of the packs and the rewards) would for many.
--
-- A forgotten code: with every new code comes a rescue code, shown once, which opens the lock
-- as well. Whoever has lost both has to ask the owner of the game (delete the row).
-- =============================================================================

create table public.play_times (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  -- Today. `minutes`: null is no limit. `used`: seconds. `seen_at`: up to here the time is counted.
  ends_at  timestamptz,
  minutes  integer check (minutes between 0 and 1440),
  used     integer not null default 0 check (used >= 0),
  extended boolean not null default false,
  seen_at  timestamptz not null default now(),
  -- The parent's: both codes only as hashes, the longest time for a day, and where the child lives.
  code     text,
  rescue   text,
  day_max  integer check (day_max between 15 and 600),
  zone     text,
  wrong    smallint not null default 0,
  locked_until timestamptz,
  check (num_nonnulls(code, rescue, day_max) in (0, 3))
);
alter table public.play_times enable row level security;
-- (No policies: only through the functions below.)
revoke all on public.play_times from public, anon, authenticated;

-- The next four o'clock in the morning there. (What a browser calls its zone may be unknown here.)
create function private.end_of_day(p_zone text)
returns timestamptz
language plpgsql stable set search_path = ''
as $$
begin
  return (date_trunc('day', (now() at time zone coalesce(p_zone, 'UTC')) - interval '4 hours') + interval '1 day 4 hours') at time zone coalesce(p_zone, 'UTC');
exception when invalid_parameter_value then
  return private.end_of_day('UTC');
end;
$$;

-- What the user's own pages may know. (Never a hash.)
create function private.play_state(p public.play_times)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'chosen', t.today,
    'minutes', case when t.today then p.minutes end,
    'used', case when t.today then p.used else 0 end,
    'more', t.today and p.minutes is not null and not p.extended and (p.code is null or greatest(p.minutes, p.used / 60) < p.day_max),
    'code', p.code is not null,
    'max', p.day_max)
  from (select coalesce(p.ends_at > now(), false) as today) t;
$$;

-- Is this the parent? Null if so, otherwise what is wrong. Five wrong codes, and the next try is an hour away: ten
-- thousand codes would take a child months. (Tries are counted, so this must not raise: that would undo the counting.)
create function private.parent_says(p_user uuid, p_code text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_row  public.play_times;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  select * into v_row from public.play_times where user_id = p_user for update;
  if v_row.code is null then return null; end if;
  -- The rescue code is too long to be guessed, so it also opens the lock in that hour.
  if v_row.rescue = extensions.crypt(v_code, v_row.rescue) or (coalesce(v_row.locked_until, now()) <= now() and v_row.code = extensions.crypt(v_code, v_row.code)) then
    update public.play_times set wrong = 0, locked_until = null where user_id = p_user;
    return null;
  end if;
  if v_row.locked_until > now() then return 'PARENT_CODE_LOCKED'; end if;
  update public.play_times set wrong = case when wrong >= 4 then 0 else wrong + 1 end, locked_until = case when wrong >= 4 then now() + interval '1 hour' end where user_id = p_user;
  return case when v_row.wrong >= 4 then 'PARENT_CODE_LOCKED' else 'WRONG_PARENT_CODE' end;
end;
$$;

-- `p_seconds`: how long the game has been in sight on this device since it last asked. Two devices at once, or a browser
-- that counts too fast, can't use up more than the time that has really passed.
create function public.play_time(p_seconds integer default 0)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row  public.play_times;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if p_seconds > 0 then
    update public.play_times set used = used + least(p_seconds, floor(extract(epoch from now() - seen_at)))::integer, seen_at = now()
     where user_id = v_user and ends_at > now();
  end if;
  select * into v_row from public.play_times where user_id = v_user;
  return private.play_state(v_row);
end;
$$;

-- `p_minutes`: for the whole day; left out is no limit. `p_zone`: where the user is, as the browser says it.
create function public.choose_play_time(p_minutes integer default null, p_zone text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row  public.play_times;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if p_minutes not between 0 and 600 then raise exception 'INVALID_PLAY_TIME' using errcode = '22023'; end if;
  insert into public.play_times (user_id) values (v_user) on conflict do nothing;
  select * into v_row from public.play_times where user_id = v_user for update;

  if v_row.ends_at > now() then
    -- Today has its answer already (perhaps from another window): only shorter.
    if v_row.minutes is not null and (p_minutes is null or p_minutes > v_row.minutes) then
      raise exception 'PLAY_TIME_FIXED' using errcode = 'P0001';
    end if;
    update public.play_times set minutes = p_minutes where user_id = v_user returning * into v_row;
  else
    if v_row.code is not null and (p_minutes is null or p_minutes > v_row.day_max) then
      raise exception 'PARENT_CODE_NEEDED' using errcode = 'P0001';
    end if;
    -- (With a parent's code the browser can't move the morning.)
    update public.play_times
       set minutes = p_minutes, used = 0, extended = false, seen_at = now(), ends_at = private.end_of_day(case when code is null then left(p_zone, 60) else zone end)
     where user_id = v_user returning * into v_row;
  end if;
  return private.play_state(v_row);
end;
$$;

-- (Counted from now if the last match has gone over the time: otherwise they would be gone before they begin.)
create function public.extend_play_time()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row  public.play_times;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select * into v_row from public.play_times where user_id = v_user for update;
  if not (private.play_state(v_row) ->> 'more')::boolean then
    raise exception '%', case when v_row.code is null then 'PLAY_TIME_FIXED' else 'PARENT_CODE_NEEDED' end using errcode = 'P0001';
  end if;
  update public.play_times set extended = true, minutes = least(greatest(minutes, used / 60) + 15, coalesce(day_max, 1440))
   where user_id = v_user returning * into v_row;
  return private.play_state(v_row);
end;
$$;

-- ---------------------------------------------------------------- the parent
-- These three answer with how things stand, and `error` if the code was not the right one.

-- The first code is free to set; afterwards `p_old` is needed. Without `p_new` the code stays and only the time changes.
-- A new code brings a new `rescue` code, which is never shown again.
create function public.save_parent_code(p_minutes integer, p_new text default null, p_old text default null, p_zone text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_row    public.play_times;
  v_error  text;
  v_rescue text;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if p_minutes is null or p_minutes not between 15 and 600 then raise exception 'INVALID_PLAY_TIME' using errcode = '22023'; end if;
  insert into public.play_times (user_id) values (v_user) on conflict do nothing;
  select * into v_row from public.play_times where user_id = v_user for update;
  if p_new !~ '^[0-9]{4}$' or (p_new is null and v_row.code is null) then raise exception 'INVALID_PARENT_CODE' using errcode = '22023'; end if;
  v_error := private.parent_says(v_user, p_old);
  if v_error is not null then return private.play_state(v_row) || jsonb_build_object('error', v_error); end if;

  if p_new is not null then v_rescue := private.friend_code(); end if;
  -- It holds for today, too: what was chosen for longer becomes the new maximum, and so does what was the old one.
  update public.play_times
     set code = coalesce(extensions.crypt(p_new, extensions.gen_salt('bf', 8)), code),
         rescue = coalesce(extensions.crypt(v_rescue, extensions.gen_salt('bf', 8)), rescue),
         zone = coalesce(left(p_zone, 60), zone),
         minutes = case when ends_at is null or minutes < least(p_minutes, coalesce(day_max, p_minutes)) then minutes else p_minutes end,
         day_max = p_minutes
   where user_id = v_user returning * into v_row;
  return private.play_state(v_row) || jsonb_strip_nulls(jsonb_build_object('rescue', v_rescue));
end;
$$;

create function public.remove_parent_code(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_row   public.play_times;
  v_error text;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  v_error := private.parent_says(v_user, p_code);
  if v_error is null then update public.play_times set code = null, rescue = null, day_max = null, zone = null where user_id = v_user; end if;
  select * into v_row from public.play_times where user_id = v_user;
  return private.play_state(v_row) || jsonb_strip_nulls(jsonb_build_object('error', v_error));
end;
$$;

create function public.allow_play_time(p_code text, p_minutes integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_row   public.play_times;
  v_error text;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if p_minutes is null or p_minutes not between 5 and 240 then raise exception 'INVALID_PLAY_TIME' using errcode = '22023'; end if;
  select * into v_row from public.play_times where user_id = v_user for update;
  if v_row.code is null then raise exception 'INVALID_PARENT_CODE' using errcode = '22023'; end if;
  if v_row.ends_at is null or v_row.ends_at <= now() then raise exception 'PLAY_TIME_NOT_CHOSEN' using errcode = 'P0001'; end if;
  v_error := private.parent_says(v_user, p_code);
  if v_error is null then
    update public.play_times set minutes = least(1440, greatest(minutes, used / 60) + p_minutes) where user_id = v_user;
  end if;
  select * into v_row from public.play_times where user_id = v_user;
  return private.play_state(v_row) || jsonb_strip_nulls(jsonb_build_object('error', v_error));
end;
$$;

-- ------------------------------------------------------------ before a match
-- Null, or why not. The first of them is the one who asks. Whoever has not been asked today (an old page) may play,
-- unless a parent wants the question to be answered.
create function public.may_play(p_users uuid[])
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when bool_or(u.n = 1 and t.ends_at > now() and t.used >= t.minutes * 60) then 'PLAY_TIME_OVER'
    when bool_or(u.n = 1 and t.code is not null and (t.ends_at is null or t.ends_at <= now())) then 'PLAY_TIME_NOT_CHOSEN'
    when bool_or(t.ends_at > now() and t.used >= t.minutes * 60) then 'FRIEND_TIME_OVER' end
    from unnest(p_users) with ordinality u(id, n) join public.play_times t on t.user_id = u.id;
$$;

revoke all on function private.end_of_day(text), private.play_state(public.play_times), private.parent_says(uuid, text) from public, anon, authenticated;
revoke all on function public.play_time(integer), public.choose_play_time(integer, text), public.extend_play_time(), public.save_parent_code(integer, text, text, text),
  public.remove_parent_code(text), public.allow_play_time(text, integer), public.may_play(uuid[]) from public, anon, authenticated;
grant execute on function public.play_time(integer), public.choose_play_time(integer, text), public.extend_play_time(), public.save_parent_code(integer, text, text, text),
  public.remove_parent_code(text), public.allow_play_time(text, integer) to authenticated;
grant execute on function public.may_play(uuid[]) to service_role;
