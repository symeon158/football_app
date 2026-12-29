import { describe, expect, it } from "vitest";

import { changeRulesSchema, createLeagueSchema, DEFAULT_RULES, leagueRulesSchema, notPlayable, playableRulesSchema, type LeagueRules } from "./league";

const rules = (o: object = {}) => ({ ...DEFAULT_RULES, ...o });

describe("what a rules object looks like", () => {
  it.each([
    {}, { format: "3v3" }, { format: "5v5" }, { halfMinutes: 1 }, { halfMinutes: 10 }, { offside: true }, { goldenGoal: true },
    { firstTo: 0 }, { firstTo: 20 }, { homePitch: "street" },
  ])("takes %j", (o) => {
    expect(leagueRulesSchema.parse(rules(o))).toEqual(rules(o));
  });

  it.each([
    { format: "4v4" }, { format: null }, { halfMinutes: 0 }, { halfMinutes: 11 }, { halfMinutes: 2.5 }, { halfMinutes: "3" }, { halfMinutes: NaN },
    { offside: "true" }, { offside: 1 }, { goldenGoal: null }, { firstTo: -1 }, { firstTo: 21 }, { firstTo: 1.5 }, { homePitch: "sand" }, { extra: 1 },
  ])("refuses %j", (o) => {
    expect(leagueRulesSchema.safeParse(rules(o)).success).toBe(false);
  });

  it("needs every rule", () => {
    for (const key of Object.keys(DEFAULT_RULES)) {
      const part: Record<string, unknown> = rules();
      delete part[key];
      expect(leagueRulesSchema.safeParse(part).success, key).toBe(false);
    }
    for (const bad of [null, undefined, "11v11", [], 5]) expect(leagueRulesSchema.safeParse(bad).success).toBe(false);
  });
});

describe("what the match can keep", () => {
  it.each([{}, { halfMinutes: 1 }, { halfMinutes: 10 }, { homePitch: "street" }])("accepts %j", (o) => {
    expect(playableRulesSchema.parse(rules(o))).toEqual(rules(o));
  });

  it.each([
    [{ format: "3v3" }, "format", /3v3 can't be played yet/], [{ format: "5v5" }, "format", /5v5 can't be played yet/],
    [{ offside: true }, "offside", /Offside/], [{ goldenGoal: true }, "goldenGoal", /golden goal/], [{ firstTo: 1 }, "firstTo", /First to/],
  ])("refuses %j and says why", (o, rule, message) => {
    const r = playableRulesSchema.safeParse(rules(o));
    expect(r.error?.issues).toHaveLength(1);
    expect(r.error?.issues[0].path).toEqual([rule]);
    expect(r.error?.issues[0].message).toMatch(message);
  });

  it("names every rule that is in the way", () => {
    expect(notPlayable(rules({ format: "3v3", offside: true, goldenGoal: true, firstTo: 5 }) as LeagueRules).map((x) => x.rule)).toEqual(["format", "offside", "goldenGoal", "firstTo"]);
  });

  it("is what both forms are checked with", () => {
    const leagueId = "3f2f6f0e-4c1c-4a52-9d6b-0d8a3a1f7c11";
    expect(createLeagueSchema.parse({ name: "  Friday friends ", rules: rules() }).name).toBe("Friday friends");
    expect(createLeagueSchema.safeParse({ name: "ab", rules: rules() }).success).toBe(false);
    expect(createLeagueSchema.safeParse({ name: "Friday friends", rules: rules({ offside: true }) }).success).toBe(false);
    expect(changeRulesSchema.safeParse({ leagueId, rules: rules() }).success).toBe(true);
    expect(changeRulesSchema.safeParse({ leagueId, rules: rules({ format: "5v5" }) }).success).toBe(false);
    expect(changeRulesSchema.safeParse({ leagueId: "1", rules: rules() }).success).toBe(false);
  });
});
