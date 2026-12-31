import { describe, expect, it } from "vitest";

import { DESIGNS } from "../game/stadium";
import { ANYWHERE, depthOf, planFor, type Ground } from "./ground";
import { FORMATS, PITCHES } from "./pitch";

const LEVELS = [1, 2, 3, 4, 5];
const ground = (seating: number, lighting = seating, pitch = seating, facilities = seating): Ground => ({ design: "classic", levels: { seating, lighting, pitch, facilities }, name: "Test Arena", area: null });
const every = FORMATS.flatMap((format) => LEVELS.map((level) => ({ format, level, plan: planFor(PITCHES[format], ground(level)) })));

describe("what is built around a pitch", () => {
  it("leaves the pitch free, and the cameras their view", () => {
    for (const { format, level, plan } of every) {
      const { halfLength: L, halfWidth: W } = PITCHES[format], what = `${format} level ${level}`;
      expect(plan.front.x, what).toBeGreaterThan(L);
      expect(plan.front.z, what).toBeGreaterThan(W);
      expect(plan.front.r, what).toBeLessThan(plan.front.z);
      for (const s of plan.stands) {
        for (const t of s.tiers) expect(t.rows, what).toBeGreaterThan(0);
        if (s.side !== "round") expect(s.half, what).toBeLessThanOrEqual(s.side === "far" || s.side === "near" ? plan.front.x : plan.front.z);
        // Nothing hangs in front of the main camera: it stands above the rows of the near stand.
        if (s.side === "near") {
          expect(s.roof, what).toBeNull();
          expect(s.tiers[0].base + s.tiers[0].rows * s.tiers[0].high, what).toBeLessThan(10);
        }
      }
      for (const m of plan.masts) expect(Math.abs(m.x) > L || Math.abs(m.z) > W, what).toBe(true);
    }
  });

  it("stays inside its own edge: the houses begin behind it", () => {
    for (const { format, level, plan } of every) {
      const { edge, front, stands, masts, club } = plan, what = `${format} level ${level}`;
      for (const s of stands) {
        const deep = depthOf(s);
        if (s.side === "far" || s.side === "round") expect(edge.far, what).toBeGreaterThanOrEqual(front.z + deep);
        if (s.side === "near" || s.side === "round") expect(edge.near, what).toBeGreaterThanOrEqual(front.z + deep);
        if (s.side !== "far" && s.side !== "near") expect(edge.x, what).toBeGreaterThanOrEqual(front.x + deep);
      }
      for (const m of masts) {
        expect(Math.abs(m.x), what).toBeLessThan(edge.x);
        expect(-m.z, what).toBeLessThan(edge.far);
      }
      if (club.level > 1) expect(Math.abs(club.x) + club.w / 2 <= edge.x && -club.z + club.d / 2 <= edge.far, what).toBe(true);
    }
  });

  it("grows with every level that is paid for", () => {
    for (const format of FORMATS) {
      const pitch = PITCHES[format], plans = LEVELS.map((l) => planFor(pitch, ground(l)));
      const round = (p: (typeof plans)[number]) => 2 * Math.PI * p.front.r + 4 * (p.front.x + p.front.z - 2 * p.front.r);
      const metres = plans.map((p) => p.stands.reduce((n, s) => n + s.tiers.reduce((k, t) => k + t.rows, 0) * (s.side === "round" ? round(p) : 2 * s.half), 0));
      for (let i = 1; i < 5; i++) expect(metres[i], `${format} seats, level ${i + 1}`).toBeGreaterThan(metres[i - 1]);
      const only = (l: number) => planFor(pitch, ground(1, l));
      for (let l = 2; l <= 5; l++) {
        const lamps = (n: number) => only(n).masts.reduce((k, m) => k + Math.max(0.5, m.panels), 0);
        expect(lamps(l), `${format} lamps, level ${l}`).toBeGreaterThan(lamps(l - 1));
        expect(planFor(pitch, ground(1, 1, 1, l)).club.w, `${format} clubhouse, level ${l}`).toBeGreaterThan(planFor(pitch, ground(1, 1, 1, l - 1)).club.w);
        expect(planFor(pitch, ground(1, 1, l)).surface).toBe(l);
      }
    }
  });

  it("is there for matches without a ground, and for levels nobody has heard of", () => {
    for (const format of FORMATS) {
      expect(planFor(PITCHES[format])).toEqual(planFor(PITCHES[format], ANYWHERE));
      expect(planFor(PITCHES[format], ground(0)).stands).toEqual(planFor(PITCHES[format], ground(1)).stands);
      expect(planFor(PITCHES[format], ground(9)).stands).toEqual(planFor(PITCHES[format], ground(5)).stands);
    }
    // The style decides the neighbourhood, not the stands.
    for (const design of DESIGNS) expect(planFor(PITCHES["5v5"], { ...ground(3), design }).stands).toEqual(planFor(PITCHES["5v5"], ground(3)).stands);
  });
});
