import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { patiently, PAUSES } from "./patiently";

const no = { ok: false as const, message: "Something went wrong.", retry: true };
const yes = { ok: true as const, minute: 12 };

describe("asking the server patiently", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("asks again when the answer was refused for now or the connection was lost, until it works", async () => {
    const ask = vi.fn<() => Promise<typeof yes | typeof no>>().mockResolvedValueOnce(no).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(yes);
    const waiting = vi.fn(), answer = patiently(ask, waiting);
    await vi.advanceTimersByTimeAsync(PAUSES[0] + PAUSES[1]);
    expect(await answer).toBe(yes);
    expect(ask).toHaveBeenCalledTimes(3);
    expect(waiting).toHaveBeenCalledTimes(2);
  });

  it("takes a clear no for an answer", async () => {
    const ask = vi.fn(async () => ({ ok: false as const, message: "Please sign in again." }));
    expect(await patiently(ask)).toMatchObject({ message: "Please sign in again." });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("gives up after a while, so that the user can decide", async () => {
    const ask = vi.fn(async () => no), answer = patiently(ask);
    await vi.runAllTimersAsync();
    expect(await answer).toBe(no);
    expect(ask).toHaveBeenCalledTimes(PAUSES.length + 1);
  });
});
