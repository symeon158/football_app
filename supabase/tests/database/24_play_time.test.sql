-- How long somebody plays in a day: the answer of the day, what may be changed later, the parent's code, and what is counted.
begin;
create extension if not exists pgtap with schema extensions;
select plan(92);

insert into auth.users (id, email, raw_user_meta_data) select format('71aef1ae-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid, 'kid' || n || '@example.test', jsonb_build_object('username', 'Kid' || n) from generate_series(1, 5) n;
create function pg_temp.who(n int) returns uuid language sql as $$ select format('71aef1ae-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.who(n)), true) $$;
-- So long ago the time was last counted. / So long ago the day ended.
create function pg_temp.pass(p interval) returns void language sql security definer as $$ update public.play_times set seen_at = now() - p where user_id = (select auth.uid()) $$;
create function pg_temp.next_day() returns void language sql security definer as $$ update public.play_times set ends_at = now() - interval '1 second' where user_id = (select auth.uid()) $$;
create function pg_temp.used(p int) returns void language sql security definer as $$ update public.play_times set used = p where user_id = (select auth.uid()) $$;
create function pg_temp.an_hour_later() returns void language sql security definer as $$ update public.play_times set locked_until = locked_until - interval '1 hour' where user_id = (select auth.uid()) $$;
create function pg_temp.hashes(n int) returns text language sql security definer as $$ select code || ' ' || rescue from public.play_times where user_id = pg_temp.who(n) $$;
create function pg_temp.may(variadic p int[]) returns text language sql security definer as $$ select public.may_play(array(select pg_temp.who(x) from unnest(p) with ordinality u(x, i) order by i)) $$;
-- minutes/used/more/max, or "ask" when today has no answer yet
create function pg_temp.now_is(p jsonb) returns text language sql as $$
  select case when (p ->> 'chosen')::boolean then concat_ws('/', coalesce(p ->> 'minutes', 'free'), p ->> 'used', case when (p ->> 'more')::boolean then 'more' else '-' end) else 'ask' end || coalesce(' max ' || (p ->> 'max'), '') || coalesce(' ' || (p ->> 'error'), '') $$;
create temporary table t (rescue text, rescue2 text, hashes text);
insert into t values (null, null, null);
grant all on t to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

-- --------------------------------------------------------------- privileges
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name = 'play_times' and grantee in ('anon', 'PUBLIC', 'authenticated')), 0, 'nobody reads or writes the table directly');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is for signed-in users')
  from unnest(array['public.play_time(integer)', 'public.choose_play_time(integer, text)', 'public.extend_play_time()', 'public.save_parent_code(integer, text, text, text)', 'public.remove_parent_code(text)', 'public.allow_play_time(text, integer)']) f;
select ok(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'), f || ' is not for users')
  from unnest(array['public.may_play(uuid[])', 'private.end_of_day(text)', 'private.play_state(public.play_times)', 'private.parent_says(uuid, text)']) f;
select ok(has_function_privilege('service_role', 'public.may_play(uuid[])', 'execute'), 'the server asks before a match');

-- --------------------------------------------------------------- the answer of the day
set local role authenticated;
set local request.jwt.claims = '{}';
select throws_ok('select public.play_time()', '42501', 'NOT_AUTHENTICATED', 'only for signed-in users');
select pg_temp.act_as(1);
select is(pg_temp.now_is(public.play_time()), 'ask', 'on the first day everybody is asked');
select is(pg_temp.now_is(public.play_time(30)), 'ask', 'nothing is counted before the answer');
select is(pg_temp.may(1), null, 'and an old page that has not asked doesn''t stand in the way');
select throws_ok('select public.choose_play_time(-1)', '22023', 'INVALID_PLAY_TIME', 'no time below zero');
select throws_ok('select public.choose_play_time(601)', '22023', 'INVALID_PLAY_TIME', 'nor longer than ten hours');
select throws_ok('select public.extend_play_time()', 'P0001', 'PLAY_TIME_FIXED', 'nothing to make longer yet');
select is(pg_temp.now_is(public.choose_play_time(60, 'Europe/Athens')), '60/0/more', 'an hour');
select is((public.play_time() ->> 'code')::boolean, false, 'no parent''s code');
select throws_ok('select public.choose_play_time(120)', 'P0001', 'PLAY_TIME_FIXED', 'not longer any more');
select throws_ok('select public.choose_play_time(null)', 'P0001', 'PLAY_TIME_FIXED', 'nor without a limit');
select is(pg_temp.now_is(public.choose_play_time(60)), '60/0/more', 'the same answer from two windows is fine');
select is(pg_temp.now_is(public.choose_play_time(45)), '45/0/more', 'shorter at any time');
select is(pg_temp.now_is(public.extend_play_time()), '60/0/-', '15 minutes more');
select throws_ok('select public.extend_play_time()', 'P0001', 'PLAY_TIME_FIXED', 'but only once');

-- --------------------------------------------------------------- counting
select is(pg_temp.now_is(public.play_time(30)), '60/0/-', 'a browser that counts time which has not passed is not believed');
select pg_temp.pass('40 seconds');
select is(pg_temp.now_is(public.play_time(30)), '60/30/-', 'half a minute');
select is(pg_temp.now_is(public.play_time(30)), '60/30/-', 'a second device at the same time adds nothing');
select pg_temp.pass('5 hours');
select is(pg_temp.now_is(public.play_time(30)), '60/60/-', 'time out of sight is free');
select pg_temp.pass('5 hours');
select is(pg_temp.now_is(public.play_time(-900)), '60/60/-', 'time can''t be given back');
select is(pg_temp.now_is(public.play_time(null)), '60/60/-', 'nor is nothing counted');
select pg_temp.used(3599);
select is(pg_temp.may(1), null, 'a second is left: a match may begin');
select pg_temp.used(3600);
select is(pg_temp.may(1), 'PLAY_TIME_OVER', 'the time is over: no new match');
select is(pg_temp.may(2, 1), 'FRIEND_TIME_OVER', 'nor one with this friend');
select is(pg_temp.may(2), null, 'the friend alone is free');
select pg_temp.next_day();
select is(pg_temp.now_is(public.play_time(30)), 'ask', 'the next day asks again');
select is(pg_temp.may(1), null, 'and nothing of yesterday is left');
select is(pg_temp.now_is(public.choose_play_time(null)), 'free/0/-', 'no limit today');
select pg_temp.pass('1 minute');
select is(pg_temp.now_is(public.play_time(60)), 'free/60/-', 'it is counted all the same');
select is(pg_temp.may(1), null, 'and plays on');
select throws_ok('select public.extend_play_time()', 'P0001', 'PLAY_TIME_FIXED', 'there is nothing to make longer');
select is(pg_temp.now_is(public.choose_play_time(30)), '30/60/more', 'a limit after all');
select pg_temp.used(2500);
select is(pg_temp.now_is(public.extend_play_time()), '56/2500/-', 'when a match has gone over the time, the 15 minutes begin now');
select is(pg_temp.now_is(public.choose_play_time(0)), '0/2500/-', 'enough for today');
select is(pg_temp.may(1), 'PLAY_TIME_OVER', 'is over at once');

-- --------------------------------------------------------------- a parent's code
select pg_temp.act_as(2);
select throws_ok($$select public.save_parent_code(60)$$, '22023', 'INVALID_PARENT_CODE', 'a maximum needs a code');
select throws_ok($$select public.save_parent_code(60, '123')$$, '22023', 'INVALID_PARENT_CODE', 'of four digits');
select throws_ok($$select public.save_parent_code(60, 'abcd')$$, '22023', 'INVALID_PARENT_CODE', 'not letters');
select throws_ok($$select public.save_parent_code(5, '4711')$$, '22023', 'INVALID_PLAY_TIME', 'a day has at least 15 minutes');
select throws_ok($$select public.save_parent_code(null, '4711')$$, '22023', 'INVALID_PLAY_TIME', 'and a maximum');
select throws_ok($$select public.allow_play_time('4711', 30)$$, '22023', 'INVALID_PARENT_CODE', 'without a code there is nobody to allow more');
select is(pg_temp.now_is(public.choose_play_time(null)), 'free/0/-', 'the child has chosen no limit');
update t set rescue = public.save_parent_code(60, '4711', null, 'Europe/Athens') ->> 'rescue';
select matches((select rescue from t), '^[A-HJ-NP-Z2-9]{8}$', 'a rescue code comes with it');
select is(pg_temp.now_is(public.play_time()), '60/0/- max 60', 'the maximum holds from now on');
select ok(public.play_time()::text !~ '(rescue|[$]2)', 'the codes are never shown again');
select ok(pg_temp.hashes(2) !~ ('4711|' || (select rescue from t)) and pg_temp.hashes(2) ~ '^[$]2a[$]08[$].{53} [$]2a[$]08[$].{53}$', 'and are stored as hashes only');
select throws_ok('select public.extend_play_time()', 'P0001', 'PARENT_CODE_NEEDED', 'the child can''t go over it');
select is(pg_temp.now_is(public.choose_play_time(30)), '30/0/more max 60', 'less is always possible');
select is(pg_temp.now_is(public.extend_play_time()), '45/0/- max 60', 'and 15 minutes more, below the maximum');
select is(pg_temp.now_is(public.allow_play_time('0000', 30)), '45/0/- max 60 WRONG_PARENT_CODE', 'the wrong code allows nothing');
select is(pg_temp.now_is(public.allow_play_time('4711', 30)), '75/0/- max 60', 'the right one does, over the maximum too');
select pg_temp.next_day();
select is(pg_temp.may(2), 'PLAY_TIME_NOT_CHOSEN', 'with a code the question must be answered');
select is(pg_temp.may(1, 2), 'PLAY_TIME_OVER', 'whoever asks is told about themselves first');
select throws_ok('select public.choose_play_time(null)', 'P0001', 'PARENT_CODE_NEEDED', 'no limit is not for the child to say');
select throws_ok('select public.choose_play_time(61)', 'P0001', 'PARENT_CODE_NEEDED', 'nor more than the maximum');
select throws_ok($$select public.allow_play_time('4711', 30)$$, 'P0001', 'PLAY_TIME_NOT_CHOSEN', 'first the answer, then more');
select is(pg_temp.now_is(public.choose_play_time(60)), '60/0/- max 60', 'yesterday''s extra time is gone');
select is(pg_temp.now_is(public.save_parent_code(90)), '60/0/- max 60 WRONG_PARENT_CODE', 'the child can''t change the maximum');
select is(pg_temp.now_is(public.save_parent_code(90, '1111', '1111')), '60/0/- max 60 WRONG_PARENT_CODE', 'nor lay a new code over it');
select is(pg_temp.now_is(public.save_parent_code(90, null, '4711')), '90/0/- max 90', 'the parent can, and it holds today');
select is(pg_temp.now_is(public.remove_parent_code('1234')), '90/0/- max 90 WRONG_PARENT_CODE', 'the child can''t take it away');

-- --------------------------------------------------------------- guessing, and forgetting
select is(pg_temp.now_is(public.remove_parent_code(null)), '90/0/- max 90 WRONG_PARENT_CODE', 'no code is a wrong code');
select is((select count(*)::int from generate_series(1, 2) where public.remove_parent_code('1234') ->> 'error' = 'WRONG_PARENT_CODE'), 2, 'four wrong ones since the right one');
select is(public.remove_parent_code('1234') ->> 'error', 'PARENT_CODE_LOCKED', 'the fifth locks it');
select is(public.allow_play_time('4711', 30) ->> 'error', 'PARENT_CODE_LOCKED', 'now even the right one doesn''t open it');
select is(public.save_parent_code(60, null, (select lower(left(rescue, 4) || ' - ' || right(rescue, 4)) from t)) ->> 'error', null, 'but the rescue code does, however it is typed');
select is(public.allow_play_time('4711', 30) ->> 'error', null, 'and then the code works again');
select is((select count(*)::int from generate_series(1, 5) where public.remove_parent_code('1234') ->> 'error' is not null), 5, 'locked once more');
select pg_temp.an_hour_later();
select is(pg_temp.now_is(public.remove_parent_code('1234') - 'max'), '90/0/- WRONG_PARENT_CODE', 'an hour later it can be tried again');
update t set hashes = pg_temp.hashes(2), rescue2 = public.save_parent_code(60, '0815', '4711') ->> 'rescue';
select isnt((select rescue2 from t), (select rescue from t), 'a new code brings a new rescue code');
select is(public.remove_parent_code((select rescue from t)) ->> 'error', 'WRONG_PARENT_CODE', 'the old one is worthless');
select is(public.remove_parent_code((select rescue2 from t)) ->> 'code', 'false', 'the code is gone');
select lives_ok($$select public.remove_parent_code('1234')$$, 'pressed twice');

-- --------------------------------------------------------------- the morning
reset role;
select ok(private.end_of_day(z) > now() and private.end_of_day(z) <= now() + interval '25 hours' and (z = 'Nowhere/Land' or extract(hour from private.end_of_day(z) at time zone z) = 4), 'a day ends at four in the morning: ' || z)
  from unnest(array['Europe/Athens', 'America/Los_Angeles', 'Nowhere/Land']) z;
select is(private.end_of_day('Nowhere/Land'), private.end_of_day(null), 'an unknown place has the day of UTC');
set local role authenticated;
select pg_temp.act_as(3);
select public.choose_play_time(30, 'Europe/Athens');
select public.save_parent_code(60, '2222', null, 'Europe/Athens');
select pg_temp.next_day();
select public.choose_play_time(30, 'Pacific/Auckland');
reset role;
select is((select ends_at from public.play_times where user_id = pg_temp.who(3)), private.end_of_day('Europe/Athens'), 'with a parent''s code the browser can''t move the morning');

select lives_ok('delete from auth.users where id = pg_temp.who(3)', 'an account with a code can be deleted');
select is((select count(*)::int from public.play_times where user_id = pg_temp.who(3)), 0, 'and nothing of it is left');
select * from finish();
rollback;
