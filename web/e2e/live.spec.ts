import { expect, test, type Browser, type Page } from "@playwright/test";

import { coinBalance, localDatabase, signUp } from "./helpers";

type Measured = { apart: boolean; turn: number; run: number; print: number };

/** A manager on a device of their own. (Small: what counts here is the match, not the picture.) */
async function manager(browser: Browser, errors: string[]) {
  const page = await (await browser.newContext({ viewport: { width: 640, height: 480 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  return { page, ...(await signUp(page)) };
}

const match = (page: Page) => page.getByRole("region", { name: "Match" });
const measured = async (page: Page) => JSON.parse((await match(page).getAttribute("data-measured")) ?? "null") as Measured | null;
const turn = async (page: Page) => (await measured(page))?.turn ?? 0;
/** Both have played on together for a while, and it is still the same match. (Every 60 steps they compare all of it, down to the last bit.) */
async function playOn(pages: Page[], steps = 180) {
  const from = Math.max(...(await Promise.all(pages.map(turn))));
  await expect.poll(async () => Math.min(...(await Promise.all(pages.map(turn)))), { timeout: 90_000 }).toBeGreaterThan(from + steps);
  for (const page of pages) expect((await measured(page))!.apart).toBe(false);
}

/** Two managers who have met in a waiting room. */
async function meet(browser: Browser, errors: string[]) {
  const { page: host, username: hostName } = await manager(browser, errors), { page: guest, username } = await manager(browser, errors);

  await host.goto("/matches/live");
  await host.getByText("3 min", { exact: true }).click();
  await host.getByRole("button", { name: "Invite a friend" }).click();
  await host.waitForURL(/\/matches\/live\/[0-9a-f-]{36}$/);
  await expect(host.getByText("Keep this page open.")).toBeVisible();

  await guest.goto(host.url());
  await guest.getByRole("button", { name: "Accept and play" }).click();
  // The host's page notices by itself.
  await expect(host.getByRole("listitem").filter({ hasText: username })).toContainText("Here", { timeout: 30_000 });
  return { host, guest, hostName, username };
}
async function kickOff(host: Page, guest: Page, username: string) {
  await guest.getByRole("button", { name: "I'm ready" }).click();
  await expect(host.getByText(`${username} is ready!`)).toBeVisible();
  await host.getByRole("button", { name: "I'm ready" }).click();
  await expect(match(host)).toHaveAttribute("data-side", "home", { timeout: 60_000 });
  await expect(match(guest)).toHaveAttribute("data-side", "away", { timeout: 60_000 });
  await expect(match(host)).toHaveAttribute("data-state", "play", { timeout: 150_000 });
}

test("live: invite a friend by link, both get ready, play the same match, and one leaves", async ({ browser }) => {
  test.setTimeout(300_000); // two matches in 3D at once, and GitHub's machines have no graphics card
  const errors: string[] = [], { host, guest, username } = await meet(browser, errors);
  await kickOff(host, guest, username);

  await host.keyboard.down("ArrowRight");
  await guest.keyboard.down("ArrowLeft");
  await expect(async () => {
    const [a, b] = await Promise.all([measured(host), measured(guest)]);
    expect(a?.run).toBeGreaterThan(2);
    expect(b?.run).toBeLessThan(-2);
  }).toPass({ timeout: 90_000, intervals: [250] });

  await playOn([host, guest]);

  guest.once("dialog", (d) => void d.accept());
  await guest.getByRole("button", { name: "Leave the match" }).click();
  await expect(host.getByText(`${username} has left the match.`)).toBeVisible();
  await host.getByRole("button", { name: "Back to the waiting room" }).click();
  await expect(host.getByRole("listitem").filter({ hasText: username })).toContainText("Here", { timeout: 30_000 });
  expect(errors).toEqual([]);
  await Promise.all([host.context().close(), guest.context().close()]);
});

test("live: they talk, one pauses, one loads the page again, the line breaks, and the match goes on", async ({ browser }) => {
  test.setTimeout(420_000);
  const errors: string[] = [], { host, guest, hostName, username } = await meet(browser, errors);
  // (So that the test can break the direct line.)
  await host.addInitScript(() => {
    const all: RTCPeerConnection[] = ((window as unknown as { peers: RTCPeerConnection[] }).peers = []);
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(c?: RTCConfiguration) {
        super(c);
        all.push(this);
      }
    };
  });
  await host.reload();
  await expect(host.getByRole("listitem").filter({ hasText: username })).toContainText("Here", { timeout: 30_000 });

  // In the waiting room.
  await guest.getByRole("button", { name: "Good luck!" }).click();
  await expect(host.getByRole("list", { name: "Messages" })).toContainText(`${username}: Good luck!`);
  await host.getByRole("textbox", { name: "Message" }).fill("<b>Hi</b> there");
  await host.keyboard.press("Enter");
  await expect(guest.getByRole("list", { name: "Messages" })).toContainText(`${hostName}: <b>Hi</b> there`);

  // During the match: what is written does not steer, and P is only a letter.
  await kickOff(host, guest, username);
  await host.keyboard.press("Enter");
  await expect(host.getByRole("textbox", { name: "Message" })).toBeFocused();
  await host.keyboard.type("pass");
  await expect(match(host)).not.toHaveAttribute("data-state", "paused");
  await host.keyboard.press("Enter");
  await expect(guest.getByRole("list", { name: "New messages" })).toContainText(`${hostName}: pass`);
  await expect(host.getByRole("textbox", { name: "Message" })).toBeHidden();

  // A pause stops both, and the other one knows why.
  await guest.keyboard.press("p");
  await expect(match(guest)).toHaveAttribute("data-state", "paused");
  await expect(host.getByText(`${username} has paused the match.`)).toBeVisible();
  await host.waitForTimeout(1500);
  const still = await turn(host);
  await host.waitForTimeout(1500);
  expect(await turn(host)).toBe(still);
  await guest.getByRole("button", { name: "Go on" }).click();
  await expect(host.getByText(`${username} has paused the match.`)).toBeHidden();
  await playOn([host, guest]);

  // Each of them loads the page again and comes back to where the match was.
  for (const [goes, stays] of [[guest, host], [host, guest]]) {
    const before = await turn(stays);
    await goes.reload();
    await expect.poll(() => turn(goes), { timeout: 90_000 }).toBeGreaterThanOrEqual(before);
    await playOn([host, guest]);
  }

  // Without the direct line it goes on over the server, and then over a new one. (Not every machine has one.)
  if ((await match(guest).getAttribute("data-way")) === "direct") {
    await host.evaluate(() => (window as unknown as { peers: RTCPeerConnection[] }).peers.forEach((p) => p.close()));
    await expect(match(guest)).toHaveAttribute("data-way", "relay", { timeout: 30_000 });
    await playOn([host, guest], 60);
    for (const page of [host, guest]) await expect(match(page)).toHaveAttribute("data-way", "direct", { timeout: 60_000 });
    await playOn([host, guest]);
  }

  // Whoever closes the page may come back; the other one is told, and need not wait.
  await guest.goto("/matches");
  await expect(host.getByText(`${username} is away for a moment.`)).toBeVisible();
  await host.getByRole("status").getByRole("button", { name: "Leave the match" }).click();
  await expect(host.getByRole("button", { name: "I'm ready" })).toBeVisible();
  expect(errors).toEqual([]);
  await Promise.all([host.context().close(), guest.context().close()]);
});

test("live: a league match to full time is checked, pays both, and is in the table", async ({ browser }) => {
  test.setTimeout(420_000);
  const errors: string[] = [], host = await manager(browser, errors), guest = await manager(browser, errors);
  await host.page.goto("/leagues");
  await host.page.fill("#league-name", "Live points");
  await host.page.getByRole("button", { name: "Create league" }).click();
  await host.page.waitForURL(/\/leagues\/[0-9a-f-]{36}$/);
  const league = host.page.url();
  await guest.page.goto("/leagues");
  await guest.page.fill("#league-code", league.split("/").at(-1)!);
  await guest.page.getByRole("button", { name: "Join", exact: true }).click();
  await guest.page.waitForURL(league);
  await host.page.reload();
  await host.page.getByRole("button", { name: `Play ${guest.username} live` }).click();
  await host.page.waitForURL(/\/matches\/live\/[0-9a-f-]{36}$/);
  await guest.page.goto(host.page.url());
  await guest.page.getByRole("button", { name: "Accept and play" }).click();
  await expect(host.page.getByRole("listitem").filter({ hasText: guest.username })).toContainText("Here", { timeout: 30_000 });

  // (A very short one: nobody wants to wait for a whole match here.)
  const db = localDatabase(), id = host.page.url().split("/").at(-1)!;
  const { data: room } = await db.from("live_rooms").select("fixture").eq("id", id).single();
  expect((await db.from("live_rooms").update({ fixture: { ...room!.fixture, minutes: 0.3 } }).eq("id", id)).error).toBeNull();
  await Promise.all([host.page.reload(), guest.page.reload()]);
  await expect(host.page.getByRole("listitem").filter({ hasText: guest.username })).toContainText("Here", { timeout: 30_000 });
  const before = await Promise.all([coinBalance(host.page), coinBalance(guest.page)]);
  await kickOff(host.page, guest.page, guest.username);
  await host.page.keyboard.down("ArrowRight");

  const paid: number[] = [];
  for (const { page } of [host, guest]) {
    const panel = page.getByRole("dialog", { name: "Full time" });
    await expect(panel).toContainText("This result counts in Live points.", { timeout: 180_000 });
    await expect(panel).toContainText(/\+\d+ XP/);
  }
  await expect.poll(async () => (await coinBalance(host.page)) > before[0] && (await coinBalance(guest.page)) > before[1]).toBe(true);
  const { data: rows } = await db.from("matches").select("user_id, home_score, away_score, reward_coins, league_id, live_id").not("live_id", "is", null).order("created_at", { ascending: false }).limit(2);
  expect(rows).toHaveLength(2);
  expect(rows![0].live_id).toBe(rows![1].live_id);
  expect([rows![0].home_score, rows![0].away_score]).toEqual([rows![1].away_score, rows![1].home_score]);
  paid.push(...rows!.map((r) => r.reward_coins));
  expect(Math.min(...paid)).toBeGreaterThan(0);

  // Each finds it in their own records; the league has it once.
  for (const { page, username } of [{ page: host.page, username: guest.username }, { page: guest.page, username: host.username }]) {
    await page.getByRole("link", { name: "Match report" }).click();
    await expect(page.getByText(`Live match against ${username}`)).toBeVisible();
    await expect(page.getByText("Played live · result checked")).toBeVisible();
  }
  await guest.page.goto(league);
  await expect(guest.page.getByText("1 of 2 matches played.")).toBeVisible();
  expect(errors).toEqual([]);
  await Promise.all([host, guest].map((m) => m.page.context().close()));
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
