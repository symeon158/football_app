import { expect, test, type Page } from "@playwright/test";

import { answerDay, inTeam, manager, noHorizontalOverflow, openRoom, signUp, star } from "./helpers";

const people = (page: Page) => page.getByRole("list", { name: "Friends" }).filter({ visible: true });
const invitations = (page: Page) => page.getByRole("list", { name: "Invitations" });
const codeOf = async (page: Page) => {
  await page.goto("/friends");
  return (await page.getByLabel("Your code").innerText()).replace(/\s/g, "");
};
/** Two managers who are friends. */
async function friends(browser: Parameters<typeof manager>[0], errors: string[]) {
  const a = await manager(browser, errors), b = await manager(browser, errors);
  await b.page.goto("/friends");
  await b.page.getByLabel("Friend's code or manager name").fill(await codeOf(a.page));
  await b.page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(b.page.getByText(`You and ${a.username} are friends now.`)).toBeVisible();
  await expect(people(b.page)).toContainText(a.username);
  return [a, b] as const;
}

test("friends: by the link, for somebody without an account, and by name", async ({ browser }) => {
  const errors: string[] = [];
  const host = await manager(browser, errors), other = await manager(browser, errors), code = await codeOf(host.page);

  // The link leads through the sign-up form back to the friend.
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/friends/${code}`);
  await page.waitForURL(/\/login\?next=/);
  await page.getByRole("link", { name: "Create one" }).click();
  await page.waitForURL(/\/signup\?next=/);
  const name = `new_${Date.now().toString(36)}`;
  await page.fill("#username", name);
  await page.fill("#email", `${name}@example.test`);
  await page.fill("#password", "Kickoff2026");
  await page.click("button[type=submit]");
  await page.waitForURL(`**/friends/${code}`);
  await expect(page.getByText(`${host.username} wants to play with you.`)).toBeVisible({ timeout: 60_000 });
  await answerDay(page);
  await page.getByRole("button", { name: "Add as a friend" }).click();
  await page.waitForURL("**/friends");
  await expect(people(page)).toContainText(host.username);

  // By name it is a request. The other one hears of it on whatever page they are.
  await host.page.goto("/collection");
  await other.page.goto("/friends");
  await other.page.getByLabel("Friend's code or manager name").fill("nobody_at_all");
  await other.page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(other.page.getByText("There is no manager with this name.")).toBeVisible();
  await other.page.goto(`/managers/${host.username}`);
  await other.page.getByRole("button", { name: `Add ${host.username} as a friend` }).click();
  await expect(other.page.getByText("Friend request sent")).toBeVisible();
  await host.page.getByRole("link", { name: "Friends (1 waiting)" }).click({ timeout: 30_000 });
  await host.page.waitForURL("**/friends");
  await host.page.getByRole("button", { name: `Accept ${other.username}` }).click();
  await expect(people(host.page)).toContainText(other.username);
  await expect(people(host.page)).toContainText(name);
  await expect(host.page.getByRole("link", { name: "Friends", exact: true }).first()).toBeVisible();

  // Not friends any more, and the code is of no use to them.
  host.page.once("dialog", (d) => void d.accept());
  await host.page.getByRole("button", { name: `Remove ${other.username} from your friends` }).click();
  await expect(people(host.page)).not.toContainText(other.username);
  await other.page.goto(`/friends/${code}`);
  await expect(other.page.getByText("This link doesn't work any more")).toBeVisible();
  expect(errors).toEqual([]);
  await Promise.all([host.page, other.page, page].map((p) => p.context().close()));
});

test("friends: invited to a live match and into a league, on whatever page they are", async ({ browser }) => {
  const errors: string[] = [], [host, friend] = await friends(browser, errors);
  await friend.page.goto("/collection");

  await host.page.goto("/friends");
  await host.page.getByRole("link", { name: `Play ${friend.username} live` }).click();
  await host.page.waitForURL(/\/matches\/live\?friend=/);
  await host.page.getByText("3 v 3", { exact: true }).click();
  await host.page.getByRole("button", { name: `Invite ${friend.username}` }).click();
  await host.page.waitForURL(/\/matches\/live\/[0-9a-f-]{36}$/);
  await expect(invitations(friend.page)).toContainText(`${host.username} invites you to a live match (3 v 3, 6 minutes)`, { timeout: 30_000 });
  await invitations(friend.page).getByRole("link", { name: "Open" }).click();
  await friend.page.getByRole("button", { name: "Accept and play" }).click();
  await expect(host.page.getByRole("listitem").filter({ hasText: friend.username })).toContainText("Here", { timeout: 30_000 });
  await expect(invitations(friend.page)).toHaveCount(0);

  await friend.page.goto("/stadium");
  await host.page.goto("/leagues");
  await host.page.fill("#league-name", "Old friends");
  await host.page.getByRole("button", { name: "Create league" }).click();
  await host.page.waitForURL(/\/leagues\/[0-9a-f-]{36}$/);
  await host.page.getByRole("button", { name: `Invite ${friend.username}` }).click();
  await expect(host.page.getByRole("button", { name: `${friend.username} is invited` })).toBeVisible();
  await expect(invitations(friend.page)).toContainText(`${host.username} invites you to the league Old friends.`, { timeout: 30_000 });
  await invitations(friend.page).getByRole("button", { name: "Join" }).click();
  await friend.page.waitForURL(host.page.url());
  await expect(friend.page.getByRole("region", { name: "Members" })).toContainText(friend.username);
  await expect(invitations(friend.page)).toHaveCount(0);
  expect(errors).toEqual([]);
  await Promise.all([host, friend].map((m) => m.page.context().close()));
});

test("friends: invited into a career room, if they have a player", async ({ browser }) => {
  const errors: string[] = [], host = await star(browser, errors, "Nine", "ST", 9), friend = await star(browser, errors, "Ten", "CAM", 10), late = await manager(browser, errors);
  const code = await codeOf(host.page);
  for (const { page } of [friend, late]) {
    await page.goto(`/friends/${code}`);
    await page.getByRole("button", { name: "Add as a friend" }).click();
    await page.waitForURL("**/friends");
  }
  await friend.page.goto("/collection");
  await host.page.setViewportSize({ width: 390, height: 844 });
  await openRoom(host, "5v5");
  await host.page.getByRole("button", { name: `Invite ${late.username}` }).click();
  await expect(host.page.getByText("They need a career player first.")).toBeVisible();
  await host.page.getByRole("button", { name: `Invite ${friend.username}` }).click();
  await expect(host.page.getByRole("button", { name: `${friend.username} is invited` })).toBeVisible();
  expect(await noHorizontalOverflow(host.page)).toBeLessThanOrEqual(0);

  await expect(invitations(friend.page)).toContainText(`${host.username} wants you in the same team (5 v 5, `, { timeout: 30_000 });
  await invitations(friend.page).getByRole("link", { name: "Open" }).click();
  await friend.page.getByRole("button", { name: "Join the team" }).click();
  await expect(inTeam(host.page, friend)).toContainText("Here", { timeout: 30_000 });
  await expect(host.page.getByRole("button", { name: `${friend.username} is invited` })).toHaveCount(0);
  expect(errors).toEqual([]);
  await Promise.all([host, friend, late].map((m) => m.page.context().close()));
});

test("league chat: the members talk without a match, and hear of it elsewhere", async ({ browser, page }) => {
  const errors: string[] = [], owner = await manager(browser, errors), member = await manager(browser, errors);
  await owner.page.goto("/leagues");
  await owner.page.fill("#league-name", "Talkers");
  await owner.page.getByRole("button", { name: "Create league" }).click();
  await owner.page.waitForURL(/\/leagues\/[0-9a-f-]{36}$/);
  const league = owner.page.url(), chat = (p: Page) => p.getByRole("log", { name: "Messages" }).filter({ visible: true });
  const say = async (p: Page, text: string) => {
    await p.getByRole("textbox", { name: "Message to the league" }).fill(text);
    await p.keyboard.press("Enter");
    await expect(chat(p)).toContainText(text);
  };
  await expect(chat(owner.page)).toContainText("Nobody has written yet.");
  await say(owner.page, "Who is up for a match tonight?");

  await member.page.goto("/leagues");
  await member.page.fill("#league-code", league.split("/").at(-1)!);
  await member.page.getByRole("button", { name: "Join", exact: true }).click();
  await member.page.waitForURL(league);
  await expect(chat(member.page)).toContainText("Who is up for a match tonight?");
  // It comes by itself, and soon: over the channel, not when the page looks the next time.
  await expect(async () => {
    const text = `ping ${Date.now()}`;
    await say(member.page, text);
    await expect(chat(owner.page)).toContainText(text, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await say(owner.page, "<b>Nine</b> o'clock?");
  await expect(chat(member.page)).toContainText("<b>Nine</b> o'clock?", { timeout: 15_000 });

  // Elsewhere in the game there is a number, until it is read.
  await member.page.getByRole("link", { name: "Home Ground" }).or(member.page.getByRole("link", { name: "Dashboard" })).or(member.page.getByRole("link", { name: "Home" })).first().click();
  await expect(chat(member.page)).toHaveCount(0);
  await say(owner.page, "Bring a friend");
  await member.page.goto("/leagues");
  const entry = member.page.getByRole("link", { name: /Talkers/ });
  await expect(entry).toContainText("1 new message");
  await entry.click();
  await expect(chat(member.page)).toContainText("Bring a friend");
  await expect(chat(member.page), "the page opens at the chat").toBeInViewport({ ratio: 0.5 });
  await expect.poll(async () => {
    await member.page.goto("/leagues");
    return entry.innerText();
  }, { timeout: 30_000 }).not.toContain("new message");

  // The owner keeps order; a member deletes only what they wrote.
  await member.page.goto(league);
  await expect(member.page.getByRole("button", { name: /^Delete the message "ping/ }).first()).toBeAttached();
  await expect(member.page.getByRole("button", { name: 'Delete the message "Bring a friend"' })).toHaveCount(0);
  owner.page.on("dialog", (d) => void d.accept());
  await owner.page.getByRole("button", { name: 'Delete the message "Bring a friend"' }).click();
  await expect(chat(owner.page)).not.toContainText("Bring a friend");
  await expect(chat(member.page)).not.toContainText("Bring a friend", { timeout: 15_000 });

  // Nobody else gets in.
  await signUp(page);
  await page.goto(league);
  await expect(page.getByText("Talkers")).toHaveCount(0);
  expect(errors).toEqual([]);
  await Promise.all([owner, member].map((m) => m.page.context().close()));
});
