-- Friends: how two become friends, what the others may (not) know, and what friends can invite each other to.
begin;
create extension if not exists pgtap with schema extensions;
select plan(98);

insert into auth.users (id, email, raw_user_meta_data) select format('f41e4d00-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid, 'pal' || n || '@example.test', jsonb_build_object('username', 'Pal' || n) from generate_series(1, 8) n;
create function pg_temp.who(n int) returns uuid language sql as $$ select format('f41e4d00-0000-0000-0000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.who(n)), true) $$;
create temporary table t (code1 text, code2 text, league uuid, crew uuid, room uuid);
insert into t values (null, null, null, null, null);
create function pg_temp.friends() returns text language sql as $$ select coalesce(string_agg(username, ',' order by username), '') from public.get_friends() $$;
create function pg_temp.requests() returns text language sql as $$ select coalesce(string_agg((case when incoming then '<' else '>' end) || username, ',' order by username), '') from public.get_friend_requests() $$;
create function pg_temp.invitations() returns text language sql as $$ select coalesce(string_agg(kind || ':' || host, ',' order by kind, host), '') from public.my_invitations() $$;
create function pg_temp.rules() returns jsonb language sql as $$ select '{"format":"5v5","halfMinutes":3,"offside":false,"goldenGoal":false,"firstTo":0,"homePitch":"grass"}'::jsonb $$;
grant all on t to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

-- --------------------------------------------------------------- privileges
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name in ('friendships', 'friend_requests', 'friend_codes', 'friend_invites') and grantee in ('anon', 'PUBLIC', 'authenticated')), 0, 'nobody reads or writes the tables directly');
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ' is for signed-in users')
  from unnest(array['public.friend_limits()', 'public.my_friend_code()', 'public.renew_friend_code()', 'public.friend_invitation(text)', 'public.add_friend(text)', 'public.ask_friend(text)', 'public.answer_friend(uuid, boolean)',
                    'public.remove_friend(uuid)', 'public.get_friends()', 'public.get_friend_requests()', 'public.friend_suggestions()', 'public.friend_state(text)', 'public.invite_friend(uuid, uuid, uuid)',
                    'public.dismiss_invitation(uuid)', 'public.my_invitations()', 'public.my_news()']) f;
select ok(not has_function_privilege('authenticated', f, 'execute'), f || ' is for nobody')
  from unnest(array['private.friend_code()', 'private.are_friends(uuid, uuid)', 'private.befriend(uuid, uuid)', 'private.friend_by_code(text, uuid)']) f;

-- --------------------------------------------------------------- with a code
set local role authenticated;
select pg_temp.act_as(1);
update t set code1 = public.my_friend_code();
select matches((select code1 from t), '^[A-HJ-NP-Z2-9]{8}$', 'everybody has a code');
select is(public.my_friend_code(), (select code1 from t), 'it stays the same');
select results_eq('select mine, friends from public.friend_invitation((select code1 from t))', 'values (true, false)', 'I know my own');
select throws_ok('select public.add_friend((select code1 from t))', '22023', 'CANNOT_BEFRIEND_SELF', 'nobody is their own friend');
select pg_temp.act_as(2);
select results_eq('select username, mine, friends from public.friend_invitation((select code1 from t))', $$values ('Pal1', false, false)$$, 'the code tells whose it is');
select throws_ok($$select public.add_friend('AAAAAAAA')$$, 'P0002', 'FRIEND_CODE_NOT_FOUND', 'another code is nobody''s');
select throws_ok('select public.add_friend(null)', 'P0002', 'FRIEND_CODE_NOT_FOUND', 'nor is none');
select is(public.add_friend((select ' ' || lower(left(code1, 4)) || '-' || right(code1, 4) from t)), 'Pal1', 'with the code they are friends, however it is typed');
select lives_ok('select public.add_friend((select code1 from t))', 'pressed twice');
select is(pg_temp.friends(), 'Pal1', 'one sees the other');
select is(public.friend_state('pal1'), 'friends', 'the button knows');
select is((select friends from public.friend_invitation((select code1 from t))), true, 'so does the link');
select pg_temp.act_as(1);
select is(pg_temp.friends(), 'Pal2', 'and the other way round');
select isnt(public.renew_friend_code(), (select code1 from t), 'a new code');
select pg_temp.act_as(3);
select throws_ok('select public.add_friend((select code1 from t))', 'P0002', 'FRIEND_CODE_NOT_FOUND', 'makes the old one useless');
select is(pg_temp.friends() || pg_temp.requests(), '', 'a third one knows nothing of the two');

-- --------------------------------------------------------------- by name
select is(public.ask_friend(' @pal1 '), 'asked', 'asks by name');
select is(public.ask_friend('Pal1'), 'asked', 'asks twice');
select is(pg_temp.requests(), '>Pal1', 'there is one request');
select is(public.friend_state('Pal1'), 'asked', 'the button knows');
select throws_ok($$select public.ask_friend('nobody_here')$$, 'P0002', 'MANAGER_NOT_FOUND', 'no such manager');
select throws_ok($$select public.ask_friend(null)$$, 'P0002', 'MANAGER_NOT_FOUND', 'nor none');
select throws_ok($$select public.ask_friend('PAL3')$$, '22023', 'CANNOT_BEFRIEND_SELF', 'not oneself');
select throws_ok('select public.answer_friend(pg_temp.who(1), true)', 'P0002', 'REQUEST_NOT_FOUND', 'nobody answers their own request');
select pg_temp.act_as(1);
select is(pg_temp.requests(), '<Pal3', 'the other one is asked');
select is((public.my_news() ->> 'requests')::int, 1, 'and told so on every page');
select is(public.friend_state('Pal3'), 'asks', 'and on the manager''s page');
select lives_ok('select public.answer_friend(pg_temp.who(3), true)', 'says yes');
select lives_ok('select public.answer_friend(pg_temp.who(3), true)', 'pressed twice');
select is(pg_temp.friends() || ' ' || pg_temp.requests(), 'Pal2,Pal3 ', 'friends, and the request is gone');

select pg_temp.act_as(4);
select is(public.ask_friend('Pal1'), 'asked', 'somebody else asks');
select pg_temp.act_as(1);
select lives_ok('select public.answer_friend(pg_temp.who(4), false)', 'and is refused');
select is(pg_temp.requests(), '', 'the request is gone');
select is(public.friend_state('Pal4'), 'none', 'for the one who refused');
select pg_temp.act_as(4);
select is(pg_temp.requests() || ' ' || public.friend_state('Pal1'), '>Pal1 asked', 'the other one is not told');
select is(public.ask_friend('Pal1'), 'asked', 'not even when they ask again');
select pg_temp.act_as(1);
select is(pg_temp.requests(), '', 'and nobody is bothered');
select is(public.ask_friend('Pal4'), 'asked', 'the one who refused has changed their mind');
select is(pg_temp.friends(), 'Pal2,Pal3', 'the old request is not taken for a yes');
select pg_temp.act_as(4);
select is(public.ask_friend('Pal1'), 'friends', 'both have asked: friends');

-- ------------------------------------------------------- not friends any more
select pg_temp.act_as(1);
update t set code1 = public.my_friend_code();
select lives_ok('select public.remove_friend(pg_temp.who(4))', 'a friend is removed');
select is(pg_temp.friends() || ' ' || pg_temp.requests(), 'Pal2,Pal3 ', 'and gone');
select pg_temp.act_as(4);
select is(pg_temp.friends() || ' ' || pg_temp.requests() || ' ' || public.friend_state('Pal1'), '  none', 'on both sides');
select throws_ok('select public.add_friend((select code1 from t))', 'P0002', 'FRIEND_CODE_NOT_FOUND', 'the code does not bring them back');
select is((select count(*)::int from public.friend_invitation((select code1 from t))), 0, 'nor does the link');
select is(public.ask_friend('Pal1') || ' ' || pg_temp.requests(), 'asked >Pal1', 'asking looks as always');
select pg_temp.act_as(1);
select is(pg_temp.requests(), '', 'but does not arrive');
select pg_temp.act_as(4);
update t set code2 = public.my_friend_code();
select pg_temp.act_as(1);
select is(public.add_friend((select code2 from t)), 'Pal4', 'the one who left can come back');
select lives_ok('select public.remove_friend(pg_temp.who(4))', '(and goes again)');
select is(public.ask_friend('Pal5'), 'asked', 'asks somebody');
select lives_ok('select public.remove_friend(pg_temp.who(5))', 'and takes it back');
select pg_temp.act_as(5);
select is(pg_temp.requests(), '', 'nothing has happened');

-- --------------------------------------------------------------- suggestions
select pg_temp.act_as(1);
update t set league = public.create_league('Pals', pg_temp.rules());
select pg_temp.act_as(6);
select public.join_league((select league from t));
select results_eq('select username, league from public.friend_suggestions()', $$values ('Pal1', 'Pals')$$, 'somebody from my league');
select is(public.ask_friend('Pal1'), 'asked', 'is asked');
select is((select count(*)::int from public.friend_suggestions()), 0, 'and not suggested any more');
select pg_temp.act_as(1);
select is((select count(*)::int from public.friend_suggestions()), 0, 'nor the other way round');

-- --------------------------------------------------------------- invitations
select throws_ok('select public.invite_friend(pg_temp.who(7), (select league from t))', '42501', 'NOT_FRIENDS', 'only friends are invited');
select throws_ok('select public.invite_friend(pg_temp.who(2))', '22023', 'INVALID_INVITATION', 'to something');
select throws_ok('select public.invite_friend(pg_temp.who(2), gen_random_uuid())', 'P0002', 'LEAGUE_NOT_FOUND', 'that there is');
select lives_ok('select public.invite_friend(pg_temp.who(2), (select league from t))', 'into the league');
select lives_ok('select public.invite_friend(pg_temp.who(2), (select league from t))', 'pressed twice');
select pg_temp.act_as(2);
select results_eq('select kind, target, host, league from public.my_invitations()', $$select 'league', league, 'Pal1', 'Pals' from t$$, 'the friend sees one invitation');
select throws_ok('select public.invite_friend(pg_temp.who(1), (select league from t))', 'P0002', 'LEAGUE_NOT_FOUND', 'a league one is not in cannot be passed on');
select lives_ok('select public.join_league((select league from t))', 'and joins');
select is(pg_temp.invitations(), '', 'the invitation has done its work');

select pg_temp.act_as(1);
select public.create_career_player('Host', 9, 'ST', 'left', 'finisher', '{"head":3,"height":182,"build":2,"boots":4}');
update t set crew = public.open_crew(6, '5v5', 'normal');
select throws_ok('select public.invite_friend(pg_temp.who(3), p_crew => (select crew from t))', 'P0002', 'FRIEND_HAS_NO_PLAYER', 'a career player is needed');
select pg_temp.act_as(3);
select public.create_career_player('Guest', 9, 'ST', 'left', 'finisher', '{"head":3,"height":182,"build":2,"boots":4}');
select pg_temp.act_as(1);
select lives_ok('select public.invite_friend(pg_temp.who(3), p_crew => (select crew from t))', 'into the same team');
select lives_ok($$update t set room = public.open_live_room(6, null, pg_temp.who(3), '3v3')$$, 'and to a live match, without a league');
select throws_ok($$select public.open_live_room(6, null, pg_temp.who(7))$$, '42501', 'NOT_FRIENDS', 'but only a friend');
select pg_temp.act_as(3);
select is(pg_temp.invitations(), 'crew:Pal1,live:Pal1', 'both wait');
select results_eq($$select target, minutes, format, id is null from public.my_invitations() where kind = 'live'$$, $$select room, 6, '3v3', true from t$$, 'with the format and the length');
select is(jsonb_array_length(public.my_news() -> 'invitations'), 2, 'on every page');
select lives_ok($$select public.dismiss_invitation((select id from public.my_invitations() where kind = 'crew'))$$, 'one is not wanted');
select is(pg_temp.invitations(), 'live:Pal1', 'and goes');
select pg_temp.act_as(7);
select is(pg_temp.invitations() || (public.my_news() ->> 'requests') || (public.my_news() ->> 'messages'), '00', 'others know nothing of all this');

-- --------------------------------------------------------------- limits, and leaving
reset role;
insert into auth.users (id, email, raw_user_meta_data) select format('f41e4d00-0000-0000-0001-%s', lpad(n::text, 12, '0'))::uuid, 'many' || n || '@example.test', jsonb_build_object('username', 'many' || n) from generate_series(1, 30) n;
insert into public.friend_requests (from_id, to_id) select pg_temp.who(7), format('f41e4d00-0000-0000-0001-%s', lpad(n::text, 12, '0'))::uuid from generate_series(1, 30) n;
set local role authenticated;
select pg_temp.act_as(7);
select throws_ok($$select public.ask_friend('Pal8')$$, 'P0001', 'TOO_MANY_REQUESTS', 'thirty open requests are enough');
reset role;
delete from auth.users where id = pg_temp.who(1);
select is((select count(*)::int from public.friendships where pg_temp.who(1) in (user_a, user_b)) + (select count(*)::int from public.friend_requests where pg_temp.who(1) in (from_id, to_id)) + (select count(*)::int from public.friend_codes where user_id = pg_temp.who(1)), 0, 'an account that is deleted leaves nothing behind');

select * from finish();
rollback;
