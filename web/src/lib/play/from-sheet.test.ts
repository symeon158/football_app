import { describe, expect, it } from "vitest";

import { generateOpponent } from "@/lib/engine/opponent";

import { playTeam } from "./from-sheet";

const slots = Array.from({ length: 11 }, (_, slot) => ({ slot, x: slot * 9, y: 6 + slot * 7 }));

describe("a team sheet on the pitch", () => {
  const sheet = generateOpponent(7, 75);

  it("keeps the order: goalkeeper first, each player on his slot", () => {
    const t = playTeam(sheet, [...slots].reverse());
    expect(t.cards).toHaveLength(11);
    expect(t.cards[0].name).toBe(sheet.starters[0].player.name);
    expect(t.slots[3]).toEqual({ x: 27, y: 27 });
  });

  it("makes a player worse where he does not belong, and a good spirit makes everybody a little better", () => {
    const wrong = structuredClone(sheet);
    wrong.starters[0].slotPosition = "ST"; // the goalkeeper as a centre-forward
    expect(playTeam(wrong, slots).cards[0].shooting).toBeLessThan(playTeam(sheet, slots).cards[0].shooting * 0.5);
    const strangers = playTeam({ ...sheet, chemistry: 0 }, slots), friends = playTeam({ ...sheet, chemistry: 100 }, slots);
    expect(friends.cards[9].shooting).toBeGreaterThan(strangers.cards[9].shooting);
    expect(friends.cards[9].shooting).toBeLessThan(strangers.cards[9].shooting * 1.15);
  });

  it("is a little stronger in its own stadium", () => {
    const sum = (bonus: number) => playTeam(sheet, slots, bonus).cards.reduce((n, c) => n + c.overall + c.pace + c.defending, 0);
    expect(sum(15) / sum(0)).toBeGreaterThan(1.03);
    expect(sum(15) / sum(0)).toBeLessThan(1.06);
  });
});
