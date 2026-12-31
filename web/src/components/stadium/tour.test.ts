import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { DESIGNS } from "@/lib/game/stadium";
import { planFor } from "@/lib/match3d/ground";
import { FORMATS, PITCHES } from "@/lib/match3d/pitch";

import { Tour, VIEWS } from "./tour";

describe("the camera round the home ground", () => {
  it("stays above the ground, out of the stands and in front of the houses, however it is dragged", () => {
    const pos = new Vector3(), look = new Vector3();
    for (const design of DESIGNS) for (const format of FORMATS) for (const level of [1, 2, 3, 4, 5]) {
      const plan = planFor(PITCHES[format], { design, levels: { seating: level, lighting: level, pitch: level, facilities: level }, name: "", area: null }), tour = new Tour(plan);
      const tops = plan.stands.map((s) => s.tiers[s.tiers.length - 1]).map((t) => t.base + t.rows * t.high);
      for (const view of VIEWS) {
        tour.show(view);
        const what = `${design} ${format} level ${level} ${view}`;
        for (let i = 0; i < 16; i++) {
          tour.turn(Math.sin(i * 7.3), Math.cos(i * 3.1));
          const angle = tour.guide(0.5, pos, look);
          expect([...pos.toArray(), ...look.toArray(), angle].every(Number.isFinite), what).toBe(true);
          expect(pos.y, what).toBeGreaterThan(1.5);
          expect(angle > 30 && angle < 70, what).toBe(true);
          if (view === "around") {
            expect(Math.abs(pos.x), what).toBeLessThanOrEqual(plan.edge.x + 0.01);
            expect(pos.z, what).toBeLessThanOrEqual(plan.edge.near + 0.01);
            expect(-pos.z, what).toBeLessThanOrEqual(plan.edge.far + 0.01);
            expect(pos.y, what).toBeGreaterThan(Math.max(...tops) + 5);
          }
          if (view === "pitch") expect(Math.abs(pos.x) < plan.pitch.halfLength && Math.abs(pos.z) < plan.pitch.halfWidth, what).toBe(true);
        }
      }
    }
  });

  it("waits for the viewer who wants less motion", () => {
    const tour = new Tour(planFor(PITCHES["11v11"])), a = new Vector3(), b = new Vector3(), look = new Vector3();
    tour.calm = true;
    tour.guide(0, a, look);
    for (let i = 0; i < 100; i++) tour.guide(0.1, b, look);
    expect(b.distanceTo(a)).toBeLessThan(0.01);
    tour.calm = false;
    for (let i = 0; i < 100; i++) tour.guide(0.1, b, look);
    expect(b.distanceTo(a)).toBeGreaterThan(5);
  });
});
