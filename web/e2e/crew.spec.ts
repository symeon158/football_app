import { expect, test, type Page } from "@playwright/test";

import { coinBalance, inTeam as row, joinTeam as join, liveMatch as match, localDatabase, openRoom, star } from "./helpers";

type Measured = { apart: boolean; turn: number; run: number; away: number[] };

const measured = async (page: Page) => JSON.parse((await match(page).getAttribute("data-measured")) ?? "null") as Measured | null;
const turn = async (page: Page) => (await measured(page).catch(() => null))?.turn ?? 0;
/** All of them have played on together for a while, and it is still the same match. */
async function playOn(pages: Page[], steps = 150) {
  const from = Math.max(...(await Promise.all(pages.map(turn))));
  await expect.poll(async () => Math.min(...(await Promise.all(pages.map(turn)))), { timeout: 90_000 }).toBeGreaterThan(from + steps);
  for (const page of pages) expect((await measured(page))!.apart).toBe(false);
}

test("friends: three of them play in one team to full time, and each gets it in their own career", async ({ browser }) => {
  test.setTimeout(480_000); // three matches in 3D at once
  const errors: string[] = [], db = localDatabase();
  const host = await star(browser, errors, "Hera", "ST", 9), ana = await star(browser, errors, "Ana", "CB", 4), bo = await star(browser, errors, "Bo", "CM", 9);
  const link = await openRoom(host, "5v5"), crew = link.split("/").at(-1)!, kick = host.page.getByRole("button", { name: /^Kick off/ });
  await expect(kick).toBeDisabled();
  await join(ana, link, host);
  // One has the link, the other was told the code.
  await bo.page.goto("/career/friends");
  await bo.page.getByRole("textbox", { name: "Code" }).fill("000000");
  await bo.page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(bo.page.getByText("There is no open room with this code.", { exact: false })).toBeVisible();
  await join(bo, link, host, (await host.page.getByLabel("Code of this room").innerText()).toLowerCase());
  await expect(row(ana.page, bo)).toContainText("Here", { timeout: 30_000 });

  await ana.page.getByRole("button", { name: "Good luck!" }).click();
  for (const p of [host, bo]) await expect(p.page.getByRole("list", { name: "Messages" })).toContainText(`${ana.username}: Good luck!`);
  await ana.page.getByRole("button", { name: "I'm ready" }).click();
  await expect(host.page.getByText(`Waiting until ${bo.username} is ready.`)).toBeVisible();
  await expect(kick).toBeDisabled();
  await bo.page.getByRole("button", { name: "I'm ready" }).click();

  // (A very short match: it is made shorter on its way from the server to the host, and in the database for all the others.)
  await host.page.route(link, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch(), text = await response.text();
    const { data } = await db.from("crew_matches").select("id, fixture").eq("crew_id", crew).maybeSingle();
    if (data) await db.from("crew_matches").update({ fixture: { ...data.fixture, minutes: 0.3 } }).eq("id", data.id);
    await route.fulfill({ response, body: text.replace(/"minutes":3\b/, '"minutes":0.3') });
  });
  const before = await Promise.all([host, ana, bo].map((p) => coinBalance(p.page)));
  await host.page.getByRole("button", { name: "Kick off with 2 friends" }).click();
  for (const [seat, p] of [host, ana, bo].entries()) await expect(match(p.page)).toHaveAttribute("data-seat", String(seat), { timeout: 60_000 });
  await host.page.unroute(link);
  await expect(match(host.page)).toHaveAttribute("data-state", "play", { timeout: 200_000 });

  // Everybody moves their own player.
  await ana.page.keyboard.down("ArrowRight");
  await bo.page.keyboard.down("ArrowLeft");
  await expect(async () => {
    const [a, b] = await Promise.all([measured(ana.page), measured(bo.page)]);
    expect(a?.run).toBeGreaterThan(2);
    expect(b?.run).toBeLessThan(-2);
  }).toPass({ timeout: 90_000, intervals: [250] });

  for (const p of [host, ana, bo]) {
    const panel = p.page.getByRole("dialog", { name: "Full time" });
    await expect(panel.getByText(/^\+\d+ career XP$/)).toBeVisible({ timeout: 240_000 });
    await expect(panel.getByRole("list", { name: "Marks" }).getByRole("listitem")).toHaveCount(3);
    await expect(panel.getByRole("listitem").filter({ hasText: p.name }).first()).toContainText("you");
  }
  const { data: rows } = await db.from("matches").select("user_id, home_score, away_score, reward_coins, career_matches(rating, xp)").like("idempotency_key", "crew-%").in("user_id", [host.id, ana.id, bo.id]);
  expect(rows).toHaveLength(3);
  expect(new Set(rows!.map((r) => `${r.home_score}-${r.away_score}`)).size).toBe(1);
  expect(Math.min(...rows!.map((r) => r.reward_coins))).toBeGreaterThan(0);
  await expect.poll(async () => (await Promise.all([host, ana, bo].map((p) => coinBalance(p.page)))).every((c, i) => c > before[i])).toBe(true);

  // A guest finds it in their own records, although it was not their team; and they can play again.
  await ana.page.getByRole("link", { name: "Match report" }).click();
  await expect(ana.page.getByRole("link", { name: "Career match of Ana" })).toBeVisible({ timeout: 30_000 });
  await host.page.getByRole("button", { name: "Play again" }).click();
  await bo.page.getByRole("button", { name: "Play again" }).click();
  await expect(row(host.page, bo)).toContainText("Here", { timeout: 30_000 });
  expect(errors).toEqual([]);
  await Promise.all([host, ana, bo].map((p) => p.page.context().close()));
});

test("friends: who leaves is played by the computer until they are back, a lost page comes back, and without the host it is over", async ({ browser }) => {
  test.setTimeout(480_000);
  const errors: string[] = [], host = await star(browser, errors, "Hera", "ST", 9), ana = await star(browser, errors, "Ana", "CB", 4);
  const link = await openRoom(host, "3v3");
  await join(ana, link, host);
  // 3 v 3 has room for two.
  const late = await star(browser, errors, "Late", "ST", 8);
  await late.page.goto(link);
  await expect(late.page.getByText("This team is full already.", { exact: false })).toBeVisible();
  await late.page.context().close();

  await ana.page.getByRole("button", { name: "I'm ready" }).click();
  await host.page.getByRole("button", { name: `Kick off with ${ana.username}` }).click();
  await expect(match(host.page)).toHaveAttribute("data-state", "play", { timeout: 200_000 });
  await playOn([host.page, ana.page]);

  // A break: the match goes on.
  await ana.page.keyboard.press("p");
  await expect(ana.page.getByRole("dialog", { name: "Taking a break" })).toBeVisible();
  await expect(host.page.getByText(`${ana.username} is away: the computer plays for them.`)).toBeVisible({ timeout: 30_000 });
  await playOn([host.page, ana.page], 60);
  await ana.page.getByRole("button", { name: "I'm back" }).click();
  await expect(host.page.getByText(`${ana.username} is away`, { exact: false })).toBeHidden({ timeout: 30_000 });

  // They leave, and come back.
  ana.page.once("dialog", (d) => void d.accept());
  await ana.page.getByRole("button", { name: "Leave the match" }).click();
  await expect(ana.page.getByText("The match is still on, and the computer plays for you.")).toBeVisible({ timeout: 30_000 });
  await expect(host.page.getByText(`${ana.username} is away`, { exact: false })).toBeVisible({ timeout: 30_000 });
  await playOn([host.page], 60);
  await ana.page.getByRole("button", { name: "Go back into the match" }).click();
  await playOn([host.page, ana.page]);

  // Each of them loads the page again and comes back to where the match was.
  for (const [goes, stays] of [[ana.page, host.page], [host.page, ana.page]]) {
    const before = await turn(stays);
    await goes.reload();
    await expect.poll(() => turn(goes), { timeout: 120_000 }).toBeGreaterThanOrEqual(before - 5);
    await playOn([host.page, ana.page]);
  }

  // The host pauses: everybody waits, and knows why.
  await host.page.keyboard.press("p");
  await expect(ana.page.getByText(`${host.username} has paused the match.`)).toBeVisible({ timeout: 30_000 });
  await host.page.getByRole("button", { name: "Go on" }).click();
  await playOn([host.page, ana.page], 60);

  // Without the host there is no match.
  host.page.once("dialog", (d) => void d.accept());
  await host.page.getByRole("button", { name: "Leave the match" }).click();
  await expect(ana.page.getByText(`${host.username} has left.`, { exact: false })).toBeVisible({ timeout: 30_000 });
  await ana.page.getByRole("button", { name: "Back to the room" }).click();
  await expect(row(host.page, ana)).toContainText("Here", { timeout: 30_000 });

  // The host gives the place to somebody else.
  await host.page.getByRole("button", { name: `Send ${ana.username} away` }).click();
  await expect(ana.page.getByText(`${host.username} has given your place in the team to somebody else.`)).toBeVisible({ timeout: 30_000 });
  await expect(row(host.page, ana)).toHaveCount(0);
  expect(errors).toEqual([]);
  await Promise.all([host, ana].map((p) => p.page.context().close()));
});
