import { expect, test } from "@playwright/test";

import { inTeam, joinTeam, kickOff, liveMatch, localDatabase, meet, openRoom, star, type Player } from "./helpers";

// A microphone that plays a beep, so that there is something to hear.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

/** Runs in the page: keeps every connection it makes in `window.peers`. */
function countPeers() {
  const all: RTCPeerConnection[] = ((window as unknown as { peers: RTCPeerConnection[] }).peers = []);
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(c?: RTCConfiguration) {
      super(c);
      all.push(this);
    }
  };
}

test("live: they talk to each other, but only when both want to", async ({ browser }) => {
  test.setTimeout(420_000);
  const errors: string[] = [], { host, guest, username } = await meet(browser, errors);
  for (const page of [host, guest]) await page.context().grantPermissions(["microphone"]);
  // (So that the test can listen.)
  await guest.addInitScript(countPeers);
  // (A very short match: they talk through all of it, and on into the next.)
  const db = localDatabase(), id = host.url().split("/").at(-1)!;
  const { data: room } = await db.from("live_rooms").select("fixture").eq("id", id).single();
  expect((await db.from("live_rooms").update({ fixture: { ...room!.fixture, minutes: 0.3 } }).eq("id", id)).error).toBeNull();
  await Promise.all([host.reload(), guest.reload()]);
  await expect(host.getByRole("listitem").filter({ hasText: username })).toContainText("Here", { timeout: 30_000 });
  const voice = (page: typeof host) => page.getByRole("group", { name: "Voice" });

  await host.getByRole("button", { name: "Switch voice on" }).click();
  await expect(voice(host)).toContainText(`Waiting for ${username}`);
  await expect(voice(guest)).toContainText("wants to talk to you");
  expect(await guest.evaluate(() => (window as unknown as { peers: unknown[] }).peers.length)).toBe(0);

  await guest.getByRole("button", { name: "Switch voice on" }).click();
  const can = voice(host).getByText("can hear each other").or(voice(host).getByText("don't allow a direct voice line"));
  await expect(can).toBeVisible({ timeout: 60_000 });
  // (Not every machine allows a direct line.)
  if (await voice(host).getByText("can hear each other").isVisible()) {
    const heard = () => guest.evaluate(async () => {
      let bytes = 0;
      for (const p of (window as unknown as { peers: RTCPeerConnection[] }).peers) if (p.connectionState === "connected") (await p.getStats()).forEach((r) => { if (r.type === "inbound-rtp") bytes += r.bytesReceived; });
      return bytes;
    });
    await expect.poll(heard, { timeout: 30_000 }).toBeGreaterThan(3000);
    await host.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(voice(guest)).toContainText("microphone is off");

    await kickOff(host, guest, username);
    const mic = (page: typeof host) => liveMatch(page).locator("[data-voice]");
    for (const page of [host, guest]) await expect(mic(page)).toHaveAttribute("data-voice", "on");
    await liveMatch(host).getByRole("button", { name: "Unmute" }).click();
    await expect(liveMatch(host).getByRole("button", { name: "Mute", exact: true })).toBeVisible();
    for (const page of [host, guest]) await page.getByRole("dialog", { name: "Full time" }).getByRole("button", { name: "Play again" }).click({ timeout: 180_000 });
    for (const page of [host, guest]) await expect(voice(page)).toContainText("can hear each other", { timeout: 30_000 });
    const before = await heard();
    await expect.poll(heard, { timeout: 30_000 }).toBeGreaterThan(before + 3000); // still the same line

    await host.getByRole("button", { name: "Switch voice off" }).click();
    await expect(voice(guest)).toContainText("Waiting for");
  }
  expect(errors).toEqual([]);
  await Promise.all([host.context().close(), guest.context().close()]);
});

test("voice: three friends in one team all hear each other, and one can go without cutting off the others", async ({ browser }) => {
  test.setTimeout(240_000);
  const errors: string[] = [], host = await star(browser, errors, "Hera", "ST", 9), ana = await star(browser, errors, "Ana", "CB", 4), bo = await star(browser, errors, "Bo", "CM", 8), all = [host, ana, bo];
  for (const p of all) {
    await p.page.context().grantPermissions(["microphone"]);
    await p.page.addInitScript(countPeers);
  }
  const link = await openRoom(host, "5v5");
  await host.page.reload();
  await joinTeam(ana, link, host);
  await joinTeam(bo, link, host);
  await expect(inTeam(ana.page, bo)).toContainText("Here", { timeout: 30_000 });

  const voice = (p: Player) => p.page.getByRole("group", { name: "Voice" }), hear = (p: Player) => voice(p).getByText("You and your friends can hear each other.");
  await ana.page.getByRole("button", { name: "Switch voice on" }).click();
  await expect(voice(ana)).toContainText("Waiting for your friends");
  for (const p of [host, bo]) {
    await expect(voice(p)).toContainText("A friend wants to talk to you.");
    await p.page.getByRole("button", { name: "Switch voice on" }).click();
  }
  await expect(hear(ana).or(voice(ana).getByText("don't allow a direct voice line"))).toBeVisible({ timeout: 60_000 });
  // (Not every machine allows a direct line.)
  if (await hear(ana).isVisible()) {
    /** From how many of the others sound comes in. */
    const sources = (p: Player) => p.page.evaluate(async () => {
      let n = 0;
      for (const c of (window as unknown as { peers: RTCPeerConnection[] }).peers) if (c.connectionState === "connected") (await c.getStats()).forEach((r) => { if (r.type === "inbound-rtp" && r.bytesReceived > 1000) n++; });
      return n;
    });
    for (const p of all) {
      await expect.poll(() => sources(p), { timeout: 30_000 }).toBe(2);
      await expect(hear(p)).toBeVisible();
    }
    await ana.page.goto("/career");
    for (const p of [host, bo]) {
      await expect.poll(() => sources(p), { timeout: 30_000 }).toBe(1);
      await expect(hear(p)).toBeVisible();
    }
    // Whoever comes back switches it on again, and is in the middle of it.
    await ana.page.goto(link);
    await ana.page.getByRole("button", { name: "Switch voice on" }).click();
    for (const p of all) await expect.poll(() => sources(p), { timeout: 60_000 }).toBe(2);
  }
  expect(errors).toEqual([]);
  await Promise.all(all.map((p) => p.page.context().close()));
});
