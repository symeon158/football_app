-- Live matches that count: who may say how one ended, what both get for it, and the league.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

insert into auth.users (id, email, raw_user_meta_data) values
  ('dbdbdbdb-0000-0000-0000-000000000001', 'hal@example.test', '{"username":"hal"}'),  -- host
  ('dbdbdbdb-0000-0000-0000-000000000002', 'gus@example.test', '{"username":"gus"}'),  -- guest
  ('dbdbdbdb-0000-0000-0000-000000000003', 'eve@example.test', '{"username":"eve3"}'); -- stranger

create function pg_temp.who(n int) returns uuid language sql as $$ select format('dbdbdbdb-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.who(n)), true) $$;
create function pg_temp.side(n int) returns jsonb language sql as $$
  select jsonb_build_object('teamId', (select id from public.teams where user_id = pg_temp.who(n) and is_active), 'tactic', 'attacking', 'formation', '4-3-3', 'overall', 60 + n, 'chemistry', 50) $$;
create function pg_temp.fixture(rules jsonb default null) returns jsonb language sql as $$
  select jsonb_build_object('play', 1, 'two', true, 'seed', 5, 'minutes', 4, 'home', '{"name":"Hal FC"}'::jsonb, 'away', '{"name":"Gus FC"}'::jsonb) || case when rules is null then '{}' else jsonb_build_object('rules', rules) end $$;
-- A result as its own side sees it: h goals for, a against.
create function pg_temp.result(h int, a int) returns jsonb language sql as $$
  select jsonb_build_object('home_score', h, 'away_score', a, 'stats', '{}'::jsonb, 'events',
    (select coalesce(jsonb_agg(jsonb_build_object('minute', n, 'type', 'goal', 'side', case when n <= h then 'home' else 'away' end, 'player_name', 'X')), '[]') from generate_series(1, h + a) n)) $$;
create temporary table t (room uuid, live uuid, league uuid, league_room uuid, extra uuid);
insert into t default values;
grant all on t to authenticated, service_role;
create function pg_temp.play(p_room uuid, h int, a int) returns uuid language plpgsql as $$
declare v uuid := public.start_live_match(pg_temp.who(1), p_room, 9, 'play-test');
begin
  perform public.report_live_match(pg_temp.who(1), v, 'a', '{"print":1}');
  perform public.report_live_match(pg_temp.who(2), v, 'b', '{"print":1}');
  perform public.finish_live_match(v, pg_temp.result(h, a), pg_temp.result(a, h));
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- --------------------------------------------------------------- privileges
select ok((select relrowsecurity from pg_class where oid = 'public.live_matches'::regclass), 'the table has row level security');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name = 'live_matches' and grantee in ('anon', 'PUBLIC', 'authenticated')), 0, 'no player may even read it');
select ok(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute'), f || ' is for the server only')
  from unnest(array['public.join_live_room(uuid, uuid, jsonb, text, jsonb)', 'public.start_live_match(uuid, uuid, bigint, text)', 'public.report_live_match(uuid, uuid, text, jsonb)', 'public.finish_live_match(uuid, jsonb, jsonb)', 'public.void_live_match(uuid)']) f;

-- ----------------------------------------------------------------- kick-off
set local role authenticated;
select pg_temp.act_as(1);
update t set room = public.open_live_room(4);
set local role service_role;
select throws_ok($$select public.start_live_match(pg_temp.who(1), (select room from t), 9, 'play-test')$$, 'P0002', 'LIVE_ROOM_NOT_FOUND', 'not alone');
select public.join_live_room(pg_temp.who(2), (select room from t), pg_temp.fixture(), 'play-test');
select throws_ok($$select public.start_live_match(pg_temp.who(1), (select room from t), 9, 'play-test')$$, 'P0002', 'LIVE_ROOM_NOT_FOUND', 'not from a room of the time before (nothing is known about the teams)');
update public.live_rooms set about = jsonb_build_object('home', pg_temp.side(1), 'away', pg_temp.side(2)) where id = (select room from t);
select throws_ok($$select public.start_live_match(pg_temp.who(2), (select room from t), 9, 'play-test')$$, 'P0002', 'LIVE_ROOM_NOT_FOUND', 'the host starts it, not the guest');
select throws_ok($$select public.start_live_match(pg_temp.who(1), (select room from t), -1, 'play-test')$$, '22023', 'INVALID_LIVE_ROOM', 'with proper dice');
select public.start_live_match(pg_temp.who(1), (select room from t), 8, 'play-test');
update t set live = public.start_live_match(pg_temp.who(1), room, 9, 'play-test');
select results_eq($$select id, (fixture ->> 'seed')::int from public.live_matches where host_id = pg_temp.who(1)$$, $$select live, 9 from t$$, 'a match nobody finished gives way to the next, which has dice of its own');
select is((select count(*)::int from public.matches where user_id in (pg_temp.who(1), pg_temp.who(2))), 0, 'a match that is only started is in nobody''s records');

-- ---------------------------------------------------------------- full time
select throws_ok($$select public.report_live_match(pg_temp.who(3), (select live from t), 'x', '{}')$$, 'P0002', 'MATCH_NOT_FOUND', 'a stranger has nothing to report');
select throws_ok($$select public.report_live_match(pg_temp.who(1), (select live from t), null, '{}')$$, '22023', 'INVALID_MATCH', 'nor anybody without a tape');
select is(public.report_live_match(pg_temp.who(1), (select live from t), 'host', '{"print":1}'), false, 'one report is not enough');
select is(public.report_live_match(pg_temp.who(1), (select live from t), 'better', '{"print":2}'), false, 'nor are two of the same player');
select throws_ok($$select public.finish_live_match((select live from t), pg_temp.result(2, 1), pg_temp.result(1, 2))$$, 'P0002', 'MATCH_NOT_FOUND', 'and nothing is settled on one report');
select is(public.report_live_match(pg_temp.who(2), (select live from t), 'guest', '{"print":1}'), true, 'both reports are');
select is((select host_tape || (host_saw ->> 'print') from public.live_matches where id = (select live from t)), 'host1', 'the first report of a player stands');
select lives_ok($$select public.start_live_match(pg_temp.who(1), (select room from t), 10, 'play-test')$$, 'the next match may begin …');
select is((select count(*)::int from public.live_matches where id = (select live from t)), 1, '… and does not take away one that has been reported');
select throws_ok($$select public.finish_live_match((select live from t), pg_temp.result(2, 1), pg_temp.result(2, 1))$$, '22023', 'INVALID_MATCH', 'both can''t have won');

create temporary table coins as select user_id, balance from public.wallets where user_id in (pg_temp.who(1), pg_temp.who(2));
select public.finish_live_match((select live from t), pg_temp.result(2, 1), pg_temp.result(1, 2));
select public.finish_live_match((select live from t), pg_temp.result(2, 1), pg_temp.result(1, 2));
select results_eq($$select right(user_id::text, 1)::int, home_score::int, away_score::int, opponent_name, opponent_rating::int, status::text, right(opponent_user_id::text, 1)::int, rewarded, team_id is not null, team_snapshot -> 'home' ->> 'name'
                      from public.matches where live_id = (select live from t) order by 1$$,
                  $$values (1, 2, 1, 'Gus FC'::text, 62, 'completed'::text, 2, true, true, 'Hal FC'::text), (2, 1, 2, 'Hal FC', 61, 'completed', 1, true, true, 'Gus FC')$$,
                  'each has it once in their records, with their own team at home');
select is((select array_agg(w.balance - c.balance order by w.user_id) from public.wallets w join coins c using (user_id)),
          (select array_agg(reward_coins::bigint order by user_id) from public.matches where live_id = (select live from t)), 'both are paid, once');
select ok((select max(reward_coins) filter (where user_id = pg_temp.who(1)) > max(reward_coins) filter (where user_id = pg_temp.who(2)) and min(xp_gained) > 0 from public.matches where live_id = (select live from t)), 'the winner more than the loser');
select results_eq($$select outcome, host_tape, guest_tape from public.live_matches where id = (select live from t)$$, $$values ('settled'::text, null::text, null::text)$$, 'the tapes are not kept');
select is(public.report_live_match(pg_temp.who(1), (select live from t), 'late', '{}'), false, 'nothing more to report');

set local role authenticated;
select pg_temp.act_as(2);
select is(public.get_friendly_opponent('hal') -> 'h2h', '{"won":0,"drawn":0,"lost":1}'::jsonb, 'one match, not two, between them');
set local role service_role;

update t set extra = public.start_live_match(pg_temp.who(1), room, 11, 'play-test');
select public.report_live_match(pg_temp.who(1), (select extra from t), 'a', '{}');
select public.report_live_match(pg_temp.who(2), (select extra from t), 'b', '{}');
select public.void_live_match((select extra from t));
select public.finish_live_match((select extra from t), pg_temp.result(9, 0), pg_temp.result(0, 9));
select is((select count(*)::int from public.matches where live_id = (select extra from t)), 0, 'a match that could not be confirmed stays that way');

-- ------------------------------------------------- paid as often as any match against a friend
do $$ begin for i in 1..5 loop perform pg_temp.play((select room from t), 1, 0); end loop; end $$;
select is((select array_agg(n order by u) from (select user_id u, count(*) filter (where rewarded)::int n from public.matches where live_id is not null and user_id in (pg_temp.who(1), pg_temp.who(2)) group by 1) x), array[5, 5], 'five a day against the same friend are paid, for both');

-- ---------------------------------------------------------------- in a league
set local role authenticated;
select pg_temp.act_as(1);
update t set league = public.create_league('Live points', '{"format":"11v11","halfMinutes":2,"offside":false,"goldenGoal":false,"firstTo":0,"homePitch":"grass"}');
select pg_temp.act_as(2);
select public.join_league((select league from t));
select pg_temp.act_as(1);
update t set league_room = public.open_live_room(null, (select league from t), pg_temp.who(2));
set local role service_role;
select public.join_live_room(pg_temp.who(2), (select league_room from t), pg_temp.fixture('{"halfMinutes":9}'), 'play-test', jsonb_build_object('home', pg_temp.side(1), 'away', pg_temp.side(2)));
select throws_ok($$select public.start_live_match(pg_temp.who(1), (select league_room from t), 9, 'play-test')$$, 'P0001', 'LEAGUE_RULES_CHANGED', 'only by the rules of the league');
update public.live_rooms set fixture = pg_temp.fixture((select rules from public.leagues where id = (select league from t))) where id = (select league_room from t);
select public.start_live_match(pg_temp.who(1), (select league_room from t), 9, 'play-test'); -- somebody leaves this one …
set local role authenticated;
select is((select count(*)::int from public.league_results((select league from t))), 0, 'a match that was left is not in the table');
set local role service_role;
update t set extra = pg_temp.play(league_room, 3, 1);
update public.matches set created_at = now() - interval '10 minutes' where live_id = (select extra from t); -- (in a test it is always the same moment)
select pg_temp.play((select league_room from t), 0, 5);
set local role authenticated;
select results_eq($$select right(home_id::text, 1)::int, right(away_id::text, 1)::int, home_goals::int, away_goals::int from public.league_results((select league from t))$$, 'values (1, 2, 3, 1)', '… the first finished one is the host''s home match; the next is an extra');
select is((select match_id from public.league_results((select league from t))), (select id from public.matches where live_id = (select extra from t) and user_id = pg_temp.who(1)), 'and it is the host''s row');
set local role service_role;
delete from public.league_members where league_id = (select league from t) and user_id = pg_temp.who(2);
update t set extra = pg_temp.play(league_room, 1, 1);
select is((select count(*)::int from public.matches where live_id = (select extra from t) and league_id is null), 2, 'after one of them has left the league it is an ordinary match');

reset role;
delete from auth.users where id = pg_temp.who(2);
select is((select count(*)::int from public.live_matches where host_id = pg_temp.who(1)), 0, 'with an account its live matches go');
select ok((select count(*) > 0 and bool_and(opponent_name = 'Deleted club') from public.matches where user_id = pg_temp.who(1)), 'the other one keeps the result, without the name');
select * from finish();
rollback;
