import { afterEach, describe, expect, it, vi } from "vitest";

import { A, B, SPRINT, unpack, X } from "@/lib/play/controls";

import { Devices, keyFor } from "./devices";

describe("game controller", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("a button that answers a panel does nothing in the match until it is pressed again", () => {
    const pad = { connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
    vi.stubGlobal("navigator", { getGamepads: () => [pad] });
    const devices = new Devices("pad"), wishes = { pause: vi.fn(), confirm: vi.fn(() => devices.serve(true, wishes)) };
    const keys = () => {
      devices.poll();
      return unpack(devices.read()).keys;
    };
    devices.serve(false, wishes);
    pad.buttons[0].pressed = true;
    expect(keys()).toBe(0);
    expect(wishes.confirm).toHaveBeenCalledTimes(1);
    expect(keys()).toBe(0); // still held
    pad.buttons[0].pressed = false;
    expect(keys()).toBe(0);
    pad.buttons[0].pressed = true;
    expect(keys()).toBe(A);
  });
});

describe("keyboard", () => {
  it("knows the buttons by their letters, also with Shift held", () => {
    expect(keyFor({ key: "a", code: "KeyA" })).toBe(A);
    expect(keyFor({ key: "B", code: "KeyB" })).toBe(B);
    expect(keyFor({ key: "x", code: "KeyX" })).toBe(X);
    expect(keyFor({ key: " ", code: "Space" })).toBe(A);
    expect(keyFor({ key: "Shift", code: "ShiftLeft" })).toBe(SPRINT);
    expect(keyFor({ key: "q", code: "KeyQ" })).toBe(0);
  });

  it("works with a Greek layout, and on a French keyboard the letter counts, not its place", () => {
    expect(keyFor({ key: "α", code: "KeyA" })).toBe(A);
    expect(keyFor({ key: "β", code: "KeyB" })).toBe(B);
    expect(keyFor({ key: "χ", code: "KeyX" })).toBe(X);
    expect(keyFor({ key: "a", code: "KeyQ" })).toBe(A);
    expect(keyFor({ key: "q", code: "KeyA" })).toBe(0);
  });
});
