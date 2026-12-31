-- Leagues: who may read and change them, which rules are let in, and that a
-- match is stored with the league's rules.
begin;
create extension if not exists pgtap with schema extensions;
select plan(64);

insert into auth.users (id, email, raw_user_meta_data) values
  ('cacacaca-0000-0000-0000-000000000001', 'lou@example.test', '{"username":"lou"}'),  -- owner
  ('cacacaca-0000-0000-0000-000000000002', 'max@example.test', '{"username":"max"}'),  -- member
  ('cacacaca-0000-0000-0000-000000000003', 'eve@example.test', '{"username":"eve"}');  -- stranger

create function pg_temp.rules(p jsonb default '{}') returns jsonb language sql as $$
  select '{"format":"11v11","halfMinutes":3,"offside":false,"goldenGoal":false,"firstTo":0,"homePitch":"grass"}'::jsonb || p $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"cacacaca-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')), true) $$;
create function pg_temp.team(n int) returns uuid language sql as $$
  select id from public.teams where user_id = format('cacacaca-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid and is_active $$;
create temporary table t (league uuid, m uuid);
create temporary table teams_of as select pg_temp.team(1) as lou, pg_temp.team(2) as max, pg_temp.team(3) as eve;
grant all on t, teams_of to authenticated, service_role;

-- --------------------------------------------------------------- privileges
select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.leagues'::regclass, 'public.league_members'::regclass)), 'both tables have row level security');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name in ('leagues', 'league_members') and grantee in ('anon', 'PUBLIC')), 0,
          'visitors have no privileges on them');
select is((select array_agg(distinct privilege_type::text) from information_schema.role_table_grants where table_schema = 'public' and table_name in ('leagues', 'league_members') and grantee = 'authenticated'),
          array['SELECT'], 'signed-in users may only read them');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is for signed-in users')
  from unnest(array['public.create_league(text, jsonb)', 'public.set_league_rules(uuid, jsonb)', 'public.join_league(uuid)', 'public.league_started(uuid)', 'public.is_league_member(uuid)']) f;

-- -------------------------------------------------------------------- rules
select ok(private.valid_league_rules(pg_temp.rules(p)), 'the right shape: ' || p::text)
  from unnest(array['{}', '{"format":"3v3"}', '{"halfMinutes":10,"firstTo":20}', '{"offside":true,"goldenGoal":true,"homePitch":"street"}']::jsonb[]) p;
select ok(not private.valid_league_rules(p), 'the wrong shape: ' || p::text)
  from unnest(array['[]', '5', 'null', '{}', pg_temp.rules() - 'offside', pg_temp.rules('{"x":1}'), pg_temp.rules('{"format":"4v4"}'), pg_temp.rules('{"halfMinutes":0}'),
                    pg_temp.rules('{"halfMinutes":11}'), pg_temp.rules('{"halfMinutes":2.5}'), pg_temp.rules('{"halfMinutes":"3"}'), pg_temp.rules('{"offside":"no"}'),
                    pg_temp.rules('{"firstTo":21}'), pg_temp.rules('{"homePitch":"sand"}')]::jsonb[]) p;
select lives_ok(format('select private.assert_playable_rules(pg_temp.rules(%L))', p), 'the match can do this: ' || p)
  from unnest(array['{"offside":true}', '{"goldenGoal":true}', '{"firstTo":3}', '{"offside":true,"goldenGoal":true,"firstTo":20}', '{"format":"3v3"}', '{"format":"5v5","offside":true}']) p;

-- ------------------------------------------------------------------- create
set local role authenticated;
select pg_temp.act_as(1);
insert into t (league) select public.create_league('  Friday friends ', pg_temp.rules('{"halfMinutes":2}'));
select results_eq('select name, rules ->> ''halfMinutes'', owner_id from public.leagues', $$values ('Friday friends'::text, '2'::text, 'cacacaca-0000-0000-0000-000000000001'::uuid)$$, 'a league is stored with its rules and owner');
select is((select count(*)::int from public.league_members), 1, 'the owner is its first member');
select throws_ok($$select public.create_league('ab', pg_temp.rules())$$, '22023', 'INVALID_LEAGUE_NAME', 'a name needs 3 characters');
select throws_ok($$select public.create_league('Some league', '{"format":"11v11"}')$$, '22023', 'INVALID_LEAGUE_RULES', 'incomplete rules are refused');
select throws_ok($$select public.create_league('Some league', pg_temp.rules('{"format":"4v4"}'))$$, '22023', 'INVALID_LEAGUE_RULES', 'there is no such format');
select throws_ok($$insert into public.leagues (owner_id, name, rules) values (auth.uid(), 'By the back door', pg_temp.rules('{"format":"3v3"}'))$$, '42501', null, 'nobody writes to the table directly');
select throws_ok($$update public.leagues set rules = pg_temp.rules()$$, '42501', null, 'not even its owner');
select throws_ok($$insert into public.league_members (league_id, user_id) select league, 'cacacaca-0000-0000-0000-000000000003' from t$$, '42501', null, 'nobody is put into a league by somebody else');

-- --------------------------------------------------------- read, join, change
select pg_temp.act_as(2);
select is((select count(*)::int from public.leagues) + (select count(*)::int from public.league_members), 0, 'somebody else sees neither the league nor its members');
select throws_ok('select public.set_league_rules((select league from t), pg_temp.rules())', 'P0002', 'LEAGUE_NOT_FOUND', 'and cannot tell whether it exists');
select is(public.join_league((select league from t)), (select league from t), 'the invitation lets them in');
select lives_ok('select public.join_league((select league from t))', 'using it twice does no harm');
select results_eq('select count(*)::int from public.leagues union all select count(*)::int from public.league_members', 'values (1), (2)', 'members see the league and each other');
select throws_ok('select public.set_league_rules((select league from t), pg_temp.rules())', '42501', 'NOT_LEAGUE_OWNER', 'a member who is not the owner cannot change the rules');
select throws_ok('select public.join_league(gen_random_uuid())', 'P0002', 'LEAGUE_NOT_FOUND', 'an unknown code is refused');
select pg_temp.act_as(1);
select throws_ok($$select public.set_league_rules((select league from t), pg_temp.rules('{"halfMinutes":0}'))$$, '22023', 'INVALID_LEAGUE_RULES', 'rules are checked when they change, too');
select public.set_league_rules((select league from t), pg_temp.rules('{"format":"3v3"}'));
select is((select rules ->> 'format' from public.leagues), '3v3', 'the owner chooses how many play');
select public.set_league_rules((select league from t), pg_temp.rules('{"offside":true,"goldenGoal":true,"firstTo":5}'));
select is((select rules from public.leagues), pg_temp.rules('{"offside":true,"goldenGoal":true,"firstTo":5}'), 'the laws of the game can be switched on');
select public.set_league_rules((select league from t), pg_temp.rules('{"halfMinutes":4,"homePitch":"street"}'));
select is((select rules from public.leagues), pg_temp.rules('{"halfMinutes":4,"homePitch":"street"}'), 'the owner changes the rules before the first match');
select is(public.league_started((select league from t)), false, 'the league has not started');
reset role;

-- ----------------------------------------------------------------- kick-off
create function pg_temp.kickoff(p_league uuid, p_rules jsonb, p_opponent int) returns jsonb language sql as $$
  select jsonb_build_object('seed', 7, 'engine_version', 'play-test', 'tactic', 'balanced', 'difficulty', 'normal', 'opponent_name', 'X', 'opponent_rating', 60,
    'opponent_user_id', format('cacacaca-0000-0000-0000-%s', lpad(p_opponent::text, 12, '0')), 'opponent_team_id', case p_opponent when 1 then lou when 2 then max else eve end,
    'league_id', p_league, 'team_snapshot', jsonb_strip_nulls(jsonb_build_object('play', 1, 'rules', p_rules)), 'stats', '{}'::jsonb) from teams_of $$;
create function pg_temp.start(n int, k text, p jsonb) returns uuid language sql as $$
  select public.start_match(format('cacacaca-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid, (select case n when 1 then lou when 2 then max else eve end from teams_of), k, p) $$;
set local role service_role;
select throws_ok($$select pg_temp.start(3, 'k-league-01', pg_temp.kickoff((select league from t), pg_temp.rules(), 1))$$, 'P0002', 'LEAGUE_NOT_FOUND', 'strangers cannot play in a league');
select throws_ok($$select pg_temp.start(1, 'k-league-02', pg_temp.kickoff((select league from t), pg_temp.rules('{"halfMinutes":4,"homePitch":"street"}'), 3))$$, '22023', 'OPPONENT_NOT_IN_LEAGUE', 'nor be played against');
select throws_ok($$select pg_temp.start(2, 'k-league-03', pg_temp.kickoff((select league from t), pg_temp.rules(), 1))$$, 'P0001', 'LEAGUE_RULES_CHANGED', 'a match with other rules than the league''s is refused');
select throws_ok($$select pg_temp.start(2, 'k-league-04', pg_temp.kickoff((select league from t), null, 1))$$, 'P0001', 'LEAGUE_RULES_CHANGED', 'and one without rules');
update t set m = pg_temp.start(2, 'k-league-05', pg_temp.kickoff((select league from t), pg_temp.rules('{"halfMinutes":4,"homePitch":"street"}'), 1));
reset role;
select is((select team_snapshot -> 'rules' from public.matches where id = (select m from t)), (select rules from public.leagues where id = (select league from t)), 'the match holds a copy of the rules');

set local role authenticated;
select pg_temp.act_as(1);
select throws_ok('select public.set_league_rules((select league from t), pg_temp.rules())', 'P0001', 'LEAGUE_STARTED', 'after the first kick-off the rules are fixed');
select is(public.league_started((select league from t)), true, 'and members can see that');
select pg_temp.act_as(3);
select is(public.league_started((select league from t)), false, 'strangers learn nothing');
reset role;

-- ------------------------------------------------------- limits and deletion
insert into public.leagues (owner_id, name, rules) select 'cacacaca-0000-0000-0000-000000000001', 'League ' || n, pg_temp.rules() from generate_series(100, 103) n;
set local role authenticated;
select pg_temp.act_as(1);
select throws_ok($$select public.create_league('One too many', pg_temp.rules())$$, 'P0001', 'LEAGUE_LIMIT_REACHED', 'one manager owns at most 5 leagues');
reset role;
insert into auth.users (id, email, raw_user_meta_data) select format('cacacaca-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid, 'm' || n || '@example.test', jsonb_build_object('username', 'member' || n) from generate_series(101, 118) n;
insert into public.league_members (league_id, user_id) select (select league from t), format('cacacaca-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid from generate_series(101, 118) n;
set local role authenticated;
select pg_temp.act_as(3);
select throws_ok('select public.join_league((select league from t))', 'P0001', 'LEAGUE_FULL', 'a league has at most 20 members');
reset role;
select lives_ok($$delete from auth.users where id = 'cacacaca-0000-0000-0000-000000000001'$$, 'an owner can delete the account');
select results_eq($$select league_id, team_snapshot -> 'rules' ->> 'halfMinutes' from public.matches where id = (select m from t)$$, $$values (null::uuid, '4'::text)$$,
                  'the league goes with them; the other member''s match stays, with its rules');

select * from finish();
rollback;
