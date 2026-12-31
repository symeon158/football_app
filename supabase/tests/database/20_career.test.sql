-- Career: a player of one's own, what he may cost, and what a match brings him.
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

insert into auth.users (id, email, raw_user_meta_data) values
  ('dcdcdcdc-0000-0000-0000-000000000001', 'ana@example.test', '{"username":"ana"}'),
  ('dcdcdcdc-0000-0000-0000-000000000002', 'ben@example.test', '{"username":"ben4"}');

create function pg_temp.who(n int) returns uuid language sql as $$ select format('dcdcdcdc-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.who(n)), true) $$;
create function pg_temp.look(head int default 3) returns jsonb language sql as $$ select jsonb_build_object('head', head, 'height', 182, 'build', 2, 'boots', 4) $$;
create function pg_temp.result(h int, a int) returns jsonb language sql as $$
  select jsonb_build_object('home_score', h, 'away_score', a, 'stats', '{}'::jsonb, 'events',
    (select coalesce(jsonb_agg(jsonb_build_object('minute', n, 'type', 'goal', 'side', case when n <= h then 'home' else 'away' end, 'player_name', 'X')), '[]') from generate_series(1, h + a) n)) $$;
create function pg_temp.did(r numeric, g int default 0, a int default 0, m boolean default false) returns jsonb language sql as $$ select jsonb_build_object('rating', r, 'goals', g, 'assists', a, 'motm', m) $$;
-- One match of user 1, as the server plays it.
create function pg_temp.play(h int, a int, did jsonb, difficulty text default 'normal') returns uuid language plpgsql as $$
declare v uuid;
begin
  v := public.start_career_match(pg_temp.who(1), (select id from public.teams where user_id = pg_temp.who(1) and is_active), 'career-' || gen_random_uuid(),
    jsonb_build_object('seed', 5, 'engine_version', 'play-test', 'tactic', 'balanced', 'difficulty', difficulty, 'opponent_name', 'X', 'opponent_rating', 60, 'team_snapshot', '{"play":1}'::jsonb));
  perform public.finish_career_match(pg_temp.who(1), v, pg_temp.result(h, a), did);
  update public.matches set created_at = created_at - interval '6 seconds' where user_id = pg_temp.who(1); -- (no waiting between two matches)
  return v;
end $$;
create function pg_temp.xp_of(v uuid) returns int language sql as $$ select xp from public.career_matches where match_id = v $$;
create function pg_temp.mine() returns jsonb language sql as $$ select public.get_career('ana') $$;
create temporary table t (m uuid);
grant all on t to authenticated, service_role;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- --------------------------------------------------------------- privileges
select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.career_players'::regclass, 'public.career_matches'::regclass)), 'both tables have row level security');
select is((select array_agg(distinct table_name || ':' || grantee || ':' || privilege_type order by table_name || ':' || grantee || ':' || privilege_type) from information_schema.role_table_grants where table_schema = 'public' and table_name like 'career\_%' and grantee in ('anon', 'PUBLIC', 'authenticated')),
          array['career_matches:authenticated:SELECT', 'career_players:authenticated:SELECT'], 'signed-in users may only read them, visitors nothing');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is for signed-in users')
  from unnest(array['public.career_styles()', 'public.create_career_player(text, integer, text, text, text, jsonb)', 'public.update_career_player(text, integer, text, text, jsonb)', 'public.train_career_player(jsonb)', 'public.retire_career_player()', 'public.get_career(text)']) f;
select ok(not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute'), f || ' is for the server only')
  from unnest(array['public.start_career_match(uuid, uuid, text, jsonb)', 'public.finish_career_match(uuid, uuid, jsonb, jsonb)']) f;
select is((select array_agg(distinct pace + shooting + passing + dribbling + defending + physicality) from public.career_styles()), array[360], 'every style starts equally good');

-- ---------------------------------------------------------------- creation
set local role authenticated;
select pg_temp.act_as(1);
select throws_ok($$select public.train_career_player('{}')$$, 'P0002', 'CAREER_NOT_FOUND', 'nobody to train yet');
select throws_ok($$select public.update_career_player('Ana', 9, 'ST', 'left', pg_temp.look())$$, 'P0002', 'CAREER_NOT_FOUND', 'nor to change');
select is(public.get_career('ana'), null, 'nor to look at');
select throws_ok(format('select public.create_career_player(%L, %s, %L, %L, %L, %L)', n, no, p, f, s, l), '22023', 'INVALID_CAREER_PLAYER', why)
  from (values ('A', 9, 'ST', 'left', 'finisher', pg_temp.look(), 'a name is too short'),
               ('Abcdefghijklmno', 9, 'ST', 'left', 'finisher', pg_temp.look(), 'too long'),
               ('Ana 7', 9, 'ST', 'left', 'finisher', pg_temp.look(), 'or has digits'),
               ('Ana', 0, 'ST', 'left', 'finisher', pg_temp.look(), 'there is no number 0'),
               ('Ana', 9, 'GK', 'left', 'finisher', pg_temp.look(), 'no goalkeepers'),
               ('Ana', 9, 'XX', 'left', 'finisher', pg_temp.look(), 'no such position'),
               ('Ana', 9, 'ST', 'both', 'finisher', pg_temp.look(), 'no such foot'),
               ('Ana', 9, 'ST', 'left', 'superhero', pg_temp.look(), 'no such style'),
               ('Ana', 9, 'ST', 'left', 'finisher', pg_temp.look(16), 'no such face'),
               ('Ana', 9, 'ST', 'left', 'finisher', '{}'::jsonb, 'looks are needed')) v(n, no, p, f, s, l, why);
select lives_ok($$select public.create_career_player(' Ana ', 9, 'ST', 'left', 'finisher', pg_temp.look())$$, 'a player is born');
select throws_ok($$select public.create_career_player('Bea', 9, 'ST', 'left', 'rock', pg_temp.look())$$, 'P0001', 'CAREER_EXISTS', 'one only');
select results_eq('select name, shirt_number::int, style, shooting::int, points_spent from public.career_players', $$values ('Ana', 9, 'finisher', 70, 0)$$, 'as good as the style says, and without the spaces');
select is(pg_temp.mine() ->> 'points', '0', 'without skill points');
select throws_ok($$insert into public.career_matches (match_id, player_id, user_id, rating, xp) select gen_random_uuid(), id, user_id, 10, 9999 from public.career_players$$, '42501', null, 'nobody writes matches themselves');
select throws_ok($$update public.career_players set shooting = 95$$, '42501', null, 'nor abilities');
select lives_ok($$select public.update_career_player('Anna', 10, 'LW', 'right', pg_temp.look(5))$$, 'name, number, position and looks can change');
select results_eq('select name, shirt_number::int, position::text, foot::text, head::int, shooting::int from public.career_players', $$values ('Anna', 10, 'LW', 'right', 5, 70)$$, 'the abilities stay');
select throws_ok($$select public.update_career_player('Anna', 100, 'LW', 'right', pg_temp.look())$$, '22023', 'INVALID_CAREER_PLAYER', 'but only to something that exists');

-- ----------------------------------------------------------------- matches
set local role service_role;
select throws_ok($$select public.start_career_match(pg_temp.who(2), gen_random_uuid(), 'career-test-1', '{}')$$, 'P0002', 'CAREER_NOT_FOUND', 'no career match without a player');
insert into t select pg_temp.play(2, 1, pg_temp.did(8.5, 1, 1, true));
select results_eq('select rating, goals::int, assists::int, motm, xp from public.career_matches where user_id = pg_temp.who(1)', $$values (8.5, 1, 1, true, 62)$$, 'what he did, and the XP for it: 3.5 × 12 + 20');
select ok((select status = 'completed' and reward_coins > 0 and xp_gained > 0 from public.matches where id = (select m from t)), 'it was an ordinary match, too');
select lives_ok($$select public.finish_career_match(pg_temp.who(1), (select m from t), pg_temp.result(9, 0), pg_temp.did(10, 9))$$, 'settled twice …');
select is((select xp from public.career_matches where user_id = pg_temp.who(1)), 62, '… it counts once');
select is(pg_temp.xp_of(pg_temp.play(0, 0, pg_temp.did(4), 'hard')), 15, 'a poor game brings a little: (0 + 10) × 1.5');
select is(pg_temp.xp_of(pg_temp.play(0, 3, pg_temp.did(6.5), 'easy')), 17, 'less against an easy opponent: (18 + 5) × 0.75');
select throws_ok($$select pg_temp.play(1, 0, pg_temp.did(11))$$, '22023', 'INVALID_MATCH', 'nobody is better than ten');
select throws_ok($$select pg_temp.play(1, 0, '{"rating": 7}')$$, '22023', 'INVALID_MATCH', 'and nothing may be missing');
create function pg_temp.unpaid() returns integer language plpgsql as $$
begin
  update public.matches set rewarded = true where user_id = pg_temp.who(1);
  insert into public.matches (user_id, team_id, opponent_name, opponent_rating, tactic, seed, engine_version, status, home_score, away_score, difficulty, rewarded, completed_at, idempotency_key, created_at)
  select pg_temp.who(1), (select id from public.teams where user_id = pg_temp.who(1) and is_active), 'X', 60, 'balanced', 1, 'x', 'completed', 0, 0, 'normal', true, now(), 'filler-' || n, now() - interval '6 seconds' from generate_series(1, 30) n;
  return pg_temp.xp_of(pg_temp.play(3, 0, pg_temp.did(9)));
end $$;

-- ---------------------------------------------------------------- training
set local role authenticated;
select pg_temp.act_as(1);
select is(pg_temp.mine() - 'since' - 'look', '{"name":"Anna","number":10,"position":"LW","foot":"right","style":"finisher","pace":66,"shooting":70,"passing":56,"dribbling":62,"defending":44,"physicality":62,"xp":94,"played":3,"won":1,"drawn":1,"lost":1,"goals":1,"assists":1,"motm":1,"average":6.3,"best":8.5,"points":3}'::jsonb, 'the whole career');
select throws_ok($$select public.train_career_player('{"pace":66,"shooting":74,"passing":56,"dribbling":62,"defending":44,"physicality":62}')$$, 'P0001', 'NOT_ENOUGH_POINTS', 'four points he does not have');
select throws_ok($$select public.train_career_player('{"pace":60,"shooting":72,"passing":56,"dribbling":62,"defending":44,"physicality":62}')$$, '22023', 'INVALID_TRAINING', 'points do not come back');
select throws_ok($$select public.train_career_player('{"shooting":72}')$$, '22023', 'INVALID_TRAINING', 'all six are needed');
select throws_ok($$select public.train_career_player('{"pace":66,"shooting":96,"passing":56,"dribbling":62,"defending":44,"physicality":62}')$$, '22023', 'INVALID_TRAINING', 'nobody gets past 95');
select lives_ok($$select public.train_career_player('{"pace":67,"shooting":72,"passing":56,"dribbling":62,"defending":44,"physicality":62}')$$, 'three points well spent');
select lives_ok($$select public.train_career_player('{"pace":67,"shooting":72,"passing":56,"dribbling":62,"defending":44,"physicality":62}')$$, 'asking twice …');
select results_eq('select pace::int, shooting::int, points_spent from public.career_players', $$values (67, 72, 3)$$, '… costs once');
reset role;
select is(private.career_cost(78, 91), 2 * 1 - 1 + 10 * 2 + 2 * 3, 'the better, the dearer: 79 for one, 80 to 89 for two each, then three');

-- ------------------------------------------------------------------ others
set local role authenticated;
select pg_temp.act_as(2);
select is((select count(*)::int from public.career_players) + (select count(*)::int from public.career_matches), 0, 'nobody reads the tables of others');
select is(public.get_career('ANA') ->> 'name', 'Anna', 'but everybody can see a player');
select ok(not public.get_career('ana') ? 'points', 'without the points that are left');
select set_config('request.jwt.claims', '', true);
select is(public.get_career('ana'), null, 'not without signing in');

-- ----------------------------------------------- the daily limit, and the end
reset role;
select is(pg_temp.unpaid(), 0, 'a match that is not paid any more brings no career XP either');
set local role authenticated;
select pg_temp.act_as(1);
select public.retire_career_player();
select is((select count(*)::int from public.career_matches), 0, 'with the player his career ends');
reset role;
select is((select count(*)::int from public.matches where user_id = pg_temp.who(1) and engine_version = 'play-test'), 4, 'the matches stay in the records of the club');

select * from finish();
rollback;
