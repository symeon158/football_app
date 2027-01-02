import { expect, test, type Page } from "@playwright/test";

import { answerDay, dayQuestion, havePlayed, manager, meet, signUp } from "./helpers";

const enough = (page: Page) => page.getByRole("dialog", { name: "That's enough for today!" });
const left = (page: Page) => page.getByRole("link", { name: /^Play time left today/ });

test("play time: chosen once a day, kept by the server, and a match is played to its end", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { username } = await signUp(page, "day", "30 minutes");
  await expect(left(page)).toHaveAccessibleName("Play time left today: 30 minutes");
  await page.reload();
  await expect(left(page)).toBeVisible();
  await expect(dayQuestion(page)).toHaveCount(0);

  // Ten minutes left: it says so. (The page asks every half minute how things stand, and when it is opened.)
  await havePlayed(username, 19.9);
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "10 minutes left today." })).toBeVisible({ timeout: 30_000 });
  await expect(left(page)).toHaveAccessibleName("Play time left today: 10 minutes");

  // A match begins with a few seconds left, and goes on after them.
  await page.goto("/matches/play?minutes=0.3");
  const match = page.getByRole("region", { name: "Match", exact: true }), kickOff = match.getByRole("button", { name: "Kick off" });
  await match.locator("label:has(input[value='3v3'])").click();
  await expect(kickOff).toBeEnabled({ timeout: 90_000 });
  const fullScreen = match.getByRole("button", { name: "Full screen" }); // (not offered by every browser)
  if (await fullScreen.isVisible()) await fullScreen.click();
  await kickOff.click({ timeout: 90_000 });
  await expect(match).not.toHaveAttribute("data-state", "line-up");
  await expect(match.locator("[data-time-left]")).toHaveText(/\d+ min$/);
  await havePlayed(username, 31);
  await expect(page.getByRole("status").filter({ hasText: "Play this match to its end!" })).toBeVisible({ timeout: 45_000 });
  await expect(enough(page)).toHaveCount(0);
  await expect(async () => {
    if ((await match.getAttribute("data-state")) === "half") await page.keyboard.press("Enter"); // the button has the focus
    else await page.keyboard.press("s", { delay: 120 }); // takes the kick-offs
    await expect(match).toHaveAttribute("data-state", "over", { timeout: 1_000 });
  }).toPass({ timeout: 120_000 });
  await expect(match.getByText("Full time")).toBeVisible();
  await expect(enough(page)).toHaveCount(0);

  // Not another one, and no other page either, except the settings.
  await match.getByRole("button", { name: "Play again" }).click();
  await expect(enough(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(enough(page)).toBeVisible();
  await enough(page).getByRole("link", { name: "For parents" }).click();
  await page.waitForURL(/\/settings/);
  await expect(enough(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Collection", exact: true }).first().click();
  await page.waitForURL("**/collection");
  await expect(enough(page)).toBeVisible();
  await expect(enough(page)).toContainText("see you tomorrow");
  await page.goto("/settings");
  await expect(page.getByText("Your time for today is up.")).toBeVisible();

  // Once a day a quarter of an hour more, counted from now.
  await page.getByRole("button", { name: "15 more minutes (once a day)" }).click();
  await expect(left(page)).toHaveAccessibleName("Play time left today: 15 minutes");
  await expect(page.getByRole("button", { name: "15 more minutes (once a day)" })).toHaveCount(0);

  // A page that doesn't know it yet: the server refuses the match itself.
  await page.goto("/matches");
  await expect(left(page)).toBeVisible();
  const start = page.getByRole("button", { name: "Kick off" });
  await expect(start).toBeEnabled();
  await havePlayed(username, 300);
  await start.click();
  await expect(page.getByText("The next match waits for you until tomorrow.").or(enough(page)).first()).toBeVisible();
  await expect(page).toHaveURL(/\/matches$/);
  await expect(enough(page)).toBeVisible({ timeout: 45_000 });
  expect(errors).toEqual([]);
});

test("play time: a parent's code sets the maximum, allows more, and can't be taken away without it", async ({ page }) => {
  const { username } = await signUp(page, "kid", "No limit");
  await page.goto("/settings#play-time");
  const panel = page.getByRole("region", { name: "Play time" });
  await expect(panel.getByText("No limit today.")).toBeVisible();
  await expect(left(page)).toHaveCount(0);
  await panel.getByLabel("Longest time for a day").selectOption("45");
  await panel.getByLabel("Your code").fill("47a11");
  await panel.getByRole("button", { name: "Set the code" }).click();
  await expect(panel.locator("[data-rescue]")).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const rescue = (await panel.locator("[data-rescue]").textContent())!;
  await expect(left(page)).toHaveAccessibleName("Play time left today: 45 minutes");
  await expect(panel.getByRole("button", { name: "15 more minutes (once a day)" })).toHaveCount(0);

  // The time is up, and only the code brings more.
  await havePlayed(username, 45);
  await page.goto("/dashboard");
  await expect(enough(page)).toBeVisible();
  const code = enough(page).getByLabel("A parent can allow more, with their code");
  await code.fill("1234");
  await enough(page).getByRole("button", { name: "+ 30 min" }).click();
  await expect(enough(page).getByText("That code isn't right.")).toBeVisible();
  await code.fill("4711");
  await enough(page).getByRole("button", { name: "+ 30 min" }).click();
  await expect(enough(page)).toBeHidden();
  await expect(left(page)).toHaveAccessibleName("Play time left today: 30 minutes");

  // Taken away with the rescue code, and then the limit of today can still not be made longer than once.
  await page.goto("/settings");
  const old = panel.getByLabel("Your code, or the rescue code"), remove = panel.getByRole("button", { name: "Remove the code" });
  await expect(remove).toBeDisabled();
  await old.fill("0000");
  await remove.click();
  await expect(panel.getByText("That code isn't right.")).toBeVisible();
  await old.fill(rescue.toLowerCase());
  await remove.click();
  await expect(panel.getByText("There is no code any more.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Set the code" })).toBeVisible();

  // Shorter at any time.
  await panel.getByRole("button", { name: "Only 15 minutes more" }).click();
  await expect(left(page)).toHaveAccessibleName("Play time left today: 15 minutes");
  page.once("dialog", (d) => void d.accept());
  await panel.getByRole("button", { name: "Enough for today", exact: true }).click();
  await expect(panel.getByText("Your time for today is up.")).toBeVisible();
});

test("play time: with a parent's code the child chooses up to the maximum, and friends hear when it is over", async ({ browser }) => {
  const errors: string[] = [], { host, guest, username } = await meet(browser, errors, "5 v 5");
  await guest.goto("/settings#play-time");
  const panel = guest.getByRole("region", { name: "Play time" });
  await panel.getByLabel("Your code").fill("4711");
  await panel.getByRole("button", { name: "Set the code" }).click();
  await expect(panel.locator("[data-rescue]")).toBeVisible();
  await guest.goto(host.url());
  await expect(host.getByRole("listitem").filter({ hasText: username })).toContainText("Here", { timeout: 30_000 });
  await guest.getByRole("button", { name: "I'm ready" }).click();
  await expect(host.getByText(`${username} is ready!`)).toBeVisible();
  await havePlayed(username, 60);
  await host.getByRole("button", { name: "I'm ready" }).click();
  await expect(host.getByText("Your friend has no play time left today.")).toBeVisible();

  // The next morning.
  const kid = await manager(browser, errors);
  await kid.page.goto("/settings#play-time");
  const theirs = kid.page.getByRole("region", { name: "Play time" });
  await theirs.getByLabel("Your code").fill("4711");
  await theirs.getByRole("button", { name: "Set the code" }).click();
  await expect(theirs.locator("[data-rescue]")).toBeVisible();
  await havePlayed(kid.username, 0, "yesterday");
  await kid.page.goto("/dashboard");
  await expect(dayQuestion(kid.page)).toContainText("Your parents allow up to 1 hour a day.");
  await expect(dayQuestion(kid.page).getByRole("button", { name: "No limit" })).toHaveCount(0);
  await expect(dayQuestion(kid.page).getByRole("button", { name: "2 hours" })).toHaveCount(0);
  await answerDay(kid.page, "1 hour");
  await expect(left(kid.page)).toHaveAccessibleName("Play time left today: 1 hour");
  expect(errors).toEqual([]);
  await Promise.all([host, guest, kid.page].map((p) => p.context().close()));
});
