-- The members of a league talk to each other: who may read, write, listen and delete.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

insert into auth.users (id, email, raw_user_meta_data) select format('c4a7c4a7-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid, 'chat' || n || '@example.test', jsonb_build_object('username', 'chatter' || n) from generate_series(1, 4) n;
create function pg_temp.who(n int) returns uuid language sql as $$ select format('c4a7c4a7-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.who(n)), true) $$;
create temporary table t (league uuid, other uuid, m bigint);
insert into t values (null, null, null);
create function pg_temp.league() returns uuid language sql as $$ select league from t $$;
-- What the database has said on a channel. (Read as the owner: nobody else can look into all of them.)
create function pg_temp.said(league uuid) returns bigint language sql security definer as $$ select count(*) from realtime.messages where topic = 'league:' || league $$;
create function pg_temp.unread() returns int language sql as $$ select coalesce((select unread from public.league_unread() where league_id = pg_temp.league()), 0) $$;
grant all on t to authenticated;
grant execute on all functions in schema pg_temp to authenticated;
create function pg_temp.rules() returns jsonb language sql as $$ select '{"format":"11v11","halfMinutes":3,"offside":false,"goldenGoal":false,"firstTo":0,"homePitch":"grass"}'::jsonb $$;

-- 1: owner. 2: member. 3: comes later. 4: a stranger.
select pg_temp.act_as(1);
update t set league = public.create_league('Talkers', pg_temp.rules());
update t set other = public.create_league('Elsewhere', pg_temp.rules());
select pg_temp.act_as(2);
select public.join_league(pg_temp.league());

-- --------------------------------------------------------------- privileges
select is((select array_agg(distinct table_name || ':' || grantee || ':' || privilege_type order by table_name || ':' || grantee || ':' || privilege_type) from information_schema.role_table_grants where table_schema = 'public' and table_name in ('league_messages', 'league_reads') and grantee in ('anon', 'PUBLIC', 'authenticated')),
          array['league_messages:authenticated:SELECT', 'league_reads:authenticated:SELECT'], 'signed-in users may only read, visitors nothing');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is for signed-in users')
  from unnest(array['public.send_league_message(uuid, text)', 'public.delete_league_message(bigint)', 'public.read_league_chat(uuid, bigint)', 'public.league_unread()', 'public.is_league_channel(text)']) f;

-- ------------------------------------------------------------------ writing
set local role authenticated;
select pg_temp.act_as(1);
select lives_ok($$update t set m = public.send_league_message(pg_temp.league(), '  Who is  up
for a match?  ')$$, 'a member writes');
select is((select body from public.league_messages where id = (select m from t)), 'Who is up for a match?', 'in one line, without the spaces around it');
select is((select user_id from public.league_messages where id = (select m from t)), pg_temp.who(1), 'in their own name');
select is(pg_temp.said(pg_temp.league()), 1::bigint, 'the channel says that there is something new');
select is(pg_temp.unread(), 0, 'my own message is not news to me');
select throws_ok(format('select public.send_league_message(pg_temp.league(), %L)', x), '22023', 'INVALID_MESSAGE', why)
  from (values ('', 'not nothing'), (E' \n\t ', 'not just spaces'), (null, 'nor null'), (repeat('a', 301), 'not too long')) v(x, why);
select lives_ok($$select public.send_league_message(pg_temp.league(), repeat('ώ', 300))$$, '300 letters are fine, in any alphabet');
select public.send_league_message(pg_temp.league(), U&'a\202Eb\200Bc');
select is((select body from public.league_messages where league_id = pg_temp.league() order by id desc limit 1), 'a b c', 'signs that hide or turn the writing around are taken out');
select throws_ok($$insert into public.league_messages (league_id, user_id, body) values (pg_temp.league(), pg_temp.who(2), 'I am 2')$$, '42501', null, 'nobody writes past the function');
select throws_ok($$update public.league_reads set read_id = 0$$, '42501', null, 'nor changes what was read');

-- ------------------------------------------------------------------ reading
select pg_temp.act_as(2);
select is((select count(*)::int from public.league_messages where league_id = pg_temp.league()), 3, 'the other member reads them');
select is(pg_temp.unread(), 3, 'and is told that there are three');
select lives_ok($$select public.read_league_chat(pg_temp.league(), (select m from t))$$, 'has read the first');
select is(pg_temp.unread(), 2, 'two are left');
select lives_ok($$select public.read_league_chat(pg_temp.league(), 9000000000000000)$$, 'has read more than there is');
select is(pg_temp.unread(), 0, 'nothing is left');
select is((select read_id from public.league_reads where league_id = pg_temp.league()), (select max(id) from public.league_messages where league_id = pg_temp.league()), 'but what comes next will be new');
select lives_ok($$select public.read_league_chat(pg_temp.league(), 1)$$, 'an old page says it has read less');
select is(pg_temp.unread(), 0, 'that changes nothing');
select lives_ok($$select public.send_league_message(pg_temp.league(), 'Me!')$$, 'answers');
select is((select count(*)::int from public.league_reads), 1, 'sees only their own marks');
select pg_temp.act_as(1);
select is(pg_temp.unread(), 1, 'the answer is new to the other');

-- ------------------------------------------------------------------ strangers
select pg_temp.act_as(4);
select is((select count(*)::int from public.league_messages) + (select count(*)::int from public.league_reads) + (select count(*)::int from public.league_unread()), 0, 'a stranger sees nothing');
select throws_ok($$select public.send_league_message(pg_temp.league(), 'Hello')$$, 'P0002', 'LEAGUE_NOT_FOUND', 'and writes nothing');
select throws_ok($$select public.send_league_message(null, 'Hello')$$, 'P0002', 'LEAGUE_NOT_FOUND', 'nor to nowhere');
select throws_ok($$select public.delete_league_message((select m from t))$$, 'P0002', 'MESSAGE_NOT_FOUND', 'and deletes nothing');
select ok(not public.is_league_channel('league:' || pg_temp.league()), 'and hears nothing');

-- ------------------------------------------------------------------ the channel
select pg_temp.act_as(2);
select ok(public.is_league_channel('league:' || pg_temp.league()), 'a member may listen');
select ok(not public.is_league_channel('league:' || (select other from t)), 'not to another league');
select ok(not public.is_league_channel('league:x') and not public.is_league_channel('') and not public.is_league_channel(null), 'nor to nonsense');
select set_config('realtime.topic', 'league:' || pg_temp.league(), true);
select is((select count(*)::int from realtime.messages where topic = 'league:' || pg_temp.league()), 4, 'hears that there were four messages');
select is((select array_agg(distinct key order by key) from realtime.messages m, jsonb_object_keys(m.payload - 'id') key where topic = 'league:' || pg_temp.league()), null, 'but not what they say');
select throws_ok($$insert into realtime.messages (topic, extension) values (realtime.topic(), 'broadcast')$$, '42501', null, 'and cannot speak on the channel');

-- ------------------------------------------------------------------ somebody new, deleting
select pg_temp.act_as(3);
select lives_ok('select public.join_league(pg_temp.league())', 'a third one joins');
select is(pg_temp.unread(), 0, 'what was said before is not new to them');
select is((select count(*)::int from public.league_messages where league_id = pg_temp.league()), 4, 'but they can read it');
select throws_ok($$select public.delete_league_message((select m from t))$$, 'P0002', 'MESSAGE_NOT_FOUND', 'a member cannot delete what another one wrote');
select pg_temp.act_as(2);
select lives_ok($$select public.delete_league_message((select max(id) from public.league_messages where user_id = pg_temp.who(2)))$$, 'but what they wrote themselves');
select lives_ok($$select public.send_league_message(pg_temp.league(), 'Something rude')$$, '(writes again)');
select pg_temp.act_as(1);
select lives_ok($$select public.delete_league_message((select max(id) from public.league_messages where user_id = pg_temp.who(2)))$$, 'the owner can delete everything');
select is((select count(*)::int from public.league_messages where league_id = pg_temp.league()), 3, 'both are gone');

-- ------------------------------------------------------------------ limits
select throws_ok($$do $x$ begin for n in 1 .. 7 loop perform public.send_league_message(pg_temp.league(), 'spam'); end loop; end $x$ $$, 'P0001', 'CHAT_TOO_FAST', 'not a hail of messages');
reset role;
update public.league_messages set created_at = now() - interval '1 hour';
insert into public.league_messages (league_id, user_id, body, created_at) select pg_temp.league(), pg_temp.who(2), 'old ' || n, now() - interval '1 hour' from generate_series(1, 510) n;
select pg_temp.act_as(1);
select public.send_league_message(pg_temp.league(), 'The latest');
select results_eq($$select count(*)::int, max(id) = (select id from public.league_messages where body = 'The latest') from public.league_messages where league_id = pg_temp.league()$$, 'values (500, true)', 'the last 500 stay');
delete from auth.users where id = pg_temp.who(2);
select is((select count(*)::int from public.league_messages where league_id = pg_temp.league() and user_id = pg_temp.who(2)), 0, 'an account that is deleted takes its messages along');

select * from finish();
rollback;
