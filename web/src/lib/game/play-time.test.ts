import { describe, expect, it } from "vitest";

import { choicesFor, inWords, secondsLeft, warning, type PlayTime } from "./play-time";

const day: PlayTime = { chosen: true, minutes: 30, used: 0, more: true, code: false, max: null };

describe("the time for today", () => {
  it("offers what may be chosen: with a parent's code never more than the maximum", () => {
    expect(choicesFor(null)).toEqual([30, 60, 120, null]);
    expect(choicesFor(15)).toEqual([15]);
    expect(choicesFor(45)).toEqual([30, 45]);
    expect(choicesFor(60)).toEqual([30, 60]);
    expect(choicesFor(240)).toEqual([30, 60, 120, 240]);
  });
  it("says a time in words", () => {
    expect([1, 15, 60, 61, 90, 120, 135].map(inWords)).toEqual(["1 minute", "15 minutes", "1 hour", "1 hour 1 minute", "1 hour 30 minutes", "2 hours", "2 hours 15 minutes"]);
  });
  it("knows what is left, with what only this device has counted", () => {
    expect(secondsLeft(day, 12)).toBe(1788);
    expect(secondsLeft({ ...day, used: 1900 })).toBe(-100);
    expect(secondsLeft({ ...day, minutes: null })).toBeNull();
    expect(secondsLeft({ ...day, chosen: false })).toBeNull();
    expect(secondsLeft(null)).toBeNull();
  });
  it("warns once at ten and at five minutes, and at the end only in the middle of a match", () => {
    expect(warning(601, 600, false)).toBe("10 minutes left today.");
    expect(warning(600, 599, false)).toBeNull();
    expect(warning(301, 300, true)).toBe("5 minutes left today.");
    // Another device has played, or the time was made shorter: it says how much it really is.
    expect(warning(3600, 130, true)).toBe("3 minutes left today.");
    expect(warning(1, 0, true)).toMatch(/to its end/);
    expect(warning(1, 0, false)).toBeNull();
    expect(warning(0, -1, true)).toBeNull();
    // The answer of the day, a new day, more time: nothing to warn of.
    expect(warning(null, 400, false)).toBeNull();
    expect(warning(100, null, true)).toBeNull();
    expect(warning(-5, 900, false)).toBeNull();
  });
});
