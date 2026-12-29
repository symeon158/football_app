-- The results behind a league's table: which match counts, and who sees what of it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email, raw_user_meta_data)
select format('cbcbcbcb-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid, u || '@example.test', jsonb_build_object('username', u)
  from (values (1, 'lou'), (2, 'max'), (3, 'ann'), (4, 'eve')) v(n, u);  -- eve is a stranger

create function pg_temp.id(n int) returns uuid language sql immutable as $$ select format('cbcbcbcb-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.id(n)), true) $$;

insert into public.leagues (id, owner_id, name, rules)
select ('cbcbcbcb-1111-0000-0000-00000000000' || n)::uuid, pg_temp.id(1), 'League ' || n, '{"format":"11v11","halfMinutes":3,"offside":false,"goldenGoal":false,"firstTo":0,"homePitch":"grass"}'
  from generate_series(1, 2) n;
insert into public.league_members (league_id, user_id) select l.id, pg_temp.id(n) from public.leagues l, generate_series(1, 3) n where l.owner_id = pg_temp.id(1);

-- A match n minutes after noon; without a score it is unfinished.
create function pg_temp.game(p_id int, p_home int, p_away int, p_minute int, p_h int, p_a int, p_league int default 1) returns void language sql as $$
  insert into public.matches (id, user_id, opponent_user_id, league_id, opponent_name, opponent_rating, tactic, seed, engine_version, status, home_score, away_score, created_at, completed_at)
  values (('cbcbcbcb-2222-0000-0000-' || lpad(p_id::text, 12, '0'))::uuid, pg_temp.id(p_home), pg_temp.id(p_away), ('cbcbcbcb-1111-0000-0000-00000000000' || p_league)::uuid, 'X', 60, 'balanced', 1, 'play-test',
          case when p_h is null then 'in_progress' else 'completed' end::public.match_status, coalesce(p_h, 0), coalesce(p_a, 0),
          '2026-12-01 12:00+00'::timestamptz + make_interval(mins => p_minute), case when p_h is not null then '2026-12-01 12:30+00'::timestamptz + make_interval(mins => p_minute) end) $$;
select pg_temp.game(1, 1, 2, 0, 0, 2);       -- lou loses at home to max …
select pg_temp.game(2, 1, 2, 10, 5, 0);      -- … and the second try doesn't count
select pg_temp.game(3, 2, 1, 20, 1, 1);      -- the return match does
select pg_temp.game(4, 3, 1, 30, null, null);-- ann left this one …
select pg_temp.game(5, 3, 1, 40, 4, 0);      -- … and can't get round it with another
select pg_temp.game(6, 2, 3, 50, 3, 0, 2);   -- another league
insert into public.matches (user_id, opponent_user_id, opponent_name, opponent_rating, tactic, seed, engine_version, status, home_score, completed_at)
values (pg_temp.id(2), pg_temp.id(3), 'X', 60, 'balanced', 1, 'play-test', 'completed', 9, now()); -- outside any league

select ok(not has_function_privilege('anon', 'public.league_results(uuid)', 'execute'), 'not for visitors');
select ok(has_function_privilege('authenticated', 'public.league_results(uuid)', 'execute'), 'for signed-in users');
select ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.league_results(uuid)'::regprocedure), 'with a fixed search_path');

create function pg_temp.results() returns table (h int, a int, played boolean, hg smallint, ag smallint, m int) language sql as $$
  select right(home_id::text, 2)::int, right(away_id::text, 2)::int, r.played, home_goals, away_goals, right(match_id::text, 2)::int from public.league_results('cbcbcbcb-1111-0000-0000-000000000001') r $$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

select pg_temp.act_as(1);
select results_eq('select h, a, played, hg::int, ag::int from pg_temp.results()',
                  $$values (2, 1, true, 1, 1), (1, 2, true, 0, 2), (3, 1, false, null::int, null::int)$$, 'the first match of each pairing counts, the latest result comes first');
select results_eq('select m from pg_temp.results() where played order by m', 'values (1), (3)', 'a player can open the matches they were in');
select is((select m from pg_temp.results() where not played), null, 'but not one the other is still playing');
select is((select count(*)::int from pg_temp.results() where hg = 5 or hg = 4 or hg = 9), 0, 'extra matches and matches outside the league are not in it');

select pg_temp.act_as(3);
select is((select m from pg_temp.results() where not played), 4, 'whoever left a match unfinished finds it here');
select is((select count(*)::int from pg_temp.results()), 3, 'members see the results of others');
select is((select count(m)::int from pg_temp.results() where played), 0, 'without a way into those matches');
select is((select count(*)::int from public.matches where user_id = pg_temp.id(1) and opponent_user_id = pg_temp.id(2)), 0, 'which they still can''t read');

select pg_temp.act_as(4);
select is((select count(*)::int from pg_temp.results()), 0, 'strangers see nothing');
reset role;

select lives_ok($$delete from auth.users where id = 'cbcbcbcb-0000-0000-0000-000000000002'$$, 'a member can delete the account');
select pg_temp.act_as(1);
select results_eq('select h, a from pg_temp.results()', 'values (3, 1)', 'and their matches leave the table on both sides');

select * from finish();
rollback;
