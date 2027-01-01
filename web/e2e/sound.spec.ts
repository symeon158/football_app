import { readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

import { signUp } from "./helpers";

test("sound: the recordings arrive after the first click, and the choice is kept", async ({ page }) => {
  test.setTimeout(240_000); // 3D, and GitHub's machines have no graphics card
  const errors: string[] = [], got = new Map<string, number>();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => void (new URL(r.url()).pathname.startsWith("/sounds/") && got.set(new URL(r.url()).pathname.split("/").at(-1)!, r.status())));
  await signUp(page);
  await page.goto("/matches/play?minutes=2");
  const match = page.getByRole("region", { name: "Match", exact: true }), start = match.getByRole("button", { name: "Kick off" });
  await expect(start).toBeEnabled({ timeout: 90_000 });
  expect(got.size, "nothing is loaded before the browser may play it").toBe(0);
  await start.click();
  const files = readdirSync("public/sounds").filter((f) => /\.(mp3|wav)$/.test(f));
  await expect.poll(() => [...got.keys()].sort()).toEqual(files.sort());
  expect([...got.values()].every((status) => status === 200)).toBe(true);

  await match.getByRole("button", { name: /^Sound: everything/ }).click();
  await match.getByRole("button", { name: /^Sound: without the crowd/ }).click();
  await expect(match.getByRole("button", { name: /^Sound: off/ })).toBeVisible();
  got.clear();
  await page.reload();
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  await expect(match.getByRole("button", { name: /^Sound: off/ })).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(got.size, "and nothing is loaded while it is off").toBe(0);
  expect(errors).toEqual([]);
});
