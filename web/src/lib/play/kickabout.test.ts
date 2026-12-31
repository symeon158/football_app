import { expect, it } from "vitest";

import { FORMATS } from "../match3d/pitch";
import { kickabout } from "./kickabout";

it("a match to look at goes on by itself: goals are celebrated, but not shown again", { timeout: 30_000 }, () => {
  for (const format of FORMATS) {
    const { game, step } = kickabout("Home", "Visitors", format), { halfLength: L } = game.pitch;
    let replay = 0, longest = 0, wide = 0, n = 0;
    for (let i = 0; i < 12_000; i++) {
      step();
      replay = game.camera === "replay" ? replay + 1 : 0;
      longest = Math.max(longest, replay);
      if (i % 50 || game.state !== "play") continue;
      // The picture between two steps shows everybody where he is.
      const now = game.agents.map((a) => a.pos.x);
      game.blend(0.5);
      game.agents.forEach((a, k) => expect(Math.abs(a.pos.x - now[k]), format).toBeLessThan(0.2));
      expect(game.agents[0].pos.x, format).toBeLessThan(0); // the goalkeeper stays in his own half
      wide += Math.max(...now) - Math.min(...now);
      n++;
    }
    expect(wide / n, format).toBeGreaterThan(L);
    expect(longest, format).toBeLessThan(5);
    expect(["over", "half", "line-up"], format).not.toContain(game.state);
  }
});
