import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reloadIfOutdated } from "./outdated";

describe("a page from before the last deployment", () => {
  const reload = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00Z") });
    const box = new Map<string, string>();
    vi.stubGlobal("window", { location: { reload } });
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    reload.mockClear();
  });

  it("is loaded again, but never in circles", () => {
    expect(reloadIfOutdated(new UnrecognizedActionError("old"))).toBe(true);
    expect(reloadIfOutdated(new UnrecognizedActionError("still"))).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(61_000); // another deployment, some time later
    expect(reloadIfOutdated(new UnrecognizedActionError("old again"))).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("is not mixed up with other failures", () => {
    for (const e of [new Error("fetch failed"), null, "text"]) expect(reloadIfOutdated(e)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
