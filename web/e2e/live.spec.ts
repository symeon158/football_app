import { expect, test, type Browser, type Page } from "@playwright/test";

import { signUp } from "./helpers";

type Measured = { apart: boolean; turn: number; run: number };

/** A manager on a device of their own. (Small: what counts here is the match, not the picture.) */
async function manager(browser: Browser, errors: string[]) {
  const page = await (await browser.newContext({ viewport: { width: 640, height: 480 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  return { page, ...(await signUp(page)) };
}

test("live: invite a friend by link, both get ready, play the same match, and one leaves", async ({ browser }) => {
  test.setTimeout(300_000); // two matches in 3D at once, and GitHub's machines have no graphics card
  const errors: string[] = [];
  const { page: host } = await manager(browser, errors), { page: guest, username } = await manager(browser, errors);

  await host.goto("/matches/live");
  await host.getByText("3 min", { exact: true }).click();
  await host.getByRole("button", { name: "Invite a friend" }).click();
  await host.waitForURL(/\/matches\/live\/[0-9a-f-]{36}$/);
  await expect(host.getByText("Keep this page open.")).toBeVisible();

  await guest.goto(host.url());
  await guest.getByRole("button", { name: "Accept and play" }).click();
  // The host's page notices by itself.
  await expect(host.getByRole("listitem").filter({ hasText: username })).toContainText("Here", { timeout: 30_000 });
  await guest.getByRole("button", { name: "I'm ready" }).click();
  await expect(host.getByText(`${username} is ready!`)).toBeVisible();
  await host.getByRole("button", { name: "I'm ready" }).click();

  const match = (page: Page) => page.getByRole("region", { name: "Match" });
  const measured = async (page: Page) => JSON.parse((await match(page).getAttribute("data-measured")) ?? "null") as Measured | null;
  await expect(match(host)).toHaveAttribute("data-side", "home", { timeout: 60_000 });
  await expect(match(guest)).toHaveAttribute("data-side", "away", { timeout: 60_000 });
  await expect(match(host)).toHaveAttribute("data-state", "play", { timeout: 150_000 });

  await host.keyboard.down("ArrowRight");
  await guest.keyboard.down("ArrowLeft");
  await expect(async () => {
    const [a, b] = await Promise.all([measured(host), measured(guest)]);
    expect(a?.run).toBeGreaterThan(2);
    expect(b?.run).toBeLessThan(-2);
  }).toPass({ timeout: 90_000, intervals: [250] });

  // Every 60 steps both compare their whole match, down to the last bit.
  const from = (await measured(host))!.turn;
  await expect.poll(async () => Math.min((await measured(host))!.turn, (await measured(guest))!.turn), { timeout: 60_000 }).toBeGreaterThan(from + 180);
  for (const page of [host, guest]) expect((await measured(page))!.apart).toBe(false);

  guest.once("dialog", (d) => void d.accept());
  await guest.getByRole("button", { name: "Leave the match" }).click();
  await expect(host.getByText(`${username} has left the match.`)).toBeVisible();
  await host.getByRole("button", { name: "Back to the waiting room" }).click();
  await expect(host.getByRole("listitem").filter({ hasText: username })).toContainText("Here", { timeout: 30_000 });
  expect(errors).toEqual([]);
  await Promise.all([host.context().close(), guest.context().close()]);
});

test("live: an invitation in a league is for one member only, and can be taken back", async ({ browser }) => {
  const errors: string[] = [];
  const host = await manager(browser, errors), friend = await manager(browser, errors), other = await manager(browser, errors);
  await host.page.goto("/leagues");
  await host.page.fill("#league-name", "Live friends");
  await host.page.getByRole("button", { name: "Create league" }).click();
  await host.page.waitForURL(/\/leagues\/[0-9a-f-]{36}$/);
  const league = host.page.url();
  for (const { page } of [friend, other]) {
    await page.goto("/leagues");
    await page.fill("#league-code", league.split("/").at(-1)!);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page.waitForURL(league);
  }

  await host.page.reload();
  await host.page.getByRole("button", { name: `Play ${friend.username} live` }).click();
  await host.page.waitForURL(/\/matches\/live\/[0-9a-f-]{36}$/);
  const room = host.page.url();
  await friend.page.goto("/matches");
  await expect(friend.page.getByText(`${host.username} invites you to a live match`)).toBeVisible();
  // The link alone does not help anybody else.
  await other.page.goto(room);
  await expect(other.page.getByText("This invitation isn't open any more")).toBeVisible();

  await friend.page.getByRole("list", { name: "Invitations" }).getByRole("link", { name: "Open" }).click();
  await expect(friend.page.getByText("by the rules of Live friends")).toBeVisible();
  await host.page.getByRole("button", { name: "Cancel invitation" }).click();
  await host.page.waitForURL("**/matches/live");
  await friend.page.getByRole("button", { name: "Accept and play" }).click();
  await expect(friend.page.getByText("This invitation isn't open any more. Ask your friend for a new one.")).toBeVisible();
  expect(errors).toEqual([]);
  await Promise.all([host, friend, other].map((m) => m.page.context().close()));
});
