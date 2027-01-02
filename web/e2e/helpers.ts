import { readFileSync } from "node:fs";

import { expect, type Browser, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { A, IDLE, pack, Tape } from "../src/lib/play/controls";

let counter = 0;

/** Today's question, which comes up at the first visit of the day. */
export const dayQuestion = (page: Page) => page.getByRole("dialog", { name: "How long will you play today?" });
export async function answerDay(page: Page, answer = "No limit") {
  await dayQuestion(page).getByRole("button", { name: answer, exact: true }).click();
  await expect(dayQuestion(page)).toBeHidden();
}

/** Creates a fresh manager through the real sign-up form and lands on the dashboard. */
export async function signUp(page: Page, prefix = "e2e", playsToday = "No limit") {
  const id = `${Date.now().toString(36)}${counter++}`;
  const username = `${prefix}_${id}`.slice(0, 20);
  const password = "Kickoff2026";
  await page.goto("/signup");
  await page.fill("#username", username);
  await page.fill("#email", `${username}@example.test`);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
  await page.waitForURL("**/dashboard");
  // The first sign-up after a server start can be slow (cold connections); later ones take ~2 s.
  await expect(page.getByText("Latest player cards")).toBeVisible({ timeout: 60_000 });
  await answerDay(page, playsToday);
  return { username, password };
}

/** The exact coin balance from the top bar (below 10,000 it isn't abbreviated). */
export async function coinBalance(page: Page) {
  const text = await page.locator('header [class*="border-gold/30"]').first().textContent();
  return Number((text ?? "").replace(/[^\d]/g, ""));
}

export async function noHorizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** On the kick-off form: the team plays by itself and is managed from the touchline (otherwise the user moves the players). */
export const manageTheTeam = (page: Page) => page.click("label:has(input[value=manage])");

/**
 * Plays a match that was kicked off by hand to its end without waiting for it: the browser finds
 * somebody else's tape of it (A pressed about once a second), and the kick-off is moved into the
 * past, because the server knows how long a match takes. Leaves the page on the Match Centre.
 */
export async function playOnFast(page: Page, matchId: string) {
  await page.goto("/matches");
  const tape = new Tape();
  for (let t = 0; t < 60_000; t++) tape.record(t, t % 60 < 2 ? pack(0, 0, A) : IDLE);
  await page.evaluate(([key, text]) => {
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? "{}"), tape: text }));
  }, [`fl-match-${matchId}`, tape.toString()]);

  const { error } = await localDatabase().from("matches").update({ created_at: new Date(Date.now() - 3_600_000).toISOString() }).eq("id", matchId);
  if (error) throw new Error(`could not move the kick-off: ${error.message}`);
}

/** The local database, with all rights. */
export function localDatabase() {
  const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!/^http:\/\/(localhost|127\.0\.0\.1):/.test(url)) throw new Error("this test changes the database: only the local one");
  return createClient(url, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
}

/** Plays one match from the Match Centre and skips to the result. */
export async function playMatch(page: Page, opts: { tactic?: string; difficulty?: string } = {}) {
  await page.goto("/matches");
  await classicView(page);
  await expect(page.getByText("Season record")).toBeVisible();
  if (opts.tactic) await page.click(`label:has(input[value=${opts.tactic}])`);
  if (opts.difficulty) await page.click(`label:has(input[value=${opts.difficulty}])`);
  await manageTheTeam(page);
  await page.getByRole("button", { name: "Kick off" }).click();
  await page.waitForURL(/\/matches\/[0-9a-f-]{36}/);
  await playKeyMoments(page);
  await skipToResult(page);
  await expect(page.getByText("Match stats")).toBeVisible();
}

const momentLabel = async (page: Page) => {
  const pad = page.locator("[data-moment]");
  if (await pad.count()) return `pad ${await pad.getAttribute("data-moment")}`; // a chance or penalty, played with buttons
  const dialog = page.getByRole("dialog");
  if (!(await dialog.count())) return "";
  return (await dialog.innerText()).slice(0, 120); // pre-match screen or "Key moment · 63' …"
};

/**
 * Plays an interactive match through every key moment until full time: chances and penalties
 * with the A button on the keyboard (shoot), other moments with the first option.
 */
export async function playKeyMoments(page: Page) {
  const dialog = page.getByRole("dialog");
  const pad = page.locator("[data-moment]");
  const skip = page.getByRole("button", { name: /Skip to result|Watch replay/ }); // full time reached
  const next = page.getByRole("button", { name: "Next moment" });
  for (let i = 0; i < 20; i++) {
    // Matchday games: play at 3× speed once the match is under way.
    const faster = page.getByRole("button", { name: "Speed 1×, change speed" });
    if (await faster.isVisible()) await faster.click().catch(() => {});
    await expect(dialog.or(pad).or(skip).or(next).first()).toBeVisible({ timeout: 180_000 }); // goals play out in full (slow in software rendering)
    if (await skip.isVisible()) return;
    if (await pad.isVisible()) {
      const label = await momentLabel(page);
      await page.keyboard.press("a"); // A: shoot (or take the penalty)
      await expect.poll(() => momentLabel(page).catch(() => ""), { timeout: 60_000 }).not.toBe(label);
      continue;
    }
    if (await dialog.isVisible()) {
      const label = await momentLabel(page);
      if (!label) continue; // it closed just now (e.g. the match moved on): look again
      await dialog.getByRole("button").first().click();
      // Wait until this moment is resolved (the next one, or full time, replaces it).
      await expect.poll(() => momentLabel(page).catch(() => ""), { timeout: 60_000 }).not.toBe(label);
      continue;
    }
    await next.click().catch(() => {}); // the clock may reach the moment by itself first
  }
  throw new Error("the match never reached full time");
}

/** Ends the full-time replay (it may already have finished on its own). */
export async function skipToResult(page: Page) {
  const skip = page.getByRole("button", { name: "Skip to result" });
  if (await skip.isVisible()) await skip.click().catch(() => {});
  await expect(page.getByRole("button", { name: "Watch replay" })).toBeVisible();
}

/** Switches matches to the lighter classic (2D) view for this browser (faster for multi-match tests). */
export async function classicView(page: Page) {
  await page.evaluate(() => localStorage.setItem("fl-match-view", "2d"));
}

/** A manager on a device of their own. (Small: what counts here is the match, not the picture.) */
export async function manager(browser: Browser, errors: string[]) {
  const page = await (await browser.newContext({ viewport: { width: 640, height: 480 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  return { page, ...(await signUp(page)) };
}

/** Two managers who have met in a waiting room. */
export async function meet(browser: Browser, errors: string[], format = "11 v 11") {
  const { page: host, username: hostName } = await manager(browser, errors), { page: guest, username } = await manager(browser, errors);

  await host.goto("/matches/live");
  await host.getByText("3 min", { exact: true }).click();
  await host.getByText(format, { exact: true }).click();
  await host.getByRole("button", { name: "Invite a friend" }).click();
  await host.waitForURL(/\/matches\/live\/[0-9a-f-]{36}$/);
  await expect(host.getByText("Keep this page open.")).toBeVisible();

  await guest.goto(host.url());
  await expect(guest.getByText(`${format}, 3 minutes`)).toBeVisible();
  await guest.getByRole("button", { name: "Accept and play" }).click();
  // The host's page notices by itself.
  await expect(host.getByRole("listitem").filter({ hasText: username })).toContainText("Here", { timeout: 30_000 });
  return { host, guest, hostName, username };
}

export const liveMatch = (page: Page) => page.getByRole("region", { name: "Match" });

export async function kickOff(host: Page, guest: Page, username: string) {
  await guest.getByRole("button", { name: "I'm ready" }).click();
  await expect(host.getByText(`${username} is ready!`)).toBeVisible();
  await host.getByRole("button", { name: "I'm ready" }).click();
  await expect(liveMatch(host)).toHaveAttribute("data-side", "home", { timeout: 60_000 });
  await expect(liveMatch(guest)).toHaveAttribute("data-side", "away", { timeout: 60_000 });
  await expect(liveMatch(host)).toHaveAttribute("data-state", "play", { timeout: 150_000 });
}

/** So many minutes of today have been played; or the day is over, and the next one has begun. */
export async function havePlayed(username: string, minutes: number, day: "today" | "yesterday" = "today") {
  const db = localDatabase(), { data: profile } = await db.from("profiles").select("id").eq("username", username).single();
  const { error } = await db.from("play_times").update({ used: Math.round(minutes * 60), ...(day === "yesterday" && { ends_at: new Date(Date.now() - 1000).toISOString() }) }).eq("user_id", profile!.id);
  if (error) throw new Error(`could not change the play time: ${error.message}`);
}

/** A manager with a career player. (Making one by hand is what the career test does.) */
export async function star(browser: Browser, errors: string[], name: string, position: string, number: number) {
  const m = await manager(browser, errors), db = localDatabase(), { data: profile } = await db.from("profiles").select("id").eq("username", m.username).single();
  const { error } = await db.from("career_players").insert({
    user_id: profile!.id, name, shirt_number: number, position, foot: "right", style: "engine", head: number % 16, height: 180, build: 2, boots: 3,
    pace: 62, shooting: 56, passing: 62, dribbling: 58, defending: 60, physicality: 62,
  });
  expect(error).toBeNull();
  return { ...m, id: profile!.id as string, name };
}
export type Player = Awaited<ReturnType<typeof star>>;
/** Their line in the room. */
export const inTeam = (page: Page, who: Player) => page.getByRole("list", { name: "The team" }).getByRole("listitem").filter({ hasText: who.username });

/** A room for a match with friends; its link. */
export async function openRoom(host: Player, format: string) {
  await host.page.goto("/career");
  await host.page.getByRole("link", { name: /^Play with friends/ }).click();
  await host.page.waitForURL("**/career/friends");
  await host.page.click(`label:visible:has(input[name=format][value='${format}'])`);
  await host.page.click("label:visible:has(input[name=minutes][value='3'])");
  await host.page.getByRole("button", { name: "Invite friends" }).click();
  await host.page.waitForURL(/\/career\/friends\/[0-9a-f-]{36}$/);
  return host.page.url();
}
/** By the link, or with the code of the room. */
export async function joinTeam(guest: Player, link: string, host: Player, code?: string) {
  if (code) {
    await guest.page.goto("/career/friends");
    await guest.page.getByRole("textbox", { name: "Code" }).fill(code);
    await guest.page.getByRole("button", { name: "Go", exact: true }).click();
    await guest.page.waitForURL(link);
  } else await guest.page.goto(link);
  await expect(guest.page.getByRole("heading", { name: `${host.username} wants you in the team` })).toBeVisible();
  await guest.page.getByRole("button", { name: "Join the team" }).click();
  await expect(inTeam(host.page, guest)).toContainText("Here", { timeout: 30_000 });
  await expect(inTeam(host.page, guest)).toContainText(guest.name);
}
