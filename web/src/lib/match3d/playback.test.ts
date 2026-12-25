import { describe, expect, it } from "vitest";

import type { LiveEvent } from "@/lib/engine/live";

import { Director, type Highlight, type Slot, type SoundCue } from "./director";
import { PACE, Playback, type PlaybackInput } from "./playback";

const SLOTS: Slot[] = [[50, 5], [15, 25], [38, 22], [62, 22], [85, 25], [30, 48], [50, 44], [70, 48], [20, 76], [50, 82], [80, 76]].map(([x, y]) => ({ x, y }));
const names = (p: string) => SLOTS.map((_, i) => `${p} ${i}`);
const event = (minute: number, type: string, player: string | null = null): LiveEvent => ({ minute, type, side: player ? "home" : null, player, detail: null }) as unknown as LiveEvent;

function setUp(over: Partial<PlaybackInput> = {}) {
  const director = new Director(SLOTS, SLOTS, names("Home"), names("Away"));
  const playback = new Playback(director);
  const seen = { reveals: [] as number[], busy: [] as boolean[], outcomes: [] as (Highlight | null)[], cues: [] as SoundCue[], steps: 0 };
  const p: PlaybackInput = {
    events: [event(0, "kickoff")], possession: "home", speed: 1, paused: false, started: true, skipBefore: 0, focus: null,
    onBusy: (b) => seen.busy.push(b), onReveal: (n) => seen.reveals.push(n), ...over,
  };
  const run = (seconds: number, ready = true, stop?: () => boolean) => {
    for (let t = 0; t < seconds && !stop?.(); t += 1 / 60)
      playback.advance(1 / 60, p, ready, { onStep: () => seen.steps++, onSound: (c) => seen.cues.push(c), onOutcome: (h) => seen.outcomes.push(h) });
  };
  return { director, playback, seen, p, run };
}

describe("playback: from the match feed to the pitch", () => {
  it("a new match waits in the line-up until it is started, then kicks off", () => {
    const { director, seen, p, run } = setUp({ started: false });
    run(2);
    expect(director.liningUp).toBe(true);
    expect(director.camera).toBe("line-up");
    expect(seen.busy).toEqual([]); // the page's clock is not held up
    p.started = true;
    run(0.1);
    expect(director.camera).toBe("kickoff");
    expect(seen.busy).toEqual([true]); // the clock waits for the kick-off
    run(8);
    expect(director.camera).toBe("broadcast");
    expect(seen.busy).toEqual([true, false]);
    expect(seen.cues.slice(0, 2)).toEqual(["whistle", "kick"]);
  });

  it("a match that is already under way (a reload) skips the ceremony and what was already seen", () => {
    const { director, seen, run } = setUp({ events: [event(0, "kickoff"), event(12, "goal", "Home 9"), event(20, "foul", "Home 3")], skipBefore: 3 });
    run(3);
    expect(director.camera).toBe("broadcast");
    expect(seen.reveals).toEqual([3]);
    expect(seen.outcomes).toEqual([]);
  });

  it("a goal is revealed only when the ball is in the net, and holds back what follows", () => {
    const { director, seen, p, run } = setUp({ skipBefore: 1 });
    run(1);
    p.events = [...p.events, event(12, "goal", "Home 9"), event(13, "foul", "Home 3")];
    run(0.5);
    expect(seen.reveals).toEqual([1]); // not even the foul after it
    expect(seen.busy).toEqual([true]);
    run(20, true, () => seen.outcomes.length > 0);
    expect(director.ball.netted).toBe(true);
    expect(seen.outcomes[0]).toMatchObject({ kind: "goal", scorer: "Home 9" });
    expect(seen.reveals.at(-1)).toBe(2);
    run(0.1);
    expect(seen.reveals.at(-1)).toBe(3);
    run(30, true, () => seen.busy.at(-1) === false);
    expect(seen.outcomes).toHaveLength(1); // the replay is not a second goal
  });

  it("nothing moves while loading or paused; the clock waits for the 3D view", () => {
    const { director, playback, seen, p, run } = setUp({ skipBefore: 1 });
    run(2, false);
    expect(seen.busy).toEqual([true]);
    expect(playback.sceneDt).toBe(0);
    const before = structuredClone(director.agents.map((a) => a.pos));
    p.paused = true;
    run(1);
    expect(director.agents.map((a) => a.pos)).toEqual(before);
    p.paused = false;
    run(1);
    expect(seen.busy).toEqual([true, false]);
    expect(director.agents.map((a) => a.pos)).not.toEqual(before);
    expect(playback.sceneDt).toBeCloseTo(PACE.normal / 60);
  });

  it("slow devices take several small steps for one picture", () => {
    const { playback, seen, p } = setUp({ skipBefore: 1, speed: 3 });
    playback.advance(0.25, p, true, { onStep: () => seen.steps++, onSound: () => {}, onOutcome: () => {} });
    expect(playback.sceneDt).toBeCloseTo(0.6);
    expect(seen.steps).toBe(15);
  });

  it("a key moment cuts to the attack; the button is acted out; without a result play goes on", () => {
    const { director, p, run } = setUp({ skipBefore: 1 });
    run(1);
    p.focus = { side: "home", player: "Home 9", mate: "Home 8", penalty: false, action: null };
    run(1);
    expect(director.inFocus).toBe(true);
    expect(director.carrier()?.name).toBe("Home 9");
    p.focus = { ...p.focus, action: "shoot" };
    run(0.2);
    expect(director.timeScale).toBeLessThan(1); // he sets himself, in slow motion
    expect(director.agents[9].kick).toBe(0); // and swings when the result is there
    p.focus = null;
    run(2);
    expect(director.inFocus).toBe(false);
  });
});
