# Football Legends — Architecture

Status: **All 9 phases complete.** Deployment: see `DEPLOYMENT.md`; launch readiness: `LAUNCH_CHECKLIST.md`. This document is
updated at the end of each phase.

## 1. Folder structure

```
football_app/
├── web/                          Next.js 16 app (deployed to Vercel, root dir = web)
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx                  Landing page (static)
│   │   │   ├── (auth)/                   Sign-in / sign-up pages + server actions
│   │   │   ├── (game)/                   Signed-in area: dashboard, and later club,
│   │   │   │                             collection, team, stadium, marketplace, …
│   │   │   └── auth/confirm/route.ts     E-mail confirmation / PKCE callback
│   │   ├── components/
│   │   │   ├── ui/                       shadcn/ui primitives (Base UI)
│   │   │   ├── brand/                    Original logo artwork
│   │   │   ├── shell/                    Sidebar, mobile tab bar + "More" sheet, top bar, user menu
│   │   │   ├── game/                     PlayerCard, TiltCard, Crest, Coins, StadiumIllustration
│   │   │   ├── collection/               Filter bar (URL-driven)
│   │   │   ├── players/                  Attribute meters, comparison chart (Recharts)
│   │   │   └── dashboard/                Dashboard panels
│   │   ├── lib/
│   │   │   ├── supabase/                 client.ts (browser), server.ts (RSC/actions),
│   │   │   │                             proxy.ts (session refresh), admin.ts (server-only)
│   │   │   ├── data/                     Server-only data loaders (RLS-scoped): viewer, dashboard
│   │   │   ├── game/                     Pure, unit-tested rules: progression (XP→level),
│   │   │   │                             team rating, challenge periods, rarity styles
│   │   │   ├── navigation.ts             Single source for all screens + their roadmap phase
│   │   │   ├── validation/               zod schemas shared by forms and actions
│   │   │   ├── env.ts / env.server.ts    Validated configuration (public / secret)
│   │   │   ├── routes.ts                 Protected routes + open-redirect guard
│   │   │   └── errors.ts                 DB error code → user message mapping
│   │   ├── types/database.ts             Generated from the schema (supabase gen types)
│   │   └── proxy.ts                      Next.js proxy (formerly middleware)
│   └── scripts/smoke.mjs                 End-to-end smoke test
├── supabase/
│   ├── config.toml                       Local stack + auth settings
│   ├── migrations/                       Versioned SQL (the source of truth)
│   └── tests/database/                   pgTAP tests (provisioning, economy, RLS)
├── src/football_app/                     Python (uv) tooling: catalogue generator,
│                                         home for future analytics jobs
├── tests/                                Python tests
└── docs/ARCHITECTURE.md
```

Future phases add `web/src/features/<domain>/` (cards, team-builder, stadium, market,
match-engine, challenges) for domain components and logic, keeping `app/` thin.

## 2. Architecture

```
 Browser ──(HTTPS, publishable key + user JWT cookie)──▶ Next.js on Vercel
   │                                                      │  Server Components: read via RLS
   │                                                      │  Server Actions: validate (zod) → RPC
   │                                                      ▼
   └──────────(direct reads, RLS-scoped)──────────▶ Supabase
                                                     ├── Auth (JWT, e-mail/password)
                                                     ├── Postgres
                                                     │    ├── public.*  tables + RLS
                                                     │    ├── public.*  RPCs (SECURITY DEFINER, validate auth.uid())
                                                     │    └── private.* internal helpers, audit log (not exposed)
                                                     └── Storage: game-assets bucket (public read)
```

Principles

1. **The database is the security boundary.** Every rule that protects value — coins, card
   ownership, stadium levels, match results, rewards — is enforced in Postgres (constraints,
   RLS, column grants, SECURITY DEFINER functions). The Next.js layer adds validation and UX,
   but even a hand-crafted API call with the user's own token cannot bypass the rules.
2. **Writes that move value go through one function.** `private.apply_coin_transaction`
   is the only code path that changes a balance. It locks the wallet row, is idempotent per
   `(user_id, idempotency_key)`, refuses negative balances and writes an append-only ledger.
   Future RPCs (`buy_card`, `open_pack`, `upgrade_stadium`, `play_match`, `claim_challenge`)
   compose it inside a single transaction.
3. **Game rules run server-side and deterministically.** The match engine (Phase 7) will be
   a pure TypeScript module with a seeded PRNG, invoked from a server action; the seed and
   engine version are stored on `matches` so every result can be replayed and tested.
4. **Thin pages, typed data.** Pages render; loaders in `lib/data` fetch; generated
   `Database` types keep queries type-safe end to end.
5. **Cache Components.** The app uses Next 16 `cacheComponents`: static shells are
   prerendered, user-specific parts stream in behind `<Suspense>`.

## 2b. UI architecture (Phase 2)

- **Shell**: `(game)/layout.tsx` renders a static shell — sidebar on `lg+`, bottom tab bar
  (Home, Cards, Team, Match, More) on phones/tablets. Only the top-bar status (coins, level,
  avatar) is user-specific and streams behind `<Suspense>`.
- **Data**: `getViewer()` is wrapped in React `cache()` so the top bar and page share one
  profile+wallet query per request. `getDashboard()` runs ten RLS-scoped queries in parallel.
- **Game rules in pure functions** (`lib/game/*`): XP thresholds `50·L·(L−1)`, team overall =
  mean effective rating of the XI (100 % natural position, 90 % related, 75 % other, 30 % GK
  mismatch; empty slots count 0), UTC daily/ISO-week challenge buckets. Phase 4/7/8 server code
  reuses these so the UI and the server agree.
- **Cards**: `PlayerCard` uses CSS container queries so text scales with card width; rarity
  visuals come from one table (`RARITY_STYLE`); hover sheen respects `prefers-reduced-motion`.
- **Responsive rules**: grids declare `grid-cols-1` on mobile (a `minmax(0,1fr)` track) so wide
  children like the swipeable card strip cannot widen the page; verified at 390, 820 and 1440 px.
- Screens from later phases render a "Coming soon" state, so navigation never dead-ends.

## 2c. Cards, collection and profiles (Phase 3)

- **Read models** (`20261124000100_collection_views.sql`): `card_catalog` (card + player bio,
  flattened) and `my_collection` (owned copies + catalogue + `is_starter`). Both are
  `security_invoker`, so RLS on the base tables still decides what a caller sees.
  `public.search_key()` gives accent-insensitive search ("moreirao" finds "Moreirão"), indexed.
- **Collection** (`/collection`): filters live in the URL (search, position, rarity, nation,
  sort, page) and are parsed with zod; tampered values fall back to defaults. Works as a plain
  GET form without JS; with JS, selects apply instantly and search is debounced.
- **Player profile** (`/players/[id]`): tilting card, attribute *meter list* (one hue — values
  are magnitudes), info, biography, career table, copies owned.
- **Compare** (`/players/compare?ids=a,b,c`): Recharts grouped horizontal bars. Series colours
  are categorical slots 1–3, validated against our surface (CVD ΔE ≥ 9.4, contrast ≥ 3:1), with a
  legend and a head-to-head table as the accessible data view (best value marked ▲, not colour).

### Framework rules learned in Phase 3 (keep these)

1. **Session work never runs in prefetches.** `(game)/layout.tsx` sets
   `ensureStatic = "prefetch"` and `requireUserId()` awaits `navigation()`. Without this, every
   visible `<Link>` triggered a *runtime prefetch* — a full authenticated render with DB queries
   (~17 per page view) — which queued real navigations behind it.
2. **Supabase server clients are only created at request time.** `createClient()` awaits
   `connection()` first. `createServerClient()` starts a detached auth task that calls
   `Date.now()`; inside a prerender phase Next.js rejects that and the streamed page never
   finishes (observed as pages stuck after the static shell).
3. **Path-dependent client UI goes behind `<Suspense>`.** The navs read `usePathname()`, which is
   request-time data on dynamic routes; they render a static, highlight-free fallback.

### Database privilege hardening

Supabase's global default privileges grant EXECUTE on every new function to `anon` and
`authenticated` in *every* schema, and a schema-level revoke cannot override them. Phase 3 revokes
EXECUTE on all `private` functions explicitly and changes the defaults for that schema; every new
`public` function must revoke from `anon`/`public` itself. `tests/database/04` audits this: it
fails if `authenticated` can execute anything in `private`, or `anon` anything in `public` except
`is_username_available`.

## 2d. Team builder and squads (Phase 4)

- **One write path for line-ups.** `save_lineup(team, formation, tactic, captain, slots)` replaces a
  squad atomically (team row locked) after checking: caller owns the squad and every card, slots
  0–22 unique, one copy of each player, captain in the starting XI. `create_team` (optional copy of
  another squad; 5-squad limit) and `delete_team` (never the last; re-activates another) complete
  the set. Direct client INSERT/UPDATE/DELETE on `team_players` and on lineup columns of `teams` is
  revoked; only identity columns (name, crest, colours) stay directly editable under RLS.
- **Rules in pure TypeScript** (`lib/game/lineup.ts`, unit-tested): chemistry per starter =
  position fit (natural 4 · related 2 · other 0) + club links (1 → 2, 2+ → 3) + nation links
  (1/2/3+ → 1/2/3), max 10; team chemistry = total ÷ 110 as 0–100, empty slots count 0. Also line
  ratings (GK/DEF/MID/ATT), `placeCard` (swap / replace / one copy per player), `autoPick` (greedy
  best effective rating, deterministic) and `validateLineup` (mirrors the RPC's checks).
- **UI** (`/team`): pitch drawn from `formation_slots` coordinates; drag-and-drop via `@dnd-kit/core`
  (pointer, touch with a press delay, keyboard) and tap-to-select as an equal alternative; live
  rating, chemistry and warnings; captain, tactic, formation; unsaved-change guard and a sticky save
  bar on phones. `/club` manages squads (create/copy, rename, crest template + colours, set active,
  delete).
- The builder is keyed by squad id only: after a save the refreshed server state equals local state,
  so it doesn't remount (remounting dropped the "Line-up saved." confirmation).

## 2e. Economy, marketplace and packs (Phase 5)

- **Purchases are single DB transactions.** `buy_card(card, key)` and `open_pack(pack, key)` charge
  through `private.apply_coin_transaction` and grant cards in the same transaction. Price,
  balance, availability, a 500-card collection cap and per-pack daily limits are decided in the
  database; the server actions only validate input shape.
- **Idempotent by design.** The client creates one key per purchase *intent* (reused on retry).
  The ledger's `unique(user_id, idempotency_key)` plus `card_ownership.coin_transaction_id unique`
  and `pack_openings.coin_transaction_id unique` mean a double-click, replay or concurrent duplicate
  returns the original result and is never charged twice (verified via the real UI by
  double-clicking Confirm).
- **Transparent odds.** `card_pack_odds` (basis points, sum = 10,000 per pack — tested) is both shown
  on the Packs page and read by `private.draw_rarity`; a pgTAP test checks 20,000 draws against the
  published odds. Each pack's guarantee applies to its first card. Coins are earned only through
  play; there are no real-money purchases.
- **History.** `/marketplace/history` renders the append-only ledger with readable descriptions.
- Server actions that redirect must `refresh()` first, otherwise the preserved layout (top-bar
  coin balance) stays stale.

## 2f. Stadium builder (Phase 6)

- `upgrade_stadium(category, expected_level, key)` is the only way a level changes: one transaction
  that locks the stadium row, checks the caller's expected level (`STADIUM_LEVEL_CHANGED` instead of
  charging for a level the player didn't see), charges through `apply_coin_transaction`, raises the
  level and logs `stadium_upgrades`. Idempotent per client key. Name and design stay directly
  editable (column grants); levels are not.
- Rules in `lib/game/stadium.ts` (tested): capacity table mirrors the generated column; stadium
  level = floored average; **home advantage** = sum of the reached levels' `bonus_pct` (0–15%);
  **matchday income** = capacity ÷ 100 FC per home match. Both feed the Phase 7 engine.
- The illustration grows per category (tiers, floodlights, turf, roof/buildings) in four original
  designs (classic, modern, bowl, fortress).

### Reliability rules learned in Phase 6 (keep these)

1. **Never import a constant from a `"use client"` module into server code** — the server receives a
   client *reference*, not the value, with no build or type error. It crashed the stadium history and
   had silently blanked the compare-page colours since Phase 3. `npm run check:boundaries` enforces it.
2. **Every game page has an error boundary** (`(game)/error.tsx`, with retry) and the layout's top bar
   degrades to a placeholder instead of throwing (`unstable_rethrow` keeps redirects/bailouts working).
   Verified by stopping the REST container: the shell stays, the error page shows, "Try again" recovers.
3. **Every server-side Supabase request has a 10 s timeout** (`fetchWithTimeout`), so nothing can hang a
   render; timed-out writes are safe to retry because they are idempotent.
4. Local-dev note: on Windows + Docker Desktop, requests from the Next server to the local gateway
   occasionally take several seconds in bursts (measured: time spent waiting for response headers,
   while Postgres is idle and direct REST calls stay ~100 ms). This explains the sporadic slow loads
   seen since Phase 3; it is environmental, not application logic.

## 2g. Match engine (Phase 7)

**Trust boundary.** The engine (`lib/engine/`) runs only on the server. The `kickOff` server action
identifies the user from the verified session, reads *their* squad/cards/stadium through RLS,
generates a seed with `crypto`, simulates, and stores the result with `record_match()` — which only
the **service role** may execute (`createAdminClient`, secret key server-only). Signed-in users
cannot call it, insert matches, or edit XP. `record_match` itself validates the payload (score must
equal the goal events, enums, sizes), links events only to cards the user owns, and **decides the
rewards**: `match_rewards()` (win/draw/loss × difficulty 0.75/1/1.5) + 10 FC per goal (max 50) +
stadium matchday income; XP → `level_for_xp()` (mirrors `progression.ts`, tested). Limits: 5 s
cooldown, 60 matches/day, rewards for the first 30/day. Kick-off is idempotent (server-rendered key
per form), so double submits return the same match.

There are two ways to play, chosen on the kick-off form: **play it yourself** (the default: the user moves
the footballers, see *Play it yourself* below) and **manage the team** (this engine plays, the user decides
from the touchline). Both start with `start_match()` and are settled by `finish_match()`, so rewards,
records, challenges and leaderboards treat them alike. In neither can the browser send a score.

**Determinism.** `Rng` (mulberry32) is the only source of randomness; `simulateMatch(input)` is pure.
The full input (both team sheets, seed, home bonus) is stored in `matches.team_snapshot`; every match
page re-simulates it and shows **Verified replay** when the result is identical. Changing the engine
means bumping `ENGINE_VERSION`.

**Model.** Per minute: possession from midfield strength (logistic), chance probability from attack ÷
defence, shot quality (xG), on-target and finishing vs goalkeeper; cards (second yellow → red, rare
straight reds), up to 3 AI substitutions per side, red cards weaken a side. Inputs: effective ratings
(out-of-position penalty), formation lines, chemistry (×0.9–1.1), captain (+1%), tactic, and a fifth of
the stadium's home bonus. Calibrated over thousands of matches (`calibrate.test.ts`): equal teams ≈
2.6 goals, 37/25/38 W/D/L; +6 rating ≈ 61% wins; maxed stadium ≈ +8 points of win rate; ≈21 shots,
3.1 yellows, 0.18 reds per match. Tests assert these ranges plus invariants over 300 matches.

**Match screen.** Live-style replay of the stored timeline (clock, score, 1×/4×, skip), then stats,
player ratings, man of the match and rewards. The top bar's coins/level are masked during a live
replay (`data-match-live`) so the reward can't spoil the result.

## 2h. Challenges, achievements, leaderboards, profiles (Phase 8)

- **Progress is derived, not counted.** `private.metric_value(user, metric, from, to)` computes every
  metric from authoritative data at read time: matches played/won, goals and clean sheets in the
  period window; cards owned (all / rare+ / legendary+); stadium level; manager level; best squad
  rating and chemistry. Nothing to drift or tamper with. Periods: daily (UTC day), weekly (ISO week),
  one-off (team-building, milestones).
- **Claims** — `claim_challenge` / `claim_achievement` lock the player, verify completion and
  "not yet claimed", then pay via `private.award` → ledger key `challenge:<id>:<period>` /
  `achievement:<id>`, so each reward pays once per period. Users cannot write `user_challenges` or
  `user_achievements` directly.
- **Squad metrics in SQL.** `teams.overall_cached` / `chemistry_cached` are refreshed by
  statement-level triggers on `team_players` (and on formation changes) using SQL ports of the
  TypeScript rules. `parity.integration.test.ts` saves 25 random line-ups through `save_lineup` and
  asserts SQL == TypeScript exactly.
- **Leaderboards** (`get_leaderboard`): level/XP, wins, goals (weekly or all-time), team rating, club
  value; ranks with ties, top N plus the caller's own row. Returns public game identity only.
- **Profiles** — `get_manager_profile(username)` returns a safe, game-only view (no e-mail) used by
  `/profile` (editable display name + 12 original avatars) and `/managers/[username]`.

## 2i. Testing, security review, deployment (Phase 9)

- **Security audit as tests.** `10_security_audit.test.sql` checks the whole schema: RLS on every
  table, `search_path` on every SECURITY DEFINER function, no anon table grants, no client writes to
  value-bearing tables, updatable columns limited to the 8 cosmetic ones, security_invoker views,
  private schema unreachable, `record_match` service-role only, no storage write policies. Verified to
  catch planted violations.
- **Account lifecycle.** Settings offers password change (re-verifies the current password on an
  isolated client), a full JSON data export (via the user's RLS-scoped client) and permanent account
  deletion (username + password confirmation; auth admin API; cascades tested; audit log scrubbed).
  Deletion runs as `supabase_auth_admin`, so trigger functions reached by the cascade are SECURITY
  DEFINER (structural guard in `11_account_deletion.test.sql`).
- **HTTP hardening.** CSP without nonces (nonce CSP is incompatible with Partial Prerendering),
  frame-ancestors none, nosniff, referrer/permissions policies, COOP, HSTS + upgrade-insecure-requests
  on HTTPS only, `X-Powered-By` removed. `shadcn` moved to devDependencies (CLI only), so production
  dependencies audit clean.
- **Test pyramid in CI.** Vitest → pgTAP → SQL↔TS parity → HTTP smoke (game + account) → Playwright
  (desktop journeys + phone overflow/tap) on a real local Supabase stack.

## 2j. Post-launch: password reset and manager challenges

- **Password reset.** `/forgot-password` calls `resetPasswordForEmail` (same reply whether or not the
  address exists); the e-mailed link signs the player in through `/auth/confirm` and lands on the
  signed-in-only `/reset-password`. Tested end to end through the local Mailpit inbox.
- **Challenges (friend matches).** A manager plays another manager's *saved active squad*; the opponent
  need not be online. `get_friendly_opponent(username)` (SECURITY DEFINER, authenticated) exposes only
  what a challenger may see: public profile, active formation/tactic/line-up with public card stats and
  the head-to-head record. The server builds both team sheets with the same `buildTeamSheet` and engine,
  and `record_match` (still service-role only) stores `opponent_user_id`/`opponent_team_id`.
  The database forces normal-difficulty rewards, shares the daily allowance and caps paid matches at
  `friendly_limits().rewarded_per_opponent` (5) per opponent per UTC day against coin farming.
  RLS lets the opponent read matches against their club; when they delete their account a
  SECURITY DEFINER trigger renames those matches to "Deleted club" and unlinks them.
  UI word: *challenge* (a "friendly" remains an unpaid match after the daily allowance).
- **Key moments (interactive matches).** Every kick-off creates the match row as `in_progress`
  (`start_match`, service role) with the seed and both team sheets, so the match is fixed from that
  point. The engine's `playMatch(input, decisions)` pauses at up to six moments — half-time team
  talk, a 75' call, up to three big chances (shoot / pass / dribble, spread over the match) and maybe a
  penalty (pick a corner). Outcomes use a second seeded stream, so a match is fully determined by
  seed + decisions, choices never change what happened before them, and classic matches (no
  `keyMoments`) replay exactly as before. `decideMoment` stores each decision with
  `record_match_decision` **before** computing its outcome (strict order, idempotent, no changes),
  then advances; at full time `finish_match` validates and pays as `record_match` always did
  (now built from the shared `private.open_match` + `private.settle_match`). An abandoned match
  pays nothing and still counts towards the daily limit; the Match Centre offers to continue it.
  Replay verification re-simulates with the stored decisions.
- **Matchday mode (current kick-off).** `input.matchday` adds touchline orders at any minute (tactic,
  10-minute shouts with a cooldown, up to 5 manual substitutions), per-player fatigue (tired players
  play up to 15% below their rating; pressing tires faster) and drops the 75' call. The server reveals
  the match a few minutes at a time (`advanceMatch` → `playMatch(…, { orders, untilMinute })`) and
  stores `revealed_minute` (only increases) before showing anything; `record_match_order` accepts an
  order only AT the revealed minute and it applies from the next minute, so nobody can look ahead and
  change the past. Chunked play is proven identical to a one-shot replay (unit-tested), and replay
  verification includes the orders. The screen shows a pre-match scouting report, a 2D pitch (formation
  dots shifting with possession), the touchline panel with stamina bars, and key-moment cards.
- **Neighbourhood theme.** The stadium is now the club's *home ground* (route `/stadium` kept): tiers by
  level from street court to neighbourhood fortress, themed upgrade descriptions (stands & supporters,
  floodlights, surface, clubhouse) and four neighbourhood styles; mechanics, costs and bonuses are
  unchanged. Clubs may set a public `stadiums.area` (Latin/Greek letters, 2–30, owner-updatable column)
  used by `get_area_table` (wins per area, grouped case-insensitively) and `get_manager_area`
  (local-derby badge on challenges, area on profiles).
- **3D match view.** The live match is acted out in WebGL (plain `three`, loaded only on the match page;
  classic 2D view as a per-device choice). It never changes results.
  - `lib/match3d/director.ts` (pure, unit-tested) turns each server event into a scene: build-up, strike,
    goal/save/miss/block, celebration and slow-motion replay. It moves 22 players, the referee and the
    ball. A scene that starts far from goal cuts to an attack in the last third, so nobody shoots from
    far out and headers come from a cross.
  - `lib/match3d/playback.ts` (pure, unit-tested) feeds it. The match clock waits while a scene plays,
    and the scoreboard and commentary reveal an event only when its scene reaches the outcome (no
    spoilers).
  - **Kick-off ceremony.** Before a new match the teams line up and the cameras show the stadium, then
    walk along the faces with name and number. "Start match" brings a swoop to the centre circle, the
    whistle and the first pass. The pre-match panel sits beside the teams (below them on a phone).
  - **Footballers.** 16 faces, team kits with names and numbers and 43 motion-captured movements ship
    with the game (`public/models/footballers`, free licences, see docs/3D-PLAYERS.md).
    `lib/match3d/footballer.ts` (pure, unit-tested) blends them so that feet do not slide and the foot,
    head or hands meet the ball at the moment the director says. A new movement takes over the momentum
    of the old one (`HandOver` in `motion.ts`), and eyes, head and chest turn to the play.
    The shapes are packed and unpacked in plain JavaScript (`meshopt.ts`): the site's security rules
    (CSP) allow no WebAssembly. Everybody has two simpler shapes for when they are small in the picture.
  - Stadium, crowd, grass, kits and boards are drawn by the game.
  - **Sound** (`lib/match3d/sound.ts`, unit-tested). Short real recordings in `public/sounds` (all CC0, listed in `LICENSE.txt` there), cut and levelled by `scripts/sounds/make.mjs`, played with Web Audio. The crowd is a ring of 31.5 s without an audible seam; the file is a second longer, because browsers begin an mp3 at slightly different places. Kicks and knocks are wav files, so they are not late. The same kick is never played twice in a row, and every sound has a shortest pause. The engine only says *what* happened (`SoundCue`); nothing about the sound can change a match. The button goes through everything, without the crowd, off (kept in `localStorage`). While friends talk by voice, the match is quieter; in a background tab it is silent.
  - **Home grounds and neighbourhoods.** Every match is played at the home club's ground. `Ground` (style, four levels, name, area) is copied into the match at kick-off (`Fixture.ground`, `MatchInput.ground`; in a live match the host's), so it stays as it was that day. It is only for the eye: neither engine reads it, and a match without one shows `ANYWHERE`.
    - `lib/match3d/ground.ts` (pure, unit-tested) turns pitch and levels into a `Plan`: stands and roofs (seating), masts and lamps (lighting), surface (pitch: 1 hard ground, 2–3 artificial, 4–5 grass) and clubhouse (facilities), and the `edge` behind which the houses begin.
    - The style is the neighbourhood (`arena/town.ts`: old town, city, park, harbour), the sky (`arena/sky.ts`) and the time of day (`Daylight` in `arena/mood.ts`). Everything that stands still has its light baked into vertex colours (`Pieces`, `bake` in `arena/build.ts`) and is merged into a few meshes; the walls are painted on canvases (`arena/facades.ts`).
    - Speed: opaque things are drawn from the front to the back (`DRAWN` in `arena/build.ts`: people and stands, pitch, neighbourhood, floor, sky), so hidden pixels are never worked out. When a device cannot keep up, `Show.lower` prepares the shaders of the next level in the background and switches once they are ready.
    - `/stadium` shows the ground in 3D (`components/stadium/ground-3d.tsx`): the same `Show` with a match nobody steers and a camera of its own (`tour.ts`, unit-tested, through `CameraCrew.guide`). It starts by itself on a computer with a graphics card and on request elsewhere; the drawing is there until then. Nothing is drawn while it is off the screen.
  - **Light.** Three floodlights, the sky and a ring of lamps that is reflected (`arena/light.ts`), with ACES
    tone mapping. The grass has a small light formula of its own (`arena/grass.ts`), which spares weak
    devices much of the work. The stands never move, so their light is worked out once, when they are built.
  - **Shadows.** On the grass: everybody is drawn flat onto the pitch, once for each floodlight, in one draw
    call (`arena/shade.ts`); the pitch is flat, so boot and shadow always touch. On people: an ordinary
    shadow map that follows the play.
  - Open play uses steering (arrive, separation, smooth turning), rolling ground passes chosen by
    forward value and free space, attacking runs, a compact defensive line, and ball-winning by closing
    down and tackling when the feed's possession changes.
  - **Quality.** Four levels chosen by graphics card and processor; one step down if the frame rate is
    too low. docs/3D-PLAYERS.md lists them, docs/visual-baseline.md has the measurements.
  - **Resilience.** Lost graphics or an error rebuild a lighter view (nothing is acted out twice). If that
    happens three times, or the player files cannot be loaded, the match waits and the viewer chooses
    between trying again and the classic view; it never switches by itself. The director advances in
    sub-steps while the players' poses are worked out once a picture, so the match keeps its pace at low
    frame rates; non-finite positions are reset.

- **Played moments (input.duels, new matchday matches).**
  - Chances and penalties are played with buttons, not picked from a list: A shoot (tap placed, hold for a power shot), B pass, X skill move. The penalty aim sweeps across the goal and A shoots where it points.
  - Some opposition attacks become **defending moments** (at most two per match): A slide tackle, B stand him up.
  - A 5-second countdown keeps the match moving. Running out loses the ball on a chance and means standing off when defending; penalties wait.
  - The engine (server) decides every outcome: `power` is less often on target but harder to save; `late` means dispossessed; `tackle` wins the ball with a chance set by defending vs dribbling, otherwise the attacker gets a clearer shot; `jockey` forces a harder shot.
  - Older matches (no `duels` flag) replay unchanged.
  - After a button the picture goes to slow motion with the ball at his feet (`Director.commit`). The leg swings only when the server's result is there (`carryOn`): he runs onto the ball, and foot and ball meet. A lost duel hands the ball over.
  - Keyboard, Gamepad API (A/B/X) and on-screen buttons all work (`components/match/action-pad.tsx`).

  - **A refused answer never freezes the match.** `components/match/patiently.ts` asks the server again after 1.5, 3, 6 and 10 s
    when it is busy or the connection drops (`retry` in the actions' refusals). After that the match shows "Try again" and goes on where it stopped.

- **Play it yourself.** The user moves the footballers, and the goals scored on the pitch are the result. This is what "Kick off" opens; it pays coins and XP and counts for the record. `/matches/play` is the same as a **practice match**: any level, as often as one likes, nothing stored and nothing paid (`lib/data/play.ts` supplies the teams).
  - `lib/play/` is the match itself: pure TypeScript, unit-tested, without any drawing. `game.ts` holds rules, restarts, duels and kicks, `brain.ts` the computer's players, `keeper.ts` the goalkeepers, `from-sheet.ts` turns cards (with position and chemistry) into players.
  - It runs in fixed steps of 1/60 s with one whole number of input per step (`controls.ts`) and its own seeded dice. It uses only arithmetic that is the same on every machine (`maths.ts`, no `Math.sin` and the like). The same seed and the same `Tape` of buttons therefore give exactly the same match, in every browser and on the server.
  - **How the result is checked.** At kick-off the server stores a `Fixture` (seed, level, length, both teams) in `matches.team_snapshot`. At full time the browser sends its tape (5–20 KB from a keyboard, at worst some 200 KB from a restless stick) to `settlePlayed`. The server plays the match again from fixture and tape (`record.ts`, about 0.3 s for a match of 3 minutes) and stores what comes out: score, timeline, numbers and marks. The score the browser saw is only compared. A tape is refused if the match is not over, if it is longer than a match can be, or if less time has passed since kick-off than playing it takes.
  - **Versions.** `PLAY_VERSION` is a fingerprint of how the match behaves. After any change to `lib/play` that changes play, `record.test.ts` fails and prints the new value for `record.ts`. A match begun with an older version can't be checked: it does not count and starts again from the beginning.
  - **Interruptions.** While it is played, the tape is kept in the browser's local storage (`components/play/kept.ts`). After a reload the match is played forward in under a second and waits, paused, where it was. Other pages of the game can be visited, too: Next keeps the left page in the background, so its effects end (the match pauses, the coins in the top bar are fetched again) and begin anew when the user returns. For the same reason the kick-off form asks for a new key when it is shown again after a kick-off.
  - **Known limits.** Until full time the server knows nothing of the match: whoever clears the storage or changes the device starts the same match from the beginning. And a tape proves that the buttons were pressed, not who pressed them; the daily limit on paid matches keeps that harmless.
  - **The controls** work the way football games on phones do: a stick, a few buttons, another kind of kick when the thumb slides off a button, and taps and lines on the pitch itself. The user moves the player on the ball or the one closest to it.
    - With the ball: A shoot, B pass, Y through ball, X skill move. Without it: A slide, B switch player, Y a second defender, X tackle. Sprinting near the man on the ball (or with the stick at rest) the user's man goes for him by himself (`jockey`).
    - The way a thumb leaves a button (`flick`, counted in the step in which the button is let go) chooses the kind: a shot becomes a chip, a finesse shot round the goalkeeper, a power shot or a fake; a pass becomes a lob or a cross, a give-and-go, a hard low pass or a hard high one; a through ball goes over the defence, or a team-mate is sent forward and the ball stays. On a keyboard Q and E are held with the button, on a controller LB and RB.
    - The stick chooses the skill move (`moveFor`): straight on a spin, to the side a sharp cut, back a drag-back, sprinting straight on a knock-on, no direction a step-over. Each has its own time and its own grip (`MOVES`).
    - A finger on the picture (`Tap`, `Swipe`, `sweep`): on a team-mate a pass to him, in front of him into his run, twice over everybody's head; drawn at the goal a shot there; without the ball "go for that one", "I want this one", or a slide. The page turns pixels into players and places between the posts (`fingers.ts`, with `Show.spot` and `Show.grass`), so the tape knows nothing of the size of a screen.
    - **High balls.** While a corner or a cross is in the air (`crossing`), everybody plays for the place where it comes down (`meeting`): the man it is meant for, the defender who gets there best (`challenger`), and the goalkeeper, who moves across to where he wants to be for the header. The others fill the box (`boxed`) or stay with their man. `goUp` decides who wins it: strength, distance, the level's `duel`, and a start for the defender, who has the play in front of him. With an opponent at his shoulder a header is far less accurate. The user heads with the shoot button, and then the stick only aims. Between equal teams about one corner in seven is a goal for the user at the normal level (one in eighteen for the computer); before 2027-01-01 it was three in four. `high.test.ts` watches over that.
    - What a press means is decided in the engine, in the step in which it counts: in a live match that is a few steps later than it was pressed. `possible` refuses whatever no hands can do.
  - `components/play/`: `devices.ts` (keyboard with any layout, game controller, touch; one number for each step), `touch.tsx` (stick and buttons on the screen, the layer for fingers), `fingers.ts` (what a tap or a line means), `play-arena.tsx` (screen and panels), `hud.tsx` (labels, hints, help, gauges, map). On a phone the match covers the whole screen from the line-up on, and the buttons of every panel stay in sight. The live matches use the same parts.
  - **The laws of the game** (`lib/play/laws.ts`). `Fixture.laws` says whether there is offside, a golden goal and "first to N"; a match that says nothing has offside and neither of the others. Cards are always shown.
    - Offside is judged when the ball is played (`flagged`) and whistled when the man touches it; not from a throw-in, a corner or a goal kick. The ring under a team-mate the pass would go to is red while he is offside. The computer's forwards wait level with the last defender and start when the ball is played (`Body.away`, `onward`).
    - `cardFor` decides about every foul: last man, from behind, late, second yellow. A man sent off stays in `bodies` with `out`; ask `outfield(side)` who is on the pitch. A forward takes the place of a missing defender, nobody is sent off once four of a side are, and goalkeepers get no cards.
    - Golden goal: `half` 3 is extra time of 30 minutes. A goal ends it; without one the match stays a draw.
    - With 20 goals (`MOST_GOALS`) a match is over in any case: `finish_match` takes no more.
  - **5 v 5 and 3 v 3** (`lib/match3d/pitch.ts`). `Fixture.format` chooses one of the `PITCHES`: how many play, the size of pitch, goals and areas, and `scale`, by which the computer's distances shrink. A fixture without it is 11 v 11. `lib/play/small.ts` picks the best goalkeeper-plus-four or plus-two of the eleven (`sideFor`) and turns a whole fixture into a small one (`smaller`), on the server and in practice alike.
    - A small pitch is a `cage`: boards along the lines and a fence above them send the ball back (`stepBall`), so there are no throw-ins, corners or goal kicks. No offside unless a league wants it, no red card for the last man (nearly everybody is), and at most two (5 v 5) or one (3 v 3) of a side are sent off.
    - All numbers in `lib/play` come from `g.pitch`, `g.L`, `g.W`, `g.G` and `g.k`. The full pitch has `scale` 1, so 11 v 11 is to the last bit what it was before.
    - In 3D a small pitch has boards on the lines and a fence; towards the cameras the boards are glass. What stands around it depends on the home ground, as on the full pitch.
  - The 3D view reads both kinds of match through one interface, `lib/match3d/stage.ts` (`Director` for matches that are shown, `Game` for those played by hand). It needs WebGL; there is no classic view.
  - `?minutes=` (0.2 to 20) sets the length of a practice match, which the browser tests use.

- **Leagues and house rules.** A league is a group of friends (`/leagues`, at most 20 members, 5 leagues per owner) who play each other by the same rules. Its id is the invitation code (`join_league`).
  - **Rules** (`lib/validation/league.ts`, shared by forms and actions; the same checks in `private.assert_playable_rules`): `format`, `halfMinutes`, `offside`, `goldenGoal`, `firstTo`, `homePitch`. The match can keep all of them. Choosing 3v3 or 5v5 in the form switches offside off; the owner may switch it on again.
  - `homePitch` decides what the pitch looks like, whatever the host has at home (`withRules`: street is hard ground, grass is at least level 4). It has **no effect on physics**.
  - The owner may change the rules until the league's first match (`set_league_rules`). Kick-off holds a lock on the league, so a rule can't change in between.
  - **A match keeps its own copy.** `kickOff` copies the rules into the fixture (`withRules`, `matches.team_snapshot.rules`), and `start_match` refuses the match if they are not the league's rules at that moment. `format` chooses who plays (`smaller`), `halfMinutes` reaches the match as `Fixture.minutes`, and offside, golden goal and first-to-N as `Fixture.laws`; `lib/play` knows nothing of leagues, so matches without them replay as before (`lib/game/league.test.ts`).
  - League matches are played by hand, between two members: a managed match has no real length. They pay like any challenge. Members read the league and each other's names, not each other's matches.
  - **The table** is worked out, not stored. Everyone plays everyone twice, at home (by hand) and away (their saved squad, played by the other member). For each pairing only the *first match started* counts, so repeating a lost match or beating one weak friend many times is worth nothing. `league_results` (SECURITY DEFINER, members only) returns those matches with their score, and the id only to those who may open the match. `lib/game/league-table.ts` turns them into rows: 3 points for a win, 1 for a draw, then goal difference, then goals scored; still equal is the same place.
  - An unfinished match keeps its place in the pairing until it is finished, and gives no points until then. The matches of a manager who deletes the account leave the table on both sides.
  - **The chat** (`components/league/league-chat.tsx`) works without any match. Messages are rows in `league_messages` that members read through RLS and write only with `send_league_message` (300 characters, 6 in 10 seconds, the last 500 stay). After each one the database itself says "something is new", without the text, on the private Realtime channel `league:<id>`, and the page fetches the newest messages. Members may listen there but not speak (there is no insert policy), so nobody can fake a signal. Without that line the page looks every 10 s. `league_reads` holds up to where each member has read; what is unread shows as a number in the menu and in the list of leagues. Authors delete their own messages, the owner any.

- **Friends** (`/friends`, migration `…_friends.sql`). Two ways: a friend code or the link with it (`friend_codes`; whoever passes it on wants to be friends, so using it is enough), or a request by manager name that the other one answers. One field takes all three (`friendCodeOf`). A link opened without an account leads through sign-up back to the friend.
  - The tables have no policies: everything goes through functions that tell each manager only what concerns them. Whoever is refused or removed is not told. A removed friend gets nowhere with the old code or by name; the one who ended it can come back.
  - Friends can be invited by name to a live match (`open_live_room` with `p_invited`), into a career room or into a league (`invite_friend`, `friend_invites`).
  - **News** (`lib/news.ts`, `components/shell/news.tsx`). Every page asks `my_news` once in 15 s while it is in front: friend requests, unread messages, invitations. Invitations appear as a card on any page except over a match.

- **Play time: a limit for every day, and a parent's code** (migration `…_play_time.sql`, `lib/play-time.ts`, `components/shell/play-time.tsx`).
  - At the first visit of the day a question covers the game: how long will you play today? Later the time can be made shorter at any time, and longer once a day by 15 minutes. With a parent's code (`/settings`) there is a maximum for every day, and more needs the code. `/settings` is never covered.
  - **Who counts.** The page counts the seconds in which it is in sight and tells `play_time` every half minute. The database adds no more than the time that has really passed since the last report, so two devices at once count once, and neither a new window nor another device brings new time. A page that lies about the seconds can only be caught by a server that watches the game, which this is not.
  - **When it is over** no new match begins, and the game is covered until the next day. The server asks `may_play` in every action that opens a match or a room (`timeIsUp`, `lib/data/play-time.ts`), for the friends who play along, too. Nothing stops a match that has begun, or its result: every match calls `useMatch`, which also keeps its page open until the user goes on. Practice matches run in the browser alone and ask `mayBegin`.
  - **The day** ends at four in the morning where the user lives (unlike packs and rewards, which follow UTC). With a parent's code the browser can no longer say where that is.
  - **The codes** are stored as hashes only. Five wrong ones close the lock for an hour. With every new code comes a rescue code of eight signs, shown once. Whoever has lost both needs the owner of the game: `delete from public.play_times where user_id = …`.
  - It can't stop a second account, and sign-up asks nobody's age (see `LAUNCH_CHECKLIST.md`).
- **Live matches: two friends, one match** (`/matches/live`). Each plays on their own device and moves their own team. At full time the server checks the result, and it counts for both.
  - **Rooms** (`live_rooms`). `open_live_room` makes an invitation. Its id is the secret in the link, and the first one to accept plays. The host chooses length and format (`live_rooms.format`). From a league it is for one member only, with the length and format of the league's rules, and a friend can be invited by name without one; whoever is invited by name sees it on any page (`my_news`). An invitation is open for two hours, a room can be used for a day. A manager has one open invitation at a time.
  - **Teams come from the server.** `joinLive` builds both from the saved squads and stores them with the room (`join_live_room`, service role only). No home bonus.
  - **Waiting room** (`lib/live/room.ts`). The guest says "here" every 3 s and the host answers. When both are ready the host asks the server for the match (`startLive`) and says "go", with its number and dice. Leaving a match ends it for both, 2.5 s later, so that what was pressed last can still arrive. "Play again" goes through the same room, as a new match.
  - **Private channel** (`desk.ts`). The devices find each other over the Realtime channel `live:<room id>`. Two policies on `realtime.messages` let in only the two players of that room (`is_live_channel`), and only broadcasts.
  - **The line** (`link.ts`). Directly from device to device (WebRTC, with Cloudflare's free STUN server). A direct line shows both players each other's IP address, and the waiting room says so. Without a direct way after 8 s the match goes over the channel. That is clearly slower, and the free plan allows 100 messages a second for all matches together, so it is only the way out.
  - **When the line breaks**, the channel takes over at once, and the home side dials again every 5 s, up to ten times. Every attempt has a number, so nothing of an old one gets into a new one.
  - **Loading the page again** does not end a match. The new page says "here" with `back` (a mark in `sessionStorage`). The other device has everything both have pressed and sends it (`again`); the new page plays the match forward to that point and goes on. If both load the page at the same time, the match is lost.
  - **Pausing.** A device that asks for no more steps stops both, because neither can go on without the other's input; `mood` in "here" (playing, paused, away) only says why. Three pauses each, one minute at most. A page in the background pauses by itself and does not use one up.
  - **Chat** (`chat.tsx`). Broadcasts of at most 200 characters over the same private channel, shown as plain text and stored nowhere. Too many in a short time are not sent, and not shown if they come anyway. Each player can hide the other's messages.
  - **Voice** (`lib/live/voice.ts`). A separate direct line for sound only (WebRTC), arranged over the private channel. It opens only when both have switched it on, and the browser asks for the microphone only then. Nothing is recorded and no sound goes through a server. There is no relay for sound: where two networks allow no direct line, voice says so and the match goes on without it. The line belongs to the page, not to one match, so it stays through "Play again". `Permissions-Policy` allows the microphone for this site only.
  - `LIVE_VERSION` is `PLAY_VERSION` plus the version of these messages: raise it when they change, and an open page of the old build asks to be loaded again.
  - **In step** (`lockstep.ts`). Both devices play the whole match themselves and exchange only what is pressed, about 50 bytes with every picture. A press counts a few steps later, so that it has usually arrived by then; if not, the match waits. This delay follows the line. A device that hung (it was loading something) does not blame the line for it. Every 60 steps both compare a fingerprint of the whole match.
  - **Two users in `lib/play`.** Everything that belongs to a user (the stick, the buttons, whom they move) is one object per side, `Hands` (`hands.ts`). A fixture with `two: true` has a user on both sides, and `Game.step(home, away)` takes both inputs. `viewer` says for whom a device shows the match; it must never change what happens. A scene or a break is skipped only when both users want it. Matches of one user play exactly as before, so `PLAY_VERSION` did not change.
  - With a local Supabase `?only=relay` or `?only=direct` chooses the way, for tests.
  - **The result** (`live_matches`, `reportLive`). `start_live_match` gives the match its dice. At full time each device hands in only what its own user pressed (`Lockstep.tape`), plus the score and the fingerprint it saw. When both have reported, the server plays the match again from both tapes. It counts only if that ends exactly as both saw it. So nobody can send a score or press for the other, and a tape that is changed afterwards ends in a different match. If it does not fit, the match is void. The tapes are deleted once it is settled.
  - **Leaving.** The server can't tell who left or whose line broke, so a match that is not finished does not count and nobody is paid. The two can play it again. The price: somebody who is losing can leave, or not confirm the result.
  - **Two rows.** `finish_live_match` gives each player a row in `matches` with their own team at home (`mirrored`), linked by `live_id`. Coins, XP, challenges, records and leaderboards work as for any match against a friend, with the same daily limits.
  - **League.** Only the host's row carries `league_id`: a live match is the home match of the one who invites. The first finished one counts, unless that home match was already started against the saved team; further ones are extras. The match must have been played by the rules the league has at that moment.

- **Career: a player of one's own** (`/career`). A manager makes one footballer (name, number, position, better foot, style, face, height, build, boots) and plays whole matches as that one player, in their own active squad.
  - **The player** (`career_players`, one per user, no goalkeepers). The style decides the abilities at the start (`career_styles`), all of them worth about the same. Shared by form and actions: `lib/validation/career.ts`; the database checks the same again. Everybody may see a career (`get_career`), skill points only their owner. Retiring deletes the player and the career, not the match reports.
  - **Getting better.** A finished match brings career XP: 12 for every point of the mark above 5, plus 20, 10 or 5 for the result, times the difficulty, and nothing beyond the paid matches of a day. 25 XP are one skill point; one more in an ability costs 1, 2 (from 80) or 3 (from 90), up to 95. The overall rating weighs the abilities by position (`lib/game/career.ts`). `train_career_player` takes the wanted values, not steps, so sending it twice costs once.
  - **The match** is an ordinary match by hand with `Fixture.pro`: the place of the player in the home team (`withStar`, `lib/play/career.ts`), taken from the weakest in that position or, on a small pitch, the nearest place. `start_career_match` stores it, and `settlePlayed` replays the buttons as always; `finish_career_match` pays the match and writes the mark, goals and assists that the server's replay found (`career_matches`) in one transaction.
  - **One man under control** (`Hands.pro`). The user's player never changes. While a team-mate has the ball B asks for a pass to the feet and Y for one into the space ahead (also a tap on that team-mate, or on the grass); a team-mate answers as soon as there is a safe way (`answer` in `brain.ts`), and otherwise the page says why not (covered, or offside). With no direction pressed the player follows the team's plan. Against the ball B makes the others press. Penalties and near free kicks belong to the user's player. After a red card the user moves the team, as in other matches.
  - A match without `pro` replays to the last bit as before. The camera keeps the player in the picture wherever the ball is.
  - **The turntable** (`components/career/model.ts`) shows the player with the same body, kit and faces as in a match. The small pictures of the faces are drawn in the browser, on the same canvas.
  - `/matches/play?star=1` is a practice match with the own player.

- **Friends in one team** (`/career/friends`). Up to four friends (two at 3 v 3), each on their own device and each as their own career player, play in the host's team against the computer.
  - **The room** (`crews`, `crew_members`). `open_crew` makes it; its id is the secret in the link, and `find_crew` leads there from a short code (`crews.code`, six signs) that can be typed on `/career/friends`. `join_crew` lets in anybody with the link and a career player, until it is full or a day old. The host can send somebody away, and closes the room by leaving. A manager hosts one room at a time.
  - **The match** is an ordinary fixture with `crew`: the places of the friends in the home team, one per seat, the host first (`withFriends`, `lib/play/career.ts`). `Game.crew` holds one `Hands` per seat, all of them like `Hands.pro`, and `Game.step` takes one input per seat. `Game.seat` says for whom a device shows the match and must never change what happens. The server builds and stores the fixture (`startCrew`, `start_crew_match`) before anybody has pressed anything.
  - **The computer steps in.** The input `GONE` means "nobody is here": the computer plays that man until another input comes. It is on the tape like any other input, so the replay does the same.
  - **In step** (`lib/live/crew-sync.ts`). Unlike in a live match between two, nobody waits for a friend with a bad line. The host's device (`Lead`) decides for every step what each user has pressed: what has arrived, "let go" after 0.4 s of silence, and `GONE` after 2.5 s. The guests (`Follow`) play what it has decided, a moment later. A device that has fallen behind, or has loaded the page again, gets everything it missed and plays it forward. The price is that a guest's button takes effect after one round trip to the host, so the host should have the best connection.
  - **Coming together** (`lib/live/crew.ts`). The same private channel, direct lines and relay as in live matches, on `crew:<room id>`, with one line from the host to every guest. If the host loads the page again, it asks the guest who knows most of the match for everything pressed so far. Without the host there is no match: after 90 s, or at once if they leave on purpose, it ends and does not count.
  - **Voice** (`voices.ts`): one direct sound line between every two of them, with the same rules as in live matches.
  - **The result** (`reportCrew`). Every device knows what everybody pressed, so one report is enough. The host hands it in; if nothing has come after 8 s, a guest does. The server replays the tapes, and only if the score and the fingerprint fit does `finish_crew_match` give each of them a row in `matches` (key `crew-<match id>`), coins, XP and career XP for what their own player did. Whoever was away for more than half of the match gets nothing. Since the host decides what has arrived, a cheating host could change what a guest pressed. They could only spoil their own match with that: the opponent is the computer.
  - `CREW_VERSION` is `PLAY_VERSION` plus the version of these messages. With a local Supabase `?only=relay` or `?only=direct` chooses the way, for tests.

- **After a deployment** an open page still calls server actions of the old build, which the new server does not know. `lib/outdated.ts` recognises that answer and loads the page again, once. A match goes on where it was.

- **Ball physics (3D view).**
  - The ball is a physical object (`stepBall`): gravity, air drag, bounce, grass friction, the net and the boards.
  - It moves only when touched: kicks are impulses solved to reach their target (ground passes from the rolling-friction formula, lofted balls and shots ballistically). Dribbling is touches timed to the player's stride, and players win the ball only by reaching it. The receiver of a pass runs to the interception point on the predicted path and can control it with chest or thigh.
  - Restarts, replays and the cut to a key moment place the ball "off camera", covered by a TV wipe.
  - A pressed button starts the move in slow motion, and the kick is struck when the server's result arrives, so the ball never changes course in mid-air.
  - A unit test checks, frame by frame over long simulated play, that every change of the ball's motion is physics, a counted touch or a cut.

## 3. Database schema

All tables live in `public` with RLS enabled, except `private.audit_log`.

| Table | Purpose | Key constraints |
|---|---|---|
| `profiles` | Public game identity (1:1 `auth.users`) | `username` citext unique, regex check; `level`/`xp` ≥ 0 |
| `players` | Footballer bio (fictional or licensed) | ISO country code; `license_ref` required when `is_fictional = false` |
| `player_cards` | Collectible card edition: rarity + 6 face stats | all ratings 0–99, weak foot / skills 1–5, `unique(player_id, edition)` |
| `card_ownership` | A user's copy of a card (duplicates allowed) | FK user + card; `unique(id, user_id)` for composite FKs |
| `formation_slots` | Positions + pitch coordinates for each formation | PK `(formation, slot)` |
| `teams` | Saved squads (max 5, one active) | partial unique index on active; captain FK `(captain, user_id)` → ownership |
| `team_players` | Card in a squad slot (0–10 XI, 11–22 bench) | composite FKs `(team_id,user_id)` and `(ownership_id,user_id)` ⇒ **you can only field cards you own** |
| `stadiums` | One per user; level per category 1–5 | `capacity`, `stadium_level` are generated columns |
| `stadium_upgrade_costs` | Price list + match bonus per level | PK `(category, level)` |
| `stadium_upgrades` | History of paid upgrades | FK to the paying `coin_transactions` row |
| `wallets` | Current balance | `balance >= 0`; no client UPDATE grant; trigger blocks non-owner edits |
| `coin_transactions` | Append-only ledger | `amount <> 0`, `balance_after >= 0`, `unique(user_id, idempotency_key)`; update/delete blocked |
| `leagues` / `league_members` | Groups of friends with house rules (`rules` jsonb) | rules checked by `private.valid_league_rules`; members read, writes only through functions |
| `league_messages` / `league_reads` | The chat of a league, and how far each member has read | members read the messages, everybody only their own mark; written only through functions |
| `friendships` / `friend_requests` / `friend_codes` / `friend_invites` | Friends, requests by name, codes, invitations into leagues and career rooms | no client access at all; read and written only through functions |
| `play_times` | How long each user plays today, and the parent's maximum and code (hashes) | no client access at all; read and written only through functions |
| `matches` / `match_events` | Simulated matches + timeline | seed + engine version for replay; events unique `(match_id, seq)` |
| `career_players` / `career_matches` | The user's own player, and what each career match brought | one player per user; abilities ≤ 95; readable by their owner only, others through `get_career`; written only through functions |
| `live_rooms` / `live_matches` | Invitations to live matches, and the matches themselves until both players have reported | `live_matches` can be read only by the server; written only through functions |
| `crews` / `crew_members` / `crew_matches` | Rooms for friends in one team, who is in them, and their matches | rooms are readable by their members, `crew_matches` only by the server; written only through functions |
| `challenges` / `user_challenges` | Daily, weekly, team-building, milestone | progress per `(user, challenge, period_start)`; claim requires completion |
| `achievements` / `user_achievements` | Badges | PK `(user, achievement)` prevents double unlock |

Indexes cover every foreign key used in lookups plus marketplace filters
(`player_cards (position, rarity, overall desc)`, nationality, club) and per-user timelines.

**New accounts** (trigger `on_auth_user_created`): profile, wallet funded with 1,000 FC via the
ledger (`signup_bonus`), stadium (5,000 seats), an active 4-3-3 team with one common card in each
natural position, five bench commons and one rare (17 cards), captain = best starter.

**Catalogue**: 112 fictional players/cards generated deterministically by
`uv run football-app generate-catalog` (Python). Licensed real-world data can be added later as
rows with `is_fictional = false`, `data_source` and a mandatory `license_ref`.

## 4. API surface (server actions and RPCs)

Implemented in Phase 1

| Kind | Name | Notes |
|---|---|---|
| Server action | `signUp`, `signIn`, `signOut` | zod-validated; generic error messages (no account enumeration) |
| Route handler | `GET /auth/confirm` | verifies e-mail OTP / PKCE code; `next` param sanitised |
| RPC | `is_username_available(text)` | callable by anon (usernames are public) |
| RPC | `set_active_team(uuid)` | owner-checked |
| Direct (RLS) | read catalogue, own wallet/ledger/cards/teams/stadium/matches; edit profile cosmetics, stadium name/design, team CRUD | column-level grants limit what can be written |

Planned (each a SECURITY DEFINER RPC called from a server action, one DB transaction):

| Phase | RPC |
|---|---|
| 4 | ✅ `save_lineup`, `create_team`, `delete_team` (see §2d) |
| 5 | ✅ `buy_card`, `open_pack` (see §2e) |
| 6 | ✅ `upgrade_stadium` (see §2f) |
| 7 | ✅ `record_match` (service role only), `match_rewards`, `match_limits`, `level_for_xp` (see §2g) |
| 8 | ✅ `get_challenges`, `claim_challenge`, `get_achievements`, `claim_achievement`, `get_leaderboard`, `get_manager_profile` (see §2h) |

## 5. Authentication and security

- **Supabase Auth** with e-mail + password (min 8, letters + digits). E-mail confirmation is off
  locally for speed; **enable it in production** (Auth → Providers → Email).
- **Sessions** live in HTTP cookies managed by `@supabase/ssr`. `src/proxy.ts` refreshes them on
  every request. Identity on the server is always taken from `auth.getClaims()` (signature-verified
  JWT), never from `getSession()` or a request parameter.
- **Route protection** is layered: the proxy redirects anonymous users (UX), every protected
  page calls `requireUserId()` (authoritative), and RLS protects the data regardless.
- **Keys**: only the publishable key is shipped to the browser. The secret key is read in
  `env.server.ts`/`admin.ts`, both marked `server-only` (build fails if imported client-side);
  the smoke test confirms it is absent from the client bundle.
- **Least privilege**: `anon` has no table access. `authenticated` has SELECT on catalogues and
  own rows, and UPDATE only on cosmetic columns. All default Supabase grants are revoked first.
  Internal functions live in `private`, which is not exposed through the Data API.
- **Integrity**: CHECK constraints, composite FKs for ownership, append-only ledger, row-locked
  idempotent coin movements, unique constraints against double-claims, audit log.
- **Input validation**: zod on every server action, mirrored by DB constraints.
- **Privacy**: e-mail and auth data remain in `auth.users`; `profiles` contains only public
  game identity used for leaderboards.
- **No real money / gambling**: coins are only earned through gameplay; packs will show
  published, fixed probabilities.
