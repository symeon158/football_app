import { describe, expect, it } from "vitest";

import { generateOpponent } from "./opponent";
import { playMatch } from "./simulate";
import type { KeyMoment, MatchInput } from "./types";

const input = (seed: number, duels = true): MatchInput => ({
  seed,
  home: { ...generateOpponent(seed + 1, 72), name: "Home FC" },
  away: generateOpponent(seed + 2, 72),
  homeBonusPct: 5,
  matchday: true,
  duels,
});

/** Plays a whole match, answering each moment with `pick` (default: the first option). */
function play(m: MatchInput, pick: (k: KeyMoment) => string = (k) => k.options[0].id) {
  const decisions: string[] = [];
  const moments: KeyMoment[] = [];
  for (let i = 0; i < 50; i++) {
    const step = playMatch(m, decisions);
    if (step.done) return { result: step.result, moments };
    if (!step.moment) throw new Error("stopped without a moment");
    moments.push(step.moment);
    decisions.push(pick(step.moment));
  }
  throw new Error("never finished");
}

describe("played moments (duels)", () => {
  it("some opposition attacks become defending moments: tackle or stand him up", () => {
    let defends = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { moments } = play(input(seed));
      for (const k of moments.filter((x) => x.kind === "defend")) {
        defends++;
        expect(k.options.map((o) => o.id)).toEqual(["tackle", "jockey"]);
        expect(k.player).toBeTruthy(); // the attacker
        expect(k.defender).toBeTruthy(); // our defender
      }
      expect(moments.filter((x) => x.kind === "defend").length).toBeLessThanOrEqual(2);
    }
    expect(defends).toBeGreaterThan(10);
  });

  it("chances offer a power shot and a 'too slow' outcome that loses the ball", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { result, moments } = play(input(seed), (k) => (k.kind === "chance" ? "late" : k.options[0].id));
      const chances = moments.filter((k) => k.kind === "chance");
      for (const k of chances) expect(k.options.map((o) => o.id)).toEqual(expect.arrayContaining(["shoot", "power", "late"]));
      for (const k of chances) {
        const lost = result.events.find((e) => e.minute === k.minute && e.type === "chance" && e.side === "home" && e.detail === "Dispossessed");
        expect(lost, `minute ${k.minute}`).toBeTruthy();
      }
    }
  });

  it("a winning tackle stops the attack; otherwise the attacker gets a shot away", () => {
    let won = 0, beaten = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { result, moments } = play(input(seed), (k) => (k.kind === "defend" ? "tackle" : k.options[0].id));
      for (const k of moments.filter((x) => x.kind === "defend")) {
        const at = result.events.filter((e) => e.minute === k.minute && e.side !== null);
        if (at.some((e) => e.detail === "Tackled" && e.side === "away")) won++;
        else if (at.some((e) => e.type === "goal" || e.type === "save" || e.type === "chance")) beaten++;
      }
    }
    expect(won).toBeGreaterThan(0);
    expect(beaten).toBeGreaterThan(0);
  });

  it("older matches (no duels) are unchanged: no defending moments, no new options", () => {
    for (let seed = 1; seed <= 15; seed++) {
      const { moments } = play(input(seed, false));
      expect(moments.some((k) => k.kind === "defend")).toBe(false);
      expect(moments.flatMap((k) => k.options.map((o) => o.id))).not.toContain("power");
    }
  });
});
