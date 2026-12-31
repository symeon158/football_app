import { describe, expect, it } from "vitest";

import { newPlayerSchema, playerSchema } from "../validation/career";
import { BEST, costBetween, costOf, overallOf, POSITIONS, STYLES, titleOf, type Abilities } from "./career";

const flat = (n: number): Abilities => ({ pace: n, shooting: n, passing: n, dribbling: n, defending: n, physicality: n });
const look = { head: 3, height: 182, build: 2, boots: 4 };

describe("how good a player is", () => {
  it("depends on what counts in the position", () => {
    for (const { id } of POSITIONS) expect(overallOf(id, flat(77)), id).toBe(77); // (the shares add up to one)
    const finisher = { pace: 66, shooting: 70, passing: 56, dribbling: 62, defending: 44, physicality: 62 };
    expect(overallOf("ST", finisher)).toBeGreaterThan(overallOf("CB", finisher) + 10);
    // Training shooting helps a striker, and a centre back not at all.
    const trained = { ...finisher, shooting: 90 };
    expect(overallOf("ST", trained)).toBe(overallOf("ST", finisher) + 8);
    expect(overallOf("CB", trained)).toBe(overallOf("CB", finisher));
  });

  it("gets dearer the better he is", () => {
    expect([79, 80, 89, 90, BEST].map(costOf)).toEqual([1, 2, 2, 3, 3]);
    expect(costBetween(78, 91)).toBe(1 + 10 * 2 + 2 * 3); // (the same sum as in 20_career.test.sql)
    expect(costBetween(70, 70)).toBe(0);
  });

  it("has a name, and the next one to work for", () => {
    expect(titleOf(62)).toEqual({ title: "Street talent", next: { title: "Prospect", at: 70 } });
    expect(titleOf(70).title).toBe("Prospect");
    expect(titleOf(95)).toEqual({ title: "Legend", next: null });
  });
});

describe("what a user may make of a player", () => {
  const good = { name: " Αλέξης ", number: 7, position: "LW", foot: "left", look };
  it("takes names in any alphabet", () => {
    expect(playerSchema.parse(good).name).toBe("Αλέξης");
    for (const name of ["O’Neil", "Jean-Luc", "J. Silva", "Zoë"]) expect(playerSchema.safeParse({ ...good, name }).success, name).toBe(true);
  });
  it.each([
    ["a name with a digit", { name: "R2D2" }], ["a name that is too short", { name: "A" }], ["one that is too long", { name: "Abcdefghijklmno" }], ["code in a name", { name: "<b>Al" }],
    ["number 0", { number: 0 }], ["number 100", { number: 100 }], ["half a number", { number: 7.5 }], ["a goalkeeper", { position: "GK" }],
    ["a face that does not exist", { look: { ...look, head: 16 } }], ["a giant", { look: { ...look, height: 230 } }], ["something extra", { pace: 95 }],
  ])("refuses %s", (_, change) => {
    expect(playerSchema.safeParse({ ...good, ...change }).success).toBe(false);
  });
  it("needs a style in the beginning", () => {
    expect(newPlayerSchema.safeParse(good).success).toBe(false);
    for (const { id } of STYLES) expect(newPlayerSchema.safeParse({ ...good, style: id }).success).toBe(true);
  });
});
