-- =============================================================================
-- Friends in one team: a short code for a room, for those who would rather type than open a link.
--
--   crews.code   six letters and digits, without those that look alike (I, O, 0, 1)
--   find_crew    the open room with this code. It tells no more than the link does: joining,
--                with all its checks, is still up to join_crew
-- =============================================================================

-- (32 signs: every one of them comes up equally often. A thousand million codes, and a room is open for a day at most.)
create or replace function private.crew_code()
returns text
language sql volatile set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b.bytes, i) % 32 + 1, 1), '' order by i)
    from (select extensions.gen_random_bytes(6) as bytes) b, generate_series(0, 5) i;
$$;
revoke execute on function private.crew_code() from public, anon, authenticated;

alter table public.crews add column code text not null default private.crew_code() unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$');

-- However it is typed: small letters, spaces and dashes do no harm. Null when there is no such room (any more).
create or replace function public.find_crew(p_code text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select c.id from public.crews c
   where c.code = regexp_replace(upper(left(p_code, 40)), '[^A-Z0-9]', '', 'g') and private.crew_open(c) and auth.uid() is not null;
$$;
revoke execute on function public.find_crew(text) from public, anon;
grant execute on function public.find_crew(text) to authenticated;
