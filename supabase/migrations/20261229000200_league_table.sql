-- =============================================================================
-- Football Legends — the results behind a league's table
--
-- In a league everyone plays everyone twice: once at home (they move the players
-- themselves) and once away (the other member does, against their saved squad).
-- For each home match the FIRST one started in the league counts, whatever happens
-- to it. So neither playing a lost match again nor playing one weak friend many
-- times is worth anything; further matches are extras and are not in here.
--
-- Nothing is stored for this: the results are read from the matches, and the table
-- is worked out from them (web/src/lib/game/league-table.ts). When a manager deletes
-- the account, their matches leave the table on both sides.
-- =============================================================================

-- Members can't read each other's matches (RLS), and don't need to: this gives them who
-- played whom and the score, nothing else. match_id only for those who may open the match.
create or replace function public.league_results(p_league uuid)
returns table (home_id uuid, away_id uuid, played boolean, home_goals smallint, away_goals smallint, played_at timestamptz, match_id uuid)
language sql stable security definer set search_path = ''
as $$
  select f.user_id, f.opponent_user_id, f.done,
         case when f.done then f.home_score end, case when f.done then f.away_score end, f.completed_at,
         case when f.user_id = auth.uid() or (f.done and f.opponent_user_id = auth.uid()) then f.id end
    from (
      select distinct on (m.user_id, m.opponent_user_id) m.*, m.status = 'completed' as done
        from public.matches m
        join public.league_members h on h.league_id = m.league_id and h.user_id = m.user_id
        join public.league_members a on a.league_id = m.league_id and a.user_id = m.opponent_user_id
       where m.league_id = p_league
       order by m.user_id, m.opponent_user_id, m.created_at, m.id
    ) f
   where public.is_league_member(p_league)
   order by f.completed_at desc nulls last, f.id;
$$;

revoke execute on function public.league_results(uuid) from public, anon;
grant execute on function public.league_results(uuid) to authenticated;
