import { describe, expect, it } from "vitest";

import { kitWeights } from "./kit";

/** Heights are fractions of the body (feet 0, top of the head 1); side = distance from the middle. */
describe("team kit zones on a T-posed character", () => {
  it("paints the shirt on the chest and the short sleeves", () => {
    expect(kitWeights(0.65, 0.05)[0]).toBe(1); // chest
    expect(kitWeights(0.8, 0.17)[0]).toBe(1); // upper arm, near the shoulder
  });

  it("leaves the face, hands and forearms alone", () => {
    expect(kitWeights(0.92, 0.02)).toEqual([0, 0, 0]); // face
    expect(kitWeights(0.8, 0.38)).toEqual([0, 0, 0]); // hand, arms out in the T-pose
    expect(kitWeights(0.8, 0.28)).toEqual([0, 0, 0]); // forearm
  });

  it("shorts on the hips, socks on the shins, skin on the knees, boots untouched", () => {
    expect(kitWeights(0.42, 0.06)[1]).toBe(1);
    expect(kitWeights(0.15, 0.06)[2]).toBe(1);
    expect(kitWeights(0.31, 0.06)).toEqual([0, 0, 0]); // knee
    expect(kitWeights(0.01, 0.06)).toEqual([0, 0, 0]); // boot
  });

  it("never paints one point as two parts", () => {
    for (let h = 0; h <= 1; h += 0.01) for (let s = 0; s <= 0.5; s += 0.01) {
      const [a, b, c] = kitWeights(h, s);
      expect(a + b + c).toBeLessThanOrEqual(1.0001);
    }
  });
});
