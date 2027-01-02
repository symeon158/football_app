import { expect, test, type Locator, type Page } from "@playwright/test";

import { manageTheTeam, noHorizontalOverflow, signUp } from "./helpers";

test("mobile: every game screen fits the phone width", async ({ page }) => {
  await signUp(page, "mob", "2 hours"); // (with the time that is left in the top bar)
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

/** One finger on the screen, as the browser gets it from the glass: it goes down, moves and comes up when it is told to. */
async function finger(page: Page) {
  const glass = await page.context().newCDPSession(page), to = (type: string, points: { x: number; y: number }[]) => glass.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
  return { down: (x: number, y: number) => to("touchStart", [{ x, y }]), move: (x: number, y: number) => to("touchMove", [{ x, y }]), up: () => to("touchEnd", []) };
}
const middle = async (at: Locator) => {
  const { x, y, width, height } = (await at.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2, r: width / 2 };
};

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
  // While a button is held, what a thumb that slides off it would do is written above it.
  const hand = await finger(page), pass = match.getByRole("button", { name: "Pass", exact: true }), driven = match.getByText("Driven", { exact: true });
  await expect(async () => {
    const { x, y } = await middle(pass);
    await hand.down(x, y);
    await expect(driven).toBeVisible();
    await hand.move(x + 60, y);
    await hand.up();
    await expect(driven).toBeHidden();
    await expect(match).toHaveAttribute("data-state", "play", { timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  // The buttons are as big as a thumb and apart from each other, whichever way the phone is held.
  const sprint = match.getByRole("button", { name: /^Sprint/ }), buttons = match.getByRole("group", { name: "Buttons" }).getByRole("button");
  await expect(buttons).toHaveCount(4);
  for (const [width, height] of [[568, 320], [320, 568], [view.width, view.height]]) {
    await page.setViewportSize({ width, height });
    const round: Awaited<ReturnType<typeof middle>>[] = [];
    for (const b of await buttons.all()) {
      await expect(b).toBeInViewport({ ratio: 1 });
      round.push(await middle(b));
    }
    round.forEach((a, i) => {
      expect(a.r).toBeGreaterThanOrEqual(24);
      for (const b of round.slice(0, i)) expect(Math.hypot(a.x - b.x, a.y - b.y), `two buttons on ${width} × ${height}`).toBeGreaterThan(a.r + b.r + 4);
    });
  }
  const { x, y } = await middle(sprint);
  await hand.down(x, y);
  await expect(sprint).toHaveAttribute("aria-pressed", "true"); // for as long as it is held
  await hand.up();
  await expect(sprint).toHaveAttribute("aria-pressed", "false");
  // A finger on the picture leaves a line.
  const picture = await middle(match.getByRole("img", { name: "3D match view" })), drawn = match.locator("polyline");
  await hand.down(picture.x, picture.y);
  await hand.move(picture.x + 40, picture.y - 10);
  await hand.move(picture.x + 80, picture.y - 20);
  await expect(drawn).toHaveCSS("opacity", "0.9");
  await hand.up();
  await expect(drawn).toHaveCSS("opacity", "0");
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
