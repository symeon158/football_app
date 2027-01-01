-- =============================================================================
-- Football Legends — the members of a league talk to each other, match or no match
--
--   send_league_message    a member writes
--   delete_league_message  the one who wrote it, or the league's owner
--   read_league_chat       "I have read everything up to here"
--   league_unread          how many new messages wait, league by league
--
-- The messages are rows that only members can read. Whoever has the chat open also listens to
-- the PRIVATE Realtime channel "league:<id>": the database says there "something is new" (never
-- what), and the page fetches it. Members can listen to that channel but not speak on it.
-- =============================================================================

create table public.league_messages (
  id         bigint generated always as identity primary key,
  league_id  uuid not null references public.leagues (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
create index league_messages_league_idx on public.league_messages (league_id, id desc);
create index league_messages_user_idx on public.league_messages (user_id, created_at desc);

-- Up to which message somebody has read. Everybody sees only their own.
create table public.league_reads (
  league_id uuid not null,
  user_id   uuid not null,
  read_id   bigint not null default 0,
  primary key (league_id, user_id),
  foreign key (league_id, user_id) references public.league_members (league_id, user_id) on delete cascade
);
create index league_reads_user_idx on public.league_reads (user_id);

revoke all on public.league_messages, public.league_reads from public, anon, authenticated;
grant select on public.league_messages, public.league_reads to authenticated;
alter table public.league_messages enable row level security;
alter table public.league_reads    enable row level security;
create policy "league_messages: members read" on public.league_messages
  for select to authenticated using (public.is_league_member(league_id));
create policy "league_reads: read own" on public.league_reads
  for select to authenticated using (user_id = (select auth.uid()));

-- Whoever joins can read what was said before, but it is not "new" to them.
create or replace function private.start_reading()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.league_reads (league_id, user_id, read_id)
  values (new.league_id, new.user_id, coalesce((select max(id) from public.league_messages where league_id = new.league_id), 0));
  return null;
end;
$$;
revoke execute on function private.start_reading() from public, anon, authenticated;
create trigger league_members_start_reading after insert on public.league_members
  for each row execute function private.start_reading();
insert into public.league_reads (league_id, user_id) select league_id, user_id from public.league_members;

-- ---------------------------------------------------------------- functions
create or replace function public.send_league_message(p_league uuid, p_text text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  -- One line: breaks, tabs and signs that are not seen or turn the writing around become spaces.
  v_text text := btrim(regexp_replace(left(p_text, 2000), '[[:space:][:cntrl:]\u200B\u200E\u200F\u2028-\u202E\u2066-\u2069\uFEFF]+', ' ', 'g'));
  v_id   bigint;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if not public.is_league_member(p_league) then raise exception 'LEAGUE_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_text is null or char_length(v_text) not between 1 and 300 then raise exception 'INVALID_MESSAGE' using errcode = '22023'; end if;
  perform 1 from public.profiles where id = v_uid for update; -- one after the other, or the limits could be passed
  if (select count(*) from public.league_messages where user_id = v_uid and created_at > now() - interval '10 seconds') >= 6
     or (select count(*) from public.league_messages where user_id = v_uid and created_at > now() - interval '10 minutes') >= 80 then
    raise exception 'CHAT_TOO_FAST' using errcode = 'P0001';
  end if;

  insert into public.league_messages (league_id, user_id, body) values (p_league, v_uid, v_text) returning id into v_id;
  update public.league_reads set read_id = v_id where league_id = p_league and user_id = v_uid;
  -- The last 500 stay.
  delete from public.league_messages
   where league_id = p_league
     and id <= (select id from public.league_messages where league_id = p_league order by id desc offset 500 limit 1);
  perform realtime.send(jsonb_build_object('id', v_id), 'new', 'league:' || p_league, true);
  return v_id;
end;
$$;

create or replace function public.delete_league_message(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_league uuid;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  delete from public.league_messages m
   where m.id = p_id and public.is_league_member(m.league_id)
     and (m.user_id = auth.uid() or exists (select 1 from public.leagues l where l.id = m.league_id and l.owner_id = auth.uid()))
  returning m.league_id into v_league;
  if not found then raise exception 'MESSAGE_NOT_FOUND' using errcode = 'P0002'; end if;
  perform realtime.send(jsonb_build_object('id', p_id), 'gone', 'league:' || v_league, true);
end;
$$;

create or replace function public.read_league_chat(p_league uuid, p_id bigint)
returns void
language sql security definer set search_path = ''
as $$
  -- (Never back, and never further than there is something to read.)
  update public.league_reads
     set read_id = greatest(read_id, least(p_id, (select max(id) from public.league_messages where league_id = p_league)))
   where league_id = p_league and user_id = auth.uid();
$$;

create or replace function public.league_unread()
returns table (league_id uuid, unread integer)
language sql stable security definer set search_path = ''
as $$
  select r.league_id, count(*)::integer
    from public.league_reads r
    join public.league_messages m on m.league_id = r.league_id and m.id > r.read_id and m.user_id <> r.user_id
   where r.user_id = auth.uid()
   group by r.league_id;
$$;

-- The channel of a league the caller is a member of.
create or replace function public.is_league_channel(p_topic text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case when p_topic ~ '^league:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then public.is_league_member(substr(p_topic, 8)::uuid) else false end;
$$;

revoke execute on function public.send_league_message(uuid, text), public.delete_league_message(bigint), public.read_league_chat(uuid, bigint),
  public.league_unread(), public.is_league_channel(text) from public, anon;
grant execute on function public.send_league_message(uuid, text), public.delete_league_message(bigint), public.read_league_chat(uuid, bigint),
  public.league_unread(), public.is_league_channel(text) to authenticated;

-- Listening only: there is no policy that would let a member speak here.
create policy "league chats: members listen" on realtime.messages
  for select to authenticated using (extension = 'broadcast' and (select public.is_league_channel((select realtime.topic()))));
