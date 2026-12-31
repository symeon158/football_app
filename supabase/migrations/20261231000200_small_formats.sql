-- =============================================================================
-- Football Legends — matches of 5 v 5 and 3 v 3
--
-- A league may choose any format now: every house rule can be played. A live room
-- remembers the format its host has chosen; in a league it is the league's. Rooms and
-- leagues that exist stay as they are. web/src/lib/validation/league.ts has the same
-- checks for the forms.
-- =============================================================================
create or replace function private.assert_playable_rules(p_rules jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_rules is null or not private.valid_league_rules(p_rules) then
    raise exception 'INVALID_LEAGUE_RULES' using errcode = '22023';
  end if;
end;
$$;

alter table public.live_rooms add column format text not null default '11v11' check (format in ('3v3', '5v5', '11v11'));

-- One more parameter makes it another function: the old one has to go. Without the
-- parameter it does what the old one did, so pages from before keep working.
drop function public.open_live_room(integer, uuid, uuid);
create function public.open_live_room(p_minutes integer default null, p_league uuid default null, p_invited uuid default null, p_format text default '11v11')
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
    v_format := v_rules ->> 'format';
  elsif v_minutes is null or v_minutes not between 2 and 20 or v_format is null or v_format not in ('3v3', '5v5', '11v11') then
    raise exception 'INVALID_LIVE_ROOM' using errcode = '22023';
  end if;

  perform 1 from public.profiles where id = v_uid for update; -- one after the other
  -- One invitation at a time: the new one takes the place of those nobody has come to.
  delete from public.live_rooms where host_id = v_uid and (guest_id is null or created_at < now() - interval '1 day');
  insert into public.live_rooms (host_id, invited_id, league_id, minutes, format) values (v_uid, p_invited, p_league, v_minutes, v_format) returning id into v_id;
  return v_id;
end;
$$;

-- The one who has the link hears the format, too. (More columns: another function again.)
drop function public.live_invitation(uuid);
create function public.live_invitation(p_room uuid)
returns table (host_id uuid, host_username text, minutes smallint, league_name text, format text)
language sql stable security definer set search_path = ''
as $$
  select r.host_id, h.username::text, r.minutes, l.name, r.format
    from public.live_rooms r
    join public.profiles h on h.id = r.host_id
    left join public.leagues l on l.id = r.league_id
   where r.id = p_room and private.live_room_waits(r)
     and auth.uid() is not null and r.host_id <> auth.uid() and (r.invited_id is null or r.invited_id = auth.uid());
$$;

revoke execute on function public.open_live_room(integer, uuid, uuid, text), public.live_invitation(uuid) from public, anon, authenticated;
grant execute on function public.open_live_room(integer, uuid, uuid, text), public.live_invitation(uuid) to authenticated;
