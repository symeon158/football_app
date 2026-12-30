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

describe("the sprint button on the screen", () => {
  const start = () => {
    const d = new Devices("touch"), sprints = () => (unpack(d.read()).keys & SPRINT) !== 0;
    d.stick(1, 0, false);
    return { d, sprints };
  };
  it("sprints while it is held", () => {
    const { d, sprints } = start();
    d.touchSprint(true, 0);
    expect(sprints()).toBe(true);
    expect(d.touchSprint(false, 900)).toBe(false);
    expect(sprints()).toBe(false);
  });
  it("tapped, it stays on until it is tapped again or the stick is let go", () => {
    const { d, sprints } = start();
    const tap = (at: number) => { d.touchSprint(true, at); return d.touchSprint(false, at + 80); };
    expect(tap(0)).toBe(true);
    d.stick(0, 1, false); // he turns: still sprinting
    expect(sprints()).toBe(true);
    expect(tap(1000)).toBe(false);
    expect(sprints()).toBe(false);
    tap(2000);
    d.stick(0, 0, false);
    d.stick(1, 0, false);
    expect(sprints()).toBe(false);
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
