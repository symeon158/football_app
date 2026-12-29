import { expect, test, type Page } from "@playwright/test";

import { signUp } from "./helpers";

type Measured = { apart: boolean; turn: number; run: number };

test("live: two people on two devices play the same match, and each moves their own team", async ({ browser }) => {
  test.setTimeout(300_000); // two matches in 3D at once, and GitHub's machines have no graphics card
  const errors: string[] = [], room = `e2e-${Date.now().toString(36)}`;
  const enter = async (options: string) => {
    // (Small: what counts here is the match, not the picture.)
    const page = await (await browser.newContext({ viewport: { width: 640, height: 480 } })).newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await signUp(page);
    await page.goto(`/matches/live-test?room=${room}&minutes=3${options}`);
    return page;
  };
  const host = await enter("&host=1");
  await expect(host.getByText("Waiting for the other player…")).toBeVisible();
  const guest = await enter("");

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
  expect(errors).toEqual([]);
  await Promise.all([host.context().close(), guest.context().close()]);
});
