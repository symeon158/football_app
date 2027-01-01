-- Friends in one team: who may come in, and what a match brings each of them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(62);

insert into auth.users (id, email, raw_user_meta_data) select format('cececece-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid, 'crew' || n || '@example.test', jsonb_build_object('username', 'crewman' || n) from generate_series(1, 6) n;

create function pg_temp.who(n int) returns uuid language sql as $$ select format('cececece-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.who(n)), true) $$;
create function pg_temp.result(h int, a int) returns jsonb language sql as $$
  select jsonb_build_object('home_score', h, 'away_score', a, 'stats', '{}'::jsonb, 'events',
    (select coalesce(jsonb_agg(jsonb_build_object('minute', n, 'type', 'goal', 'side', case when n <= h then 'home' else 'away' end, 'player_name', 'X')), '[]') from generate_series(1, h + a) n)) $$;
create function pg_temp.did(r numeric, g int default 0, a int default 0, m boolean default false) returns jsonb language sql as $$ select jsonb_build_object('rating', r, 'goals', g, 'assists', a, 'motm', m) $$;
create function pg_temp.fixture(n int) returns jsonb language sql as $$ select jsonb_build_object('play', 1, 'seed', 5, 'home', '{"name":"Ours"}'::jsonb, 'away', '{"name":"Theirs"}'::jsonb, 'crew', (select jsonb_agg(10 - i) from generate_series(1, n) i)) $$;
create temporary table t (crew uuid, m uuid, code text);
insert into t values (null, null, null);
create function pg_temp.crew() returns uuid language sql as $$ select crew from t $$;
create function pg_temp.start(who int[], about jsonb default '{"tactic":"balanced","opponentRating":70}') returns uuid language sql as $$
  select public.start_crew_match(pg_temp.who(who[1]), pg_temp.crew(), (select array_agg(pg_temp.who(w) order by o) from unnest(who) with ordinality x(w, o)), pg_temp.fixture(cardinality(who)), about, 'play-test') $$;
grant all on t to authenticated, service_role;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- Everybody but number 6 has a player.
do $$ begin
  for n in 1 .. 5 loop
    perform pg_temp.act_as(n);
    perform public.create_career_player('Player', 9, 'ST', 'left', 'finisher', '{"head":3,"height":182,"build":2,"boots":4}');
  end loop;
end $$;

-- --------------------------------------------------------------- privileges
select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.crews'::regclass, 'public.crew_members'::regclass, 'public.crew_matches'::regclass)), 'all three tables have row level security');
select is((select array_agg(distinct table_name || ':' || grantee || ':' || privilege_type order by table_name || ':' || grantee || ':' || privilege_type) from information_schema.role_table_grants where table_schema = 'public' and table_name like 'crew%' and grantee in ('anon', 'PUBLIC', 'authenticated')),
          array['crew_members:authenticated:SELECT', 'crews:authenticated:SELECT'], 'signed-in users may only read crews and members, visitors nothing');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is for signed-in users')
  from unnest(array['public.is_crew_member(uuid)', 'public.open_crew(integer, text, text)', 'public.crew_invitation(uuid)', 'public.join_crew(uuid)', 'public.leave_crew(uuid, text)', 'public.find_crew(text)']) f;
select ok(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute') and has_function_privilege('service_role', f, 'execute'), f || ' is for the server only')
  from unnest(array['public.start_crew_match(uuid, uuid, uuid[], jsonb, jsonb, text)', 'public.finish_crew_match(uuid, jsonb, jsonb)']) f;

-- ----------------------------------------------------------------- the room
set local role authenticated;
select pg_temp.act_as(6);
select throws_ok($$select public.open_crew(6, '5v5', 'normal')$$, 'P0002', 'CAREER_NOT_FOUND', 'a career player is needed');
select pg_temp.act_as(1);
select throws_ok(format('select public.open_crew(%L, %L, %L)', m, f, d), '22023', 'INVALID_CREW', why)
  from (values (1, '5v5', 'normal', 'too short'), (6, '7v7', 'normal', 'no such format'), (6, '5v5', 'legend', 'no such level'), (null, '5v5', 'normal', 'no length')) v(m, f, d, why);
update t set crew = public.open_crew(6, '3v3', 'hard');
select results_eq('select host_id, format, difficulty from public.crews', $$select pg_temp.who(1), '3v3', 'hard'$$, 'the host sees the crew');
select is((select count(*)::int from public.crew_members), 1, 'and is in it');
update t set code = (select code from public.crews);
select matches((select code from t), '^[A-HJ-NP-Z2-9]{6}$', 'and has a code to pass on');
select ok(public.is_live_channel('crew:' || pg_temp.crew()), 'and in its channel');
select throws_ok($$insert into public.crew_members (crew_id, user_id) values (pg_temp.crew(), pg_temp.who(2))$$, '42501', null, 'nobody is put in by hand');

select pg_temp.act_as(2);
select is((select count(*)::int from public.crews) + (select count(*)::int from public.crew_members), 0, 'others see nothing of it');
select ok(not public.is_live_channel('crew:' || pg_temp.crew()), 'and hear nothing');
select results_eq('select host_username, minutes::int, format, difficulty, free from public.crew_invitation(pg_temp.crew())', $$values ('crewman1', 6, '3v3', 'hard', 1)$$, 'the link tells who invites, to what, and how many can still come');
select is(public.find_crew((select code from t)), pg_temp.crew(), 'the code leads to the same room');
select is(public.find_crew((select ' ' || lower(left(code, 3)) || '-' || lower(right(code, 3)) from t)), pg_temp.crew(), 'however it is typed');
select ok(public.find_crew('000000') is null and public.find_crew('') is null and public.find_crew(null) is null, 'any other leads nowhere');
select lives_ok('select public.join_crew(pg_temp.crew())', 'a friend comes in');
select lives_ok('select public.join_crew(pg_temp.crew())', 'pressed twice');
select is((select count(*)::int from public.crew_members), 2, 'they see each other');
select ok(public.is_live_channel('crew:' || pg_temp.crew()), 'and can talk');
select ok(not public.is_live_channel('live:' || pg_temp.crew()), 'only in this kind of channel');
select throws_ok($$select public.leave_crew(pg_temp.crew(), 'crewman1')$$, 'P0002', 'CREW_NOT_FOUND', 'only the host sends somebody away');
select pg_temp.act_as(6);
select throws_ok('select public.join_crew(pg_temp.crew())', 'P0002', 'CAREER_NOT_FOUND', 'without a player nobody can play');
select pg_temp.act_as(3);
select throws_ok('select public.join_crew(pg_temp.crew())', 'P0001', 'CREW_FULL', '3 v 3: two friends and no more');
select throws_ok('select public.join_crew(gen_random_uuid())', 'P0002', 'CREW_NOT_FOUND', 'no such crew');
select pg_temp.act_as(1);
select lives_ok($$select public.leave_crew(pg_temp.crew(), 'CrewMan2')$$, 'the host sends somebody away');
select is((select count(*)::int from public.crew_members), 1, 'and they are gone');
update t set crew = public.open_crew(6, '11v11', 'normal');
select is((select count(*)::int from public.crews), 1, 'one crew at a time');
select is(public.find_crew((select code from t)), null, 'the old code is dead');
update t set code = (select code from public.crews);
do $$ begin for n in 2 .. 4 loop perform pg_temp.act_as(n); perform public.join_crew(pg_temp.crew()); end loop; end $$;
select pg_temp.act_as(5);
select throws_ok('select public.join_crew(pg_temp.crew())', 'P0001', 'CREW_FULL', 'eleven a side: four');

-- -------------------------------------------------------------- the matches
set local role service_role;
select throws_ok($$select pg_temp.start(array[2, 1])$$, 'P0002', 'CREW_NOT_FOUND', 'only the host starts');
select throws_ok($$select pg_temp.start(array[1])$$, '22023', 'INVALID_CREW', 'not alone');
select throws_ok($$select pg_temp.start(array[1, 5])$$, '22023', 'INVALID_CREW', 'not with somebody who is not in it');
select throws_ok($$select pg_temp.start(array[1, 2, 2])$$, '22023', 'INVALID_CREW', 'nobody plays twice');
select throws_ok($$select pg_temp.start(array[1, 2], '{"tactic":"wild"}')$$, '22023', 'INVALID_CREW', 'no such tactic');
update t set m = pg_temp.start(array[1, 2]);
update t set m = pg_temp.start(array[1, 2, 3]);
select is((select count(*)::int from public.crew_matches where crew_id = pg_temp.crew()), 1, 'a match that never ended makes room for the next');
select throws_ok($$select public.finish_crew_match((select m from t), pg_temp.result(1, 0), '[]')$$, '22023', 'INVALID_MATCH', 'everybody has to be told of');
select throws_ok($$select public.finish_crew_match((select m from t), pg_temp.result(1, 0), jsonb_build_array(pg_temp.did(11), null, null))$$, '22023', 'INVALID_MATCH', 'no such mark');
select throws_ok($$select public.finish_crew_match(gen_random_uuid(), pg_temp.result(1, 0), '[]')$$, 'P0002', 'MATCH_NOT_FOUND', 'no such match');
select is((select count(*)::int from public.matches where user_id in (select pg_temp.who(n) from generate_series(1, 6) n)), 0, 'nothing is left of a refused result');
select lives_ok($$select public.finish_crew_match((select m from t), pg_temp.result(2, 1), jsonb_build_array(pg_temp.did(7), pg_temp.did(8.5, 2, 0, true), null))$$, 'full time');
select results_eq($$select user_id, rating, goals::int, motm, xp from public.career_matches where user_id in (select pg_temp.who(n) from generate_series(1, 6) n) order by user_id$$, $$values (pg_temp.who(1), 7.0, 0, false, 44), (pg_temp.who(2), 8.5, 2, true, 62)$$, 'each gets what they did, and the XP for it');
select results_eq($$select user_id, home_score::int, away_score::int, opponent_name, difficulty, (team_snapshot -> 'pro')::int, reward_coins > 0, xp_gained > 0 from public.matches where user_id in (select pg_temp.who(n) from generate_series(1, 6) n) order by user_id$$,
                  $$values (pg_temp.who(1), 2, 1, 'Theirs', 'normal', 9, true, true), (pg_temp.who(2), 2, 1, 'Theirs', 'normal', 8, true, true)$$, 'a match in the records of each, with their own man; who was away gets none');
select lives_ok($$select public.finish_crew_match((select m from t), pg_temp.result(9, 0), jsonb_build_array(pg_temp.did(10), pg_temp.did(10), pg_temp.did(10)))$$, 'reported again …');
select is((select count(*)::int from public.matches where user_id in (select pg_temp.who(n) from generate_series(1, 3) n)), 2, '… changes nothing');

-- ---------------------------------------------------------------- goodbye
set local role authenticated;
select pg_temp.act_as(2);
select is((select count(*)::int from public.matches), 1, 'they only see their own');
select lives_ok('select public.leave_crew(pg_temp.crew())', 'a guest leaves');
select is((select count(*)::int from public.crews), 0, 'and is out');
select pg_temp.act_as(1);
select lives_ok('select public.leave_crew(pg_temp.crew())', 'the host closes it');
select pg_temp.act_as(5);
select is((select count(*)::int from public.crew_invitation(pg_temp.crew())), 0, 'the link is dead');
select is(public.find_crew((select code from t)), null, 'and the code');
select pg_temp.act_as(3);
select ok(not public.is_live_channel('crew:' || pg_temp.crew()), 'and so is the channel');

select * from finish();
rollback;
