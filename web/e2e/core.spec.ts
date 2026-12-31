import { expect, test } from "@playwright/test";

import { classicView, coinBalance, localDatabase, manageTheTeam, playKeyMoments, playMatch, playOnFast, signUp, skipToResult } from "./helpers";

test.describe("Football Legends — core journeys", () => {
  test("sign up provisions a club and the dashboard shows it", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const { username } = await signUp(page);
    await expect(page.getByText(`${username} FC`).first()).toBeVisible();
    expect(await coinBalance(page)).toBe(1000);
    await expect(page.getByText("Team rating")).toBeVisible();
    await expect(page.locator("article[aria-label]")).toHaveCount(6);
    expect(errors).toEqual([]);
  });

  test("anonymous visitors are sent to sign in", async ({ page }) => {
    await page.goto("/collection");
    await expect(page).toHaveURL(/\/login\?next=%2Fcollection/);
  });

  test("sign in: what is typed while the page still loads is kept, and it leads to the page asked for", async ({ page, context }) => {
    const { username, password } = await signUp(page);
    const email = `${username}@example.test`;
    await context.clearCookies();
    // Faster than any player: fills the field in the very moment it appears, like a password manager.
    await page.addInitScript((value) => {
      const watch = new MutationObserver(() => {
        const field = document.querySelector<HTMLInputElement>("#email");
        if (!field) return;
        watch.disconnect();
        field.value = value;
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      watch.observe(document, { childList: true, subtree: true });
    }, email);
    await page.goto("/collection");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    await expect(page.locator("#email")).toHaveValue(email);
    await page.fill("#password", password);
    await page.click("button[type=submit]");
    await page.waitForURL("**/collection");

    await context.clearCookies();
    await page.goto("/login?error=confirmation_failed");
    await expect(page.getByText("That confirmation link is invalid or has expired.")).toBeVisible();
  });

  test("team builder: drag a substitute onto the pitch, auto-pick and save", async ({ page }) => {
    await signUp(page);
    await page.goto("/team");
    const st = page.locator('[aria-label^="ST: "]').first();
    const bench = page.locator('[aria-label^="Bench: "]').first();
    // A page that is still arriving is already in the document, but hidden: without this there is no box to measure.
    await expect(bench).toBeVisible();
    await expect(st).toBeVisible();
    const benchName = ((await bench.getAttribute("aria-label")) ?? "").replace("Bench: ", "").split(",")[0];

    const a = (await bench.boundingBox())!, b = (await st.boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 25; i++) await page.mouse.move(a.x + a.width / 2 + ((b.x - a.x) * i) / 25, a.y + a.height / 2 + ((b.y - a.y) * i) / 25);
    await page.mouse.up();
    await expect(page.locator(`[aria-label^="ST: ${benchName},"]`)).toHaveCount(1);
    await expect(page.getByText("You have unsaved changes.")).toBeVisible();

    await page.selectOption("select >> nth=0", "4-2-3-1");
    await page.getByRole("button", { name: "Auto-pick best XI" }).click();
    await page.getByRole("button", { name: "Save line-up" }).click();
    await expect(page.getByText("Line-up saved.")).toBeVisible();
    await page.reload();
    await expect(page.locator('section[aria-label="Pitch, 4-2-3-1"]')).toBeVisible();
  });

  test("economy: buy a player once (double-click), open a pack, upgrade the stadium", async ({ page }) => {
    await signUp(page);
    await page.goto("/marketplace?sort=price-asc");
    const buy = page.locator("button[aria-label^='Buy ']").first();
    const price = Number(((await buy.getAttribute("aria-label")) ?? "").match(/for (\d+) Football/)![1]);
    await buy.click();
    await page.getByRole("button", { name: "Confirm" }).dblclick();
    await expect(page.getByText("Bought!")).toBeVisible();
    await expect.poll(() => coinBalance(page)).toBe(1000 - price);

    await page.goto("/marketplace/packs");
    await expect(page.getByText("Odds per card").first()).toBeVisible();
    await page.locator("li:has-text('Bronze Pack') button:has-text('Open for')").click();
    await page.getByRole("button", { name: "Open pack" }).click();
    await page.waitForURL(/\/marketplace\/packs\/[0-9a-f-]{36}$/);
    await page.getByRole("button", { name: "Reveal all" }).click();
    await expect(page.getByRole("link", { name: "Open another" })).toBeVisible();
    await expect.poll(() => coinBalance(page)).toBe(1000 - price - 400);

    await page.goto("/stadium");
    await page.click("button[aria-label^='Upgrade Floodlights to level 2']");
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByText("Upgraded to level 2!")).toBeVisible();
    await expect.poll(() => coinBalance(page)).toBe(1000 - price - 400 - 300);

    await page.goto("/marketplace/history");
    await expect(page.locator("tbody tr")).toHaveCount(4); // welcome, buy, pack, stadium
  });

  test("home ground: another style is tried out before it is saved, and the ground is shown in 3D", async ({ page }) => {
    test.setTimeout(240_000); // without a graphics card (GitHub) the pictures come very slowly
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await signUp(page);
    await page.goto("/stadium");
    const ground = page.getByRole("region", { name: "Your ground" });
    await expect(ground.getByText("Street court · Old town")).toBeVisible();

    await page.getByRole("button", { name: "Name, area & style" }).click();
    await page.click("label:has(input[value=fortress])");
    await expect(ground.getByText("Street court · Harbour")).toBeVisible();
    await expect(ground.getByText("Preview: not saved yet")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(ground.getByText("Street court · Old town")).toBeVisible();

    await page.getByRole("button", { name: "Name, area & style" }).click();
    await page.click("label:has(input[value=fortress])");
    await page.fill("input[placeholder^='e.g. Kypseli']", "Piraeus");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(ground.getByText("Preview: not saved yet")).toHaveCount(0);
    await expect(ground.getByText("Street court · Harbour")).toBeVisible();

    // A computer with a graphics card starts by itself.
    const see = ground.getByRole("button", { name: "See it in 3D" });
    if (await see.isVisible()) await see.click();
    const live = ground.locator("[data-ground=live]");
    await expect(live).toBeVisible({ timeout: 90_000 });
    await expect(live.locator("canvas")).toBeVisible();
    const pitch = ground.getByRole("group", { name: "Camera" }).getByRole("button", { name: "Pitch" });
    await pitch.click();
    await expect(pitch).toHaveAttribute("aria-pressed", "true");
    await ground.getByRole("button", { name: "3 v 3" }).click(); // another pitch: built anew
    await expect(live).toBeVisible({ timeout: 90_000 });
    expect(errors).toEqual([]);
  });

  test("matchday: pre-match, touchline orders, key moments, verified result", async ({ page }) => {
    // A whole match in 3D, with its scenes and replays: allow more than the default 2 minutes.
    test.setTimeout(480_000);
    await signUp(page);
    await page.goto("/matches");
    await manageTheTeam(page);
    await page.getByRole("button", { name: "Kick off" }).click();
    await page.waitForURL(/\/matches\/[0-9a-f-]{36}$/);
    await expect(page.locator('header [class*="border-gold/30"]').first()).toBeHidden();
    await expect(page.getByRole("heading", { name: /vs/ })).toBeVisible(); // pre-match scouting
    await page.getByRole("button", { name: "Start match" }).click();
    // A substitution and a tactic change from the touchline. If a key moment is due first the
    // touchline waits for it: answer it, then pause so the next one can't arrive mid-change.
    const firstOnPitch = page.locator('ul[aria-label="On the pitch"] button').first();
    await expect(async () => {
      const moment = page.getByRole("dialog");
      if (await moment.isVisible()) await moment.getByRole("button").first().click();
      if (await page.locator("[data-moment]").isVisible()) await page.keyboard.press("a"); // a chance: shoot
      expect(await firstOnPitch.isEnabled()).toBe(true);
    }).toPass({ timeout: 90_000 });
    await page.getByRole("button", { name: "Pause" }).click();
    await firstOnPitch.click();
    await page.locator('ul[aria-label="Bench"] button').first().click();
    await page.getByRole("button", { name: "Make substitution" }).click();
    await expect(page.getByText("Substitutions · 4 left")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Attacking" }).click();
    await expect(page.getByRole("button", { name: "Attacking" })).toBeDisabled({ timeout: 30_000 }); // now the active tactic
    await page.getByRole("button", { name: "Resume" }).click();
    // GitHub's machines have no graphics card and draw 3D very slowly: there the rest is played in the classic view.
    const classic = page.getByRole("button", { name: "Classic view" });
    if (process.env.CI && (await classic.isVisible())) await classic.click();
    await playKeyMoments(page);
    await skipToResult(page);
    await expect(page.getByText("Man of the match")).toBeVisible();
    await expect(page.getByText(/Verified replay/)).toBeVisible();
    await expect(page.locator('header [class*="border-gold/30"]').first()).toBeVisible();
    expect(await coinBalance(page)).toBeGreaterThan(1000);
  });

  test("kick off: the user plays the match, a reload goes on where it was, and the checked result pays", async ({ page }) => {
    test.setTimeout(300_000); // without a graphics card (GitHub) the pictures come very slowly
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await signUp(page);
    const coins = await coinBalance(page);
    await page.goto("/matches");
    await expect(page.getByRole("radio", { name: /Play it yourself/ })).toBeChecked();
    await page.click("label:has(input[value=easy])");
    await page.click("label:has(input[name=minutes][value='3'])");
    await page.getByRole("button", { name: "Kick off" }).click();
    await page.waitForURL(/\/matches\/[0-9a-f-]{36}$/);
    const id = new URL(page.url()).pathname.split("/").at(-1)!;

    const match = page.getByRole("region", { name: "Match", exact: true });
    await match.getByRole("button", { name: "Kick off" }).click({ timeout: 90_000 }); // the stadium is ready
    await expect(match).toHaveAttribute("data-state", "restart", { timeout: 90_000 });
    await expect(async () => {
      await page.keyboard.press("b", { delay: 120 });
      await expect(match).toHaveAttribute("data-state", "play", { timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    await expect.poll(async () => Number(await match.getAttribute("data-minute")), { timeout: 90_000 }).toBeGreaterThan(1);
    await page.keyboard.press("p");
    const paused = match.getByRole("dialog", { name: "Paused" }), minute = await match.getAttribute("data-minute");
    await expect(paused).toBeVisible();

    await page.reload();
    await expect(paused).toBeVisible({ timeout: 90_000 });
    expect(await match.getAttribute("data-minute")).toBe(minute);

    await playOnFast(page, id);
    await page.getByRole("link", { name: /Unfinished match/ }).click();
    const result = match.getByRole("dialog", { name: "Full time" });
    await expect(result.getByText(/^\+\d+ XP$/)).toBeVisible({ timeout: 90_000 }); // the server has played it again and agrees
    const [home, away] = (await result.getByText(/^\d+–\d+$/).first().innerText()).split("–");
    await result.getByRole("button", { name: "Match report" }).click();
    await expect(page.getByText("You played it yourself")).toBeVisible();
    await expect(page.getByLabel("Scoreboard").getByText(`${home} – ${away}`)).toBeVisible();
    await expect(page.getByText("Passes that arrived")).toBeVisible();
    await expect(page.getByText("Your player ratings")).toBeVisible();
    await expect.poll(() => coinBalance(page)).toBeGreaterThan(coins);
    expect(errors).toEqual([]);
  });

  test("career: make a player, play a match as that player, train, and start again", async ({ page }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const { username } = await signUp(page);
    await page.goto("/career");
    await expect(page.locator("[data-player=live]")).toBeVisible({ timeout: 90_000 });
    await page.getByLabel("Shirt name").fill("Lampros");
    await page.getByLabel("Number", { exact: true }).fill("7");
    await page.click("label:has(input[name=position][value=CB])");
    await page.click("label:has(input[name=style][value=rock])");
    await page.click("label:has(input[name=head][value='6'])");
    await page.getByRole("button", { name: "Start the career" }).click();
    await expect(page.getByRole("heading", { name: "7 Lampros" })).toBeVisible();
    await expect(page.getByText("Centre back · Rock · right foot · 180 cm")).toBeVisible();
    await expect(page.getByText("No career match yet")).toBeVisible();

    await page.click("label:has(input[name=format][value='3v3'])");
    await page.click("label:has(input[name=minutes][value='3'])");
    await page.getByRole("button", { name: "Play the match" }).click();
    await page.waitForURL(/\/matches\/[0-9a-f-]{36}$/);
    const id = new URL(page.url()).pathname.split("/").at(-1)!, match = page.getByRole("region", { name: "Match", exact: true });
    await expect(match.getByText("You are your own player for the whole match", { exact: false })).toBeVisible({ timeout: 90_000 });
    await match.getByRole("button", { name: "Kick off" }).click({ timeout: 90_000 });
    await expect(match).toHaveAttribute("data-state", "restart", { timeout: 90_000 });

    // The match is kept, and its end is checked and paid like any other. What the player did is his.
    await playOnFast(page, id);
    await page.goto("/career");
    await page.getByRole("link", { name: "Continue the match" }).click();
    const result = match.getByRole("dialog", { name: "Full time" });
    await expect(result.getByText(/^\+\d+ career XP$/)).toBeVisible({ timeout: 90_000 });
    await expect(result.getByText(/^\+\d+ XP$/)).toBeVisible();
    await page.goto("/career");
    await expect(page.locator(`a[href="/matches/${id}"]`)).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Continue the match" })).toHaveCount(0);

    // Training: four skill points. Two of them make him faster, and that is there to stay.
    const { error } = await localDatabase().from("career_matches").update({ xp: 100 }).eq("match_id", id);
    expect(error).toBeNull();
    await page.reload();
    await expect(page.getByText("skill points to spend")).toBeVisible();
    const faster = page.getByRole("button", { name: "More Pace, for 1 skill point" }), train = page.getByRole("button", { name: /^Train for 2 points/ });
    await faster.click();
    await faster.click();
    await train.click();
    const pace = (n: number) => page.locator("li", { has: faster }).getByText(String(n), { exact: true });
    await expect(page.getByText("2 skill points to spend")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Train/ })).toHaveCount(0); // (nothing chosen any more: it is saved)
    await page.reload();
    const { data: player } = await localDatabase().from("career_players").select("pace, points_spent, profiles!inner(username)").eq("profiles.username", username).single();
    expect(player).toMatchObject({ points_spent: 2 });
    await expect(pace(player!.pace)).toBeVisible();

    // Other managers see the player on the profile. A new career begins from nothing.
    await page.goto(`/managers/${username}`);
    await expect(page.getByText("Lampros")).toBeVisible();
    await page.goto("/career/edit");
    await expect(page.getByLabel("Shirt name")).toHaveValue("Lampros");
    await page.getByRole("button", { name: "Retire Lampros and start again" }).click();
    await page.getByRole("button", { name: "Yes, retire" }).click();
    await expect(page.getByRole("button", { name: "Start the career" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("kick off: after the browser's back button a new choice starts a new match", async ({ page }) => {
    await signUp(page);
    await page.goto("/matches");
    await classicView(page);
    await manageTheTeam(page);
    await page.getByRole("button", { name: "Kick off" }).click();
    await page.waitForURL(/\/matches\/[0-9a-f-]{36}$/);
    const first = page.url();
    await page.goBack();
    await expect(page.getByRole("link", { name: /Unfinished match/ })).toBeVisible();
    await page.waitForTimeout(5_500); // matches have a 5 s cooldown
    await page.click("label:has(input[value=hard])");
    await page.getByRole("button", { name: "Kick off" }).click();
    await page.waitForURL((url) => /\/matches\/[0-9a-f-]{36}$/.test(url.pathname) && url.href !== first);
  });

  test("practice match: the keyboard moves the match, it can be paused, and it ends without coins", async ({ page }) => {
    test.setTimeout(300_000); // without a graphics card (GitHub) the pictures come very slowly
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await signUp(page);
    const coins = await coinBalance(page);
    await page.goto("/matches");
    await page.getByRole("link", { name: "Practice match" }).click();
    await page.waitForURL("**/matches/play");
    await page.goto("/matches/play?minutes=0.3"); // the shortest of matches
    const match = page.getByRole("region", { name: "Match", exact: true });
    const state = (name: string) => expect(match).toHaveAttribute("data-state", name, { timeout: 90_000 });
    await expect(match.getByRole("button", { name: "Kick off" })).toBeEnabled({ timeout: 90_000 });
    // Another number of players: another pitch is built, and the keyboard is still where it was.
    await match.locator("label:has(input[value='3v3'])").click();
    await expect(match.getByRole("radio", { name: "3 v 3" })).toBeFocused();
    await expect(match.getByRole("group", { name: "Offside" }).getByRole("radio", { name: "Off" })).toBeChecked();
    await match.getByRole("button", { name: "Kick off" }).click({ timeout: 90_000 }); // the stadium is ready
    await state("ceremony");
    await state("restart");
    await expect(match.getByText("Press B to pass and start")).toBeVisible();
    // The kick-off waits for the user (for nine seconds of the match): B passes the ball.
    await expect(async () => {
      await page.keyboard.press("b", { delay: 120 });
      await expect(match).toHaveAttribute("data-state", "play", { timeout: 3_000 });
    }).toPass({ timeout: 60_000 });

    await page.keyboard.press("p");
    await expect(match.getByRole("dialog", { name: "Paused" })).toBeVisible();
    const minute = await match.getAttribute("data-minute");
    await page.waitForTimeout(1500);
    expect(await match.getAttribute("data-minute")).toBe(minute);
    await match.getByRole("button", { name: "Go on" }).click();
    await page.keyboard.down("ArrowRight");
    await state("half");
    await page.keyboard.up("ArrowRight");
    await match.getByRole("button", { name: "Second half" }).click();
    await state("over");
    const result = match.getByRole("dialog", { name: "Full time" });
    await expect(result.getByText(/You win!|You lose|A draw/)).toBeVisible();
    await expect(result.getByText("Ball possession")).toBeVisible();
    await result.getByRole("button", { name: "Play again" }).click();
    await expect(match.getByRole("button", { name: "Kick off" })).toBeEnabled();

    await page.goto("/matches");
    await expect(page.getByText("No matches yet")).toBeVisible(); // a friendly: nothing is stored, nothing is paid
    expect(await coinBalance(page)).toBe(coins);
    expect(errors).toEqual([]);
  });

  test("progression: two matches complete Warm-up, which pays once", async ({ page }) => {
    test.setTimeout(300_000); // two whole matches, with defending moments too
    await signUp(page);
    await playMatch(page);
    await page.waitForTimeout(5500); // match cooldown
    await playMatch(page);
    await page.goto("/challenges");
    const before = await coinBalance(page);
    await page.getByRole("button", { name: "Claim reward for Warm-up" }).click();
    await expect(page.locator("li:has-text('Warm-up')").getByText("Claimed")).toBeVisible();
    await expect.poll(() => coinBalance(page)).toBe(before + 50);
    await page.reload();
    await expect(page.getByRole("button", { name: "Claim reward for Warm-up" })).toHaveCount(0);
  });

  test("settings: export my data, then delete the account", async ({ page }) => {
    const { username, password } = await signUp(page);
    await page.goto("/settings");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download my data" }).click();
    expect((await download).suggestedFilename()).toBe(`football-legends-${username}.json`);

    await page.getByRole("button", { name: "Delete my account…" }).click();
    const deleteForm = page.locator("form", { hasText: "cannot be undone" });
    await deleteForm.getByLabel("Username", { exact: true }).fill(username);
    await deleteForm.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await page.waitForURL(/\/\?deleted=1/);
    await expect(page.getByText("Your account and all its data have been deleted.")).toBeVisible();

    await page.goto("/login");
    await page.fill("#email", `${username}@example.test`);
    await page.fill("#password", password);
    await page.click("button[type=submit]");
    await expect(page.getByText("Invalid e-mail or password.")).toBeVisible();
  });

  test("challenge: play another manager's squad; they see the result and can challenge back", async ({ page, browser }) => {
    test.setTimeout(300_000); // a whole match, with defending moments too
    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1440, height: 1500 } });
    const op = await other.newPage();
    const { username: opponent } = await signUp(op, "def");
    const { username: me } = await signUp(page, "chl");

    await page.goto(`/managers/${opponent}`);
    await page.getByRole("link", { name: `Challenge ${opponent}` }).click();
    await page.waitForURL(`**/matches/challenge/${opponent}`);
    await expect(page.getByText("Their starting XI")).toBeVisible();
    await expect(page.getByText(`Paid matches against ${opponent} today: 5 of 5 left`)).toBeVisible();
    await classicView(page);
    await manageTheTeam(page);
    await page.getByRole("button", { name: /^Challenge / }).click();
    await page.waitForURL(/\/matches\/[0-9a-f-]{36}$/);
    const matchPath = new URL(page.url()).pathname;
    await playKeyMoments(page);

    await op.goto("/matches");
    await expect(op.getByText(`${me} challenged you`).first()).toBeVisible({ timeout: 60_000 });
    await op.goto(matchPath);
    await expect(op.getByText(`${me} challenged your club`)).toBeVisible({ timeout: 60_000 });
    await expect(op.getByRole("link", { name: "Challenge back" })).toBeVisible();
    await other.close();
  });

  test("league: friends join by code, a match is played by the house rules, and then the rules are fixed", async ({ page, browser }) => {
    test.setTimeout(300_000); // without a graphics card (GitHub) the pictures come very slowly
    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1440, height: 1500 } });
    const op = await other.newPage();
    const { username: owner } = await signUp(op, "own");
    const { username: me } = await signUp(page, "mem");

    // The owner makes the league: five against five, where nobody is offside unless they want it.
    await op.goto("/leagues");
    await expect(op.getByRole("radio", { name: "11 v 11" })).toBeChecked();
    await expect(op.getByRole("group", { name: "Offside" }).getByRole("checkbox")).toBeChecked();
    await op.locator("label:has(input[value='5v5'])").click();
    await expect(op.getByRole("group", { name: "Offside" }).getByRole("checkbox")).not.toBeChecked();
    await op.getByLabel("Name").fill("Friday friends");
    await op.getByRole("button", { name: "Create league" }).click();
    await op.waitForURL(/\/leagues\/[0-9a-f-]{36}$/);
    const path = new URL(op.url()).pathname, rules = (p: typeof page) => p.getByRole("region", { name: /^House rules/ });
    // (Next keeps the page before this one, with the same fields, hidden in the background.)
    await op.getByRole("combobox", { name: "Minutes in each half" }).selectOption("2");
    await op.locator("label:has(input[value=street])").filter({ visible: true }).click();
    await op.getByRole("combobox", { name: "First to this many goals" }).selectOption("4");
    await op.getByRole("group", { name: "Golden goal" }).getByRole("checkbox").check();
    await op.getByRole("button", { name: "Save rules" }).click();
    await expect(op.getByText("Rules saved.")).toBeVisible();
    await expect(rules(op).getByText("2 × 2 min")).toBeVisible();
    await expect(rules(op).getByText("5 v 5")).toBeVisible();
    await expect(rules(op).getByText("4 goals")).toBeVisible();

    // Nobody sees it without an invitation.
    await page.goto(path);
    await expect(page.getByText("Friday friends")).toHaveCount(0);
    await page.goto("/leagues");
    await page.getByLabel("Invitation code").fill(path.split("/").at(-1)!);
    await page.getByRole("button", { name: "Join" }).click();
    await page.waitForURL(`**${path}`);
    await expect(rules(page).getByText("Street")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save rules" })).toHaveCount(0);

    const row = (p: typeof page, who: string) => p.getByRole("region", { name: "Table" }).getByRole("row").filter({ hasText: who }).filter({ visible: true });
    await expect(row(page, owner)).toContainText(/0\s*$/);
    await page.getByRole("link", { name: `Play ${owner}` }).click();
    await expect(rules(page).getByText("2 × 2 min")).toBeVisible();
    await expect(rules(page).getByText("counts for the table")).toBeVisible();
    await expect(page.getByRole("radio", { name: /Manage the team/ })).toBeHidden();
    await page.getByRole("button", { name: /^Challenge / }).click();
    await page.waitForURL(/\/matches\/[0-9a-f-]{36}$/);
    const id = new URL(page.url()).pathname.split("/").at(-1)!, match = page.getByRole("region", { name: "Match", exact: true });
    await expect(match.getByText(/5 v 5 · 4 minutes/)).toBeVisible({ timeout: 90_000 });
    await match.getByRole("button", { name: "Kick off" }).click({ timeout: 90_000 });
    await expect(match).toHaveAttribute("data-state", "restart", { timeout: 90_000 });
    await page.keyboard.press("p");
    await expect(match.getByRole("dialog", { name: "Paused" })).toBeVisible();

    await op.goto(path);
    await expect(op.getByText("the rules can't change any more")).toBeVisible();
    await expect(op.getByRole("button", { name: "Save rules" })).toHaveCount(0);
    await expect(op.getByText("Home not played · Away not finished")).toBeVisible();
    await expect(op.getByText("0 of 2 matches played.")).toBeVisible();

    // The server plays it again with the rules in the match, and agrees.
    await playOnFast(page, id);
    await page.getByRole("link", { name: /Unfinished match/ }).click();
    const result = match.getByRole("dialog", { name: "Full time" });
    await expect(result.getByText(/^\+\d+ XP$/)).toBeVisible({ timeout: 90_000 });
    await result.getByRole("button", { name: "Match report" }).click();
    await expect(page.getByLabel("Match details").getByText(/5 v 5 · 2 × 2 min · Street pitch/)).toBeVisible();

    // The result is in the table, for both; a second home match would be an extra.
    const [home, away] = (await page.getByLabel("Scoreboard").getByText(/^\d+ – \d+$/).first().innerText()).split(" – ").map(Number);
    const points = (a: number, b: number) => (a > b ? 3 : a === b ? 1 : 0);
    for (const p of [op, page]) {
      await p.goto(path);
      await expect(p.getByText("1 of 2 matches played.")).toBeVisible();
      await expect(p.getByRole("region", { name: "Latest results" }).getByText(`${home}–${away}`)).toBeVisible();
      await expect(row(p, me).getByRole("cell").last()).toHaveText(String(points(home, away)));
      await expect(row(p, owner).getByRole("cell").last()).toHaveText(String(points(away, home)));
    }
    await page.getByRole("link", { name: `Play again ${owner}` }).click();
    await expect(page.getByText("this one is just for fun")).toBeVisible();
    await other.close();
  });

  test("forgot password: e-mailed link lets the player choose a new password", async ({ page, context }) => {
    const { username, password } = await signUp(page);
    const email = `${username}@example.test`;
    await context.clearCookies();

    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    // The sign-in page stays in the document, hidden, with an e-mail field of its own.
    await page.waitForURL("**/forgot-password");
    await page.locator("#email").filter({ visible: true }).fill(email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("a reset link is on its way")).toBeVisible();

    // Local Supabase delivers e-mail to Mailpit.
    const mailpit = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
    let link: string | undefined;
    await expect
      .poll(async () => {
        const list = await (await fetch(`${mailpit}/api/v1/search?query=to:${encodeURIComponent(email)}`)).json();
        if (!list.messages?.length) return undefined;
        const msg = await (await fetch(`${mailpit}/api/v1/message/${list.messages[0].ID}`)).json();
        link = String(msg.HTML || msg.Text).match(/href="([^"]+)"/)?.[1]?.replaceAll("&amp;", "&");
        return link;
      }, { timeout: 30_000 })
      .toBeTruthy();

    await page.goto(link!);
    await page.waitForURL("**/reset-password");
    await page.fill("#password", "NewPass2026");
    await page.fill("#confirmPassword", "NewPass2026");
    await page.click("button[type=submit]");
    await page.waitForURL(/\/dashboard\?password=updated/);
    await expect(page.getByText("Your password has been updated.")).toBeVisible();

    await context.clearCookies();
    await page.goto("/login");
    await page.fill("#email", email);
    await page.fill("#password", password);
    await page.click("button[type=submit]");
    await expect(page.getByText("Invalid e-mail or password.")).toBeVisible();
    await expect(page.locator("#email")).toHaveValue(email); // kept after a failed attempt
    await page.fill("#password", "NewPass2026");
    await page.click("button[type=submit]");
    await page.waitForURL("**/dashboard");
  });
});
