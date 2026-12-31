-- =============================================================================
-- Football Legends — the match has learnt offside, golden goal and "first to"
--
-- A league may switch these on now. Only the format still has to be 11v11. Leagues that
-- exist keep the rules they have. web/src/lib/validation/league.ts has the same check for
-- the forms.
-- =============================================================================
create or replace function private.assert_playable_rules(p_rules jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_rules is null or not private.valid_league_rules(p_rules) then
    raise exception 'INVALID_LEAGUE_RULES' using errcode = '22023';
  end if;
  if p_rules -> 'format' <> '"11v11"'::jsonb then
    raise exception 'LEAGUE_RULE_NOT_SUPPORTED' using errcode = '22023', detail = 'format';
  end if;
end;
$$;
