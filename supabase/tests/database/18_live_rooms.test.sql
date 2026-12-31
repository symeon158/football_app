-- Live rooms: who may invite, come in, and use the private channel.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

insert into auth.users (id, email, raw_user_meta_data) values
  ('dadadada-0000-0000-0000-000000000001', 'hal@example.test', '{"username":"hal"}'),  -- host
  ('dadadada-0000-0000-0000-000000000002', 'gus@example.test', '{"username":"gus"}'),  -- guest
  ('dadadada-0000-0000-0000-000000000003', 'eve@example.test', '{"username":"eve3"}'); -- stranger

create function pg_temp.who(n int) returns uuid language sql as $$ select format('dadadada-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.who(n)), true) $$;
create function pg_temp.enter(room uuid) returns void language sql as $$ select set_config('realtime.topic', 'live:' || room, true) $$;
create temporary table t (room uuid, league uuid, private_room uuid);
grant all on t to authenticated, service_role;

-- --------------------------------------------------------------- privileges
select ok((select relrowsecurity from pg_class where oid = 'public.live_rooms'::regclass), 'the table has row level security');
select is((select array_agg(distinct grantee || ':' || privilege_type) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'live_rooms' and grantee in ('anon', 'PUBLIC', 'authenticated')),
          array['authenticated:SELECT'], 'signed-in users may only read it, visitors nothing');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is for signed-in users')
  from unnest(array['public.open_live_room(integer, uuid, uuid, text)', 'public.live_invitation(uuid)', 'public.close_live_room(uuid)', 'public.is_live_channel(text)']) f;
select ok(not has_function_privilege('authenticated', 'public.join_live_room(uuid, uuid, jsonb, text, jsonb)', 'execute') and has_function_privilege('service_role', 'public.join_live_room(uuid, uuid, jsonb, text, jsonb)', 'execute'),
          'only the server brings a guest in, with the teams');

-- ------------------------------------------------------------- open by link
set local role authenticated;
select pg_temp.act_as(1);
select throws_ok('select public.open_live_room(1)', '22023', 'INVALID_LIVE_ROOM', 'too short');
select throws_ok('select public.open_live_room(21)', '22023', 'INVALID_LIVE_ROOM', 'too long');
select throws_ok('select public.open_live_room()', '22023', 'INVALID_LIVE_ROOM', 'a length is needed');
select throws_ok($$select public.open_live_room(6, p_format => '4v4')$$, '22023', 'INVALID_LIVE_ROOM', 'there is no such format');
select throws_ok('select public.open_live_room(6, p_format => null)', '22023', 'INVALID_LIVE_ROOM', 'nor none at all');
select throws_ok('select public.open_live_room(6, null, pg_temp.who(2))', '22023', 'INVALID_LIVE_ROOM', 'somebody can be invited directly only within a league');
select public.open_live_room(6);
select is((select format from public.live_rooms), '11v11', 'eleven play when nothing is said');
insert into t (room) select public.open_live_room(6, p_format => '5v5');
select is((select array_agg(id) from public.live_rooms), (select array_agg(room) from t), 'a new invitation takes the place of the old one');
select is((select count(*)::int from public.live_invitation((select room from t))), 0, 'nobody is invited by themselves');
select throws_ok($$insert into public.live_rooms (host_id, minutes) values (auth.uid(), 6)$$, '42501', null, 'nobody writes to the table directly');

select pg_temp.act_as(2);
select is((select count(*)::int from public.live_rooms), 0, 'who only has the link does not see the room itself');
select results_eq('select host_username, minutes::int, league_name, format from public.live_invitation((select room from t))', $$values ('hal'::text, 6, null::text, '5v5'::text)$$, 'but who invites them, and to what');
select pg_temp.enter((select room from t));
select throws_ok($$insert into realtime.messages (topic, extension) values (realtime.topic(), 'broadcast')$$, '42501', null, 'and cannot write to its channel yet');

-- --------------------------------------------------------------------- join
set local role service_role;
select throws_ok($$select public.join_live_room(pg_temp.who(1), (select room from t), '{"play":1}', 'v1')$$, 'P0002', 'LIVE_ROOM_NOT_FOUND', 'the host cannot be the guest');
select throws_ok($$select public.join_live_room(pg_temp.who(2), (select room from t), null, 'v1')$$, '22023', 'INVALID_LIVE_ROOM', 'not without the teams');
select lives_ok($$select public.join_live_room(pg_temp.who(2), (select room from t), '{"play":1}', 'v1')$$, 'the guest comes in');
select lives_ok($$select public.join_live_room(pg_temp.who(2), (select room from t), '{"play":2}', 'v2')$$, 'twice does no harm');
select is((select fixture ->> 'play' from public.live_rooms where id = (select room from t)), '1', 'and changes nothing');
select throws_ok($$select public.join_live_room(pg_temp.who(3), (select room from t), '{"play":1}', 'v1')$$, 'P0002', 'LIVE_ROOM_NOT_FOUND', 'there is one place only');

-- ------------------------------------------------------------------ channel
set local role authenticated;
select pg_temp.act_as(1);
select ok(public.is_live_channel('live:' || (select room from t)), 'the host may use the channel');
select lives_ok($$insert into realtime.messages (topic, extension) values (realtime.topic(), 'broadcast')$$, 'and send');
select throws_ok($$insert into realtime.messages (topic, extension) values (realtime.topic(), 'presence')$$, '42501', null, 'nothing but broadcasts');
select pg_temp.act_as(2);
select ok(public.is_live_channel('live:' || (select room from t)), 'so may the guest');
select is((select count(*)::int from realtime.messages where topic = 'live:' || (select room from t)), 1, 'and receive');
select pg_temp.act_as(3);
select is((select count(*)::int from public.live_rooms) + (select count(*)::int from public.live_invitation((select room from t))) + (select count(*)::int from realtime.messages), 0, 'a stranger sees nothing, even with the link');
select throws_ok($$insert into realtime.messages (topic, extension) values (realtime.topic(), 'broadcast')$$, '42501', null, 'and sends nothing');
select ok(not public.is_live_channel(x), 'no channel: ' || x) from unnest(array['live:', 'live:x', 'other']) x;
select public.close_live_room((select room from t));
select pg_temp.act_as(2);
select ok(public.is_live_channel('live:' || (select room from t)), 'a stranger cannot close it');
select public.close_live_room((select room from t));
select ok(not public.is_live_channel('live:' || (select room from t)), 'a player can, and then the channel is shut');

-- ---------------------------------------------------------------- in a league
select pg_temp.act_as(1);
update t set league = public.create_league('Live friends', '{"format":"3v3","halfMinutes":2,"offside":false,"goldenGoal":false,"firstTo":0,"homePitch":"grass"}');
select throws_ok('select public.open_live_room(null, (select league from t), pg_temp.who(2))', '22023', 'OPPONENT_NOT_IN_LEAGUE', 'only members can be invited');
select pg_temp.act_as(2);
select public.join_league((select league from t));
select pg_temp.act_as(1);
update t set private_room = public.open_live_room(20, (select league from t), pg_temp.who(2), '11v11');
select pg_temp.act_as(2);
select results_eq('select minutes::int from public.live_rooms where invited_id = auth.uid()', 'values (4)', 'the one invited sees it, and it is as long as the league says');
select is((select format from public.live_rooms where invited_id = auth.uid()), '3v3', 'with as many players as the league says');
select * from finish();
rollback;
