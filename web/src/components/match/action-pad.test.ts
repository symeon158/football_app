import { describe, expect, it } from "vitest";

import type { KeyMoment } from "@/lib/engine/types";

import { actionsFor, aimAt, corner, shotFor, timeoutFor } from "./action-pad";

const moment = (kind: KeyMoment["kind"], ids: string[]): KeyMoment => ({
  index: 0, kind, minute: 30, title: "Huge chance!", context: "", player: "Max Power", mate: "Leo Norell", defender: "Sam Stone",
  options: ids.map((id) => ({ id, label: id, hint: "" })),
});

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

describe("buttons", () => {
  it("chance: A shoot (tap placed, hold power), B pass, X skill move; too slow loses it", () => {
    const m = moment("chance", ["shoot", "pass", "dribble", "power", "late"]);
    expect(actionsFor(m).map((a) => `${a.button}:${a.option}`)).toEqual(["A:shoot", "B:pass", "X:dribble"]);
    expect(shotFor(0.1)).toBe("shoot");
    expect(shotFor(0.6)).toBe("power");
    expect(timeoutFor(m)).toBe("late");
  });

  it("defending: A slide tackle, B stand him up (also the default)", () => {
    const m = moment("defend", ["tackle", "jockey"]);
    expect(actionsFor(m).map((a) => `${a.button}:${a.option}`)).toEqual(["A:tackle", "B:jockey"]);
    expect(timeoutFor(m)).toBe("jockey");
  });

  it("penalties and older matches wait for the button", () => {
    expect(timeoutFor(moment("penalty", ["left", "centre", "right"]))).toBeNull();
    expect(timeoutFor(moment("chance", ["shoot", "pass", "dribble"]))).toBeNull();
  });
});
