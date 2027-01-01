import { existsSync, readFileSync, statSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CROWD_ROUND, keepSoundMode, keptSoundMode, MatchSound, SOUND_FILES } from "./sound";

/** A browser's audio, as far as the match uses it: it notes what is started, and how loud. */
type Param = { value: number; setTargetAtTime: (v: number) => void };
const param = (value = 1): Param => ({ value, setTargetAtTime(v) { this.value = v; } });
type Started = { file: string; loop: boolean; level: () => number };
let played: Started[], contexts: FakeContext[], asked: string[], missing: string[], page: EventTarget & { hidden: boolean };
class FakeContext {
  currentTime = 0;
  state = "running";
  destination = {};
  constructor() { contexts.push(this); }
  resume = async () => void (this.state = "running");
  suspend = async () => void (this.state = "suspended");
  close = async () => void (this.state = "closed");
  createGain() { const g = { gain: param(), to: null as unknown, connect(n: unknown) { g.to = n; return n; } }; return g; }
  createBufferSource() {
    const src = { buffer: null as unknown, loop: false, playbackRate: param(), to: null as null | { gain: Param }, connect: (n: { gain: Param }) => (src.to = n), start: () => played.push({ file: src.buffer as string, loop: src.loop, level: () => src.to!.gain.value }) };
    return src;
  }
  decodeAudioData = async (b: unknown) => b;
}
const settled = () => new Promise((r) => setTimeout(r, 0));
const files = () => played.filter((p) => !p.loop).map((p) => p.file);
const crowd = () => played.find((p) => p.loop);

beforeEach(() => {
  [played, contexts, asked, missing] = [[], [], [], []];
  page = Object.assign(new EventTarget(), { hidden: false });
  const box = new Map<string, string>();
  vi.stubGlobal("window", { AudioContext: FakeContext });
  vi.stubGlobal("document", page);
  vi.stubGlobal("localStorage", { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) });
  vi.stubGlobal("fetch", async (url: string) => {
    const file = url.match(/^\/sounds\/([^?]+)\?v=\d+$/)![1];
    asked.push(file);
    return { ok: !missing.includes(file), arrayBuffer: async () => file };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the sound of a match", () => {
  it("has all its files, small ones, and a licence for each recording", () => {
    const licence = readFileSync("public/sounds/LICENSE.txt", "utf8"), recipe = readFileSync("scripts/sounds/make.mjs", "utf8");
    const sizes = Object.values(SOUND_FILES).map((f) => (expect(existsSync(`public/sounds/${f}`), f).toBe(true), statSync(`public/sounds/${f}`).size));
    expect(sizes.reduce((a, b) => a + b)).toBeLessThan(750_000);
    const used = new Set([...recipe.matchAll(/(?:cut\(|knock\("[a-z0-9-]+", )(\d{5,6})/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(10);
    for (const id of used) expect(licence).toContain(`freesound.org/s/${id}/`);
  });

  it("loads once it may, and plays the crowd in a ring", async () => {
    const s = new MatchSound();
    s.play("kick"); // before the first click: nothing, and no trouble
    expect(contexts).toHaveLength(0);
    s.start();
    s.start();
    await settled();
    expect(contexts).toHaveLength(1);
    expect(asked.toSorted()).toEqual(Object.values(SOUND_FILES).toSorted());
    expect(crowd()?.file).toBe("crowd.mp3");
    expect(crowd()!.level()).toBeGreaterThan(0);
    // The ring has to fit into the file (80 kbit/s; a second more than one round).
    expect((statSync("public/sounds/crowd.mp3").size * 8) / 80_000).toBeGreaterThan(CROWD_ROUND + 0.9);
  });

  it("never plays the same kick twice in a row, and not a hail of them", async () => {
    const s = new MatchSound();
    s.start();
    await settled();
    for (let i = 0; i < 40; i++) {
      s.play("kick");
      s.play("kick"); // at the same moment: one
      contexts[0].currentTime += 0.5;
    }
    expect(files()).toHaveLength(40);
    files().forEach((f, i, all) => expect(f).not.toBe(all[i - 1]));
    expect(new Set(files()).size).toBe(4);
  });

  it("without the crowd there is only the game, and off is off", async () => {
    const s = new MatchSound();
    s.start();
    await settled();
    s.setMode("calm");
    for (const cue of ["roar", "groan", "net", "save", "whistle"] as const) s.play(cue);
    expect(files()).toEqual(["net.wav", "glove.wav", "whistle.mp3"]);
    expect(crowd()!.level()).toBe(0);
    s.setMode("off");
    contexts[0].currentTime = 60;
    s.play("whistle");
    expect(files()).toHaveLength(3);
    s.setMode("all");
    s.play("save");
    expect(files().slice(3)).toEqual(["glove.wav", "applause.mp3"]);
    expect(crowd()!.level()).toBeGreaterThan(0);
  });

  it("goes on with the next tap when the browser has stopped it", async () => {
    const s = new MatchSound();
    s.start();
    await settled();
    contexts[0].state = "interrupted"; // a phone call
    s.play("whistle");
    expect(files()).toEqual([]);
    s.start();
    s.play("whistle");
    expect(contexts).toHaveLength(1);
    expect(files()).toEqual(["whistle.mp3"]);
  });

  it("loads nothing while it is off", async () => {
    const s = new MatchSound("off");
    s.start();
    await settled();
    expect(asked).toEqual([]);
    s.setMode("all"); // a click on the button
    await settled();
    expect(asked).toHaveLength(Object.keys(SOUND_FILES).length);
  });

  it("goes on without a file that did not arrive", async () => {
    missing = ["crowd.mp3", "whistle.mp3"];
    const s = new MatchSound();
    s.start();
    await settled();
    s.play("whistle");
    s.play("net");
    expect(crowd()).toBeUndefined();
    expect(files()).toEqual(["net.wav"]);
  });

  it("is silent while another tab is in front, and after the match", async () => {
    const s = new MatchSound();
    s.start();
    await settled();
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(contexts[0].state).toBe("suspended");
    page.hidden = false;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(contexts[0].state).toBe("running");
    s.stop();
    s.play("kick");
    expect(contexts[0].state).toBe("closed");
    expect(files()).toEqual([]);
  });

  it("remembers the choice on this device", () => {
    expect(keptSoundMode()).toBe("all");
    keepSoundMode("calm");
    expect(keptSoundMode()).toBe("calm");
    vi.stubGlobal("localStorage", new Proxy({}, { get: () => { throw new Error("denied"); } }));
    expect(keptSoundMode()).toBe("all");
    expect(() => keepSoundMode("off")).not.toThrow();
  });
});
