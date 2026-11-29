import { describe, expect, it } from "vitest";

import { aimAt, corner } from "./action-pad";

describe("penalty aim", () => {
  it("sweeps across the whole goal and back", () => {
    const seen = Array.from({ length: 300 }, (_, i) => aimAt(i / 100));
    expect(Math.min(...seen)).toBeLessThan(-0.95);
    expect(Math.max(...seen)).toBeGreaterThan(0.95);
  });

  it("the moment you press decides the corner", () => {
    expect(corner(-0.8)).toBe("left");
    expect(corner(0)).toBe("centre");
    expect(corner(0.8)).toBe("right");
  });
});
