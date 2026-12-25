import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { A, pack, Tape } from "@/lib/play/controls";
import { PLAY_VERSION } from "@/lib/play/record";

import { forget, keep, kept } from "./kept";

/** As in the browser: the entries are the object's own keys, its methods are not. */
function storage() {
  const box: Record<string, string> = {};
  const methods = {
    getItem: (k: string) => box[k] ?? null,
    setItem: (k: string, v: string) => void (box[k] = v),
    removeItem: (k: string) => void delete box[k],
  };
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(box, name, { value, enumerable: false });
  return box;
}
const tape = () => {
  const t = new Tape();
  for (let i = 0; i < 100; i++) t.record(i, i > 40 ? pack(1, 0, A) : pack(0, 0, 0));
  return t;
};

describe("a match kept in the browser", () => {
  let box: Record<string, string>;
  beforeEach(() => vi.stubGlobal("localStorage", (box = storage())));
  afterEach(() => vi.unstubAllGlobals());

  it("goes on where it was, until it is settled", () => {
    expect(kept("a")).toEqual({ tape: null, updated: false });
    keep("a", tape());
    expect(kept("a").tape?.toString()).toBe(tape().toString());
    expect(kept("b").tape).toBeNull();
    forget("a");
    expect(kept("a").tape).toBeNull();
  });

  it("starts again when it was begun with another version of the game", () => {
    keep("a", tape());
    box["fl-match-a"] = box["fl-match-a"].replace(PLAY_VERSION, "play-00000000");
    expect(kept("a")).toEqual({ tape: null, updated: true });
  });

  it("does not stumble over nonsense, and throws old matches away", () => {
    box["fl-match-a"] = "{";
    expect(kept("a")).toEqual({ tape: null, updated: false });
    keep("b", tape());
    box["fl-match-c"] = JSON.stringify({ version: PLAY_VERSION, tape: tape().toString(), at: Date.now() - 4 * 86_400_000 });
    box["something-else"] = "stays";
    expect(kept("c").tape).toBeNull();
    expect(Object.keys(box).sort()).toEqual(["fl-match-b", "something-else"]);
  });

  it("does without where nothing can be kept", () => {
    vi.stubGlobal("localStorage", new Proxy({}, { get: () => { throw new Error("denied"); }, ownKeys: () => { throw new Error("denied"); } }));
    expect(() => keep("a", tape())).not.toThrow();
    expect(() => forget("a")).not.toThrow();
    expect(kept("a")).toEqual({ tape: null, updated: false });
  });
});
