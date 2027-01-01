import { expect, test } from "@playwright/test";

import { manageTheTeam, noHorizontalOverflow, signUp } from "./helpers";

test("mobile: every game screen fits the phone width", async ({ page }) => {
  await signUp(page, "mob");
  for (const [path, marker] of [
    ["/dashboard", "Latest player cards"],
    ["/collection", "Showing all"],
    ["/team", "Pick your XI"],
    ["/marketplace", "players for sale"],
    ["/stadium", "Construction history"],
    ["/matches", "Season record"],
    ["/matches/play", "you move the players"],
    ["/career", "Start the career"],
    ["/career/friends", "You need a player first"],
    ["/leagues", "Create a league"],
    ["/friends", "Your friend code"],
    ["/matches/live", "Invite a friend"],
    ["/challenges", "Daily challenges"],
    ["/leaderboards", "Top managers"],
    ["/profile", "Badges"],
    ["/settings", "Account & privacy"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByText(marker).first()).toBeVisible();
    expect(await noHorizontalOverflow(page), `${path} overflows horizontally`).toBeLessThanOrEqual(0);
  }
});

test("mobile: tap-to-place in the team builder", async ({ page }) => {
  await signUp(page, "mob");
  await page.goto("/team");
  const bench = page.locator('[aria-label^="Bench: "]').first();
  const name = ((await bench.getAttribute("aria-label")) ?? "").replace("Bench: ", "").split(",")[0];
  await bench.tap();
  await expect(page.getByText(`${name} selected`)).toBeVisible();
  await page.locator('[aria-label^="GK: "]').first().tap();
  await expect(page.locator(`[aria-label^="GK: ${name},"]`)).toHaveCount(1);
  await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible(); // sticky save bar
});

test("mobile: a match played by hand fills the screen, with a stick and buttons", async ({ page }) => {
  test.setTimeout(240_000);
  await signUp(page, "mob");
  await page.goto("/matches/play?minutes=2");
  const match = page.getByRole("region", { name: "Match", exact: true }), start = match.getByRole("button", { name: "Kick off" });
  await expect(start).toBeEnabled({ timeout: 90_000 });
  const view = page.viewportSize()!;
  for (const [width, height] of [[568, 320], [320, 568], [view.width, view.height]]) {
    await page.setViewportSize({ width, height });
    const box = (await match.boundingBox())!;
    expect(box).toMatchObject({ x: 0, y: 0, width });
    expect(box.height).toBeGreaterThanOrEqual(height - 1); // no menu under the thumbs
    await expect(start, `the button is in sight on ${width} × ${height}`).toBeInViewport({ ratio: 1 });
  }
  await start.tap();
  await expect(match).toHaveAttribute("data-state", "restart", { timeout: 60_000 });
  await expect(match.getByRole("group", { name: /^Stick/ })).toBeVisible();
  await expect(async () => {
    await match.getByRole("button", { name: "B: Pass" }).tap();
    await expect(match).toHaveAttribute("data-state", "play", { timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  // The sprint button is as big as a thumb and apart from the others, whichever way the phone is held.
  const sprint = match.getByRole("button", { name: /^Sprint/ });
  for (const [width, height] of [[568, 320], [320, 568], [view.width, view.height]]) {
    await page.setViewportSize({ width, height });
    await expect(sprint).toBeInViewport({ ratio: 1 });
    const a = (await sprint.boundingBox())!;
    expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(44);
    for (const name of ["A: ", "B: ", "X: "]) {
      const b = (await match.getByRole("button", { name: new RegExp(`^${name}`) }).boundingBox())!;
      const apart = a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
      expect(apart, `Sprint and ${name}on ${width} × ${height}`).toBe(true);
    }
  }
  await sprint.tap(); // a tap keeps it on
  await expect(sprint).toHaveAttribute("aria-pressed", "true");
  await sprint.tap();
  await expect(sprint).toHaveAttribute("aria-pressed", "false");
  await match.getByRole("button", { name: "Pause" }).tap();
  await expect(match.getByRole("link", { name: "Leave the match" })).toBeVisible();
  expect(await noHorizontalOverflow(page), "the match overflows horizontally").toBeLessThanOrEqual(0);
});

test("mobile: a managed match starts on the screen, not above it", async ({ page }) => {
  await signUp(page, "mob");
  await page.goto("/matches");
  await manageTheTeam(page);
  await page.getByRole("button", { name: "Kick off" }).click();
  await page.waitForURL(/\/matches\/[0-9a-f-]{36}$/);
  const start = page.getByRole("button", { name: "Start match" });
  await expect(start).toBeInViewport(); // right under the teams, no scrolling
  expect(await noHorizontalOverflow(page), "the match page overflows horizontally").toBeLessThanOrEqual(0);
  await start.tap();
  await expect(page.getByRole("region", { name: "Live pitch" })).toBeInViewport({ ratio: 0.95 }); // the kick-off is in sight
});
