/**
 * From the match feed to the pitch: walks through the events the server has revealed, has the
 * director act them out one after the other, and tells the page when each may be shown (no
 * spoilers: a goal appears on the scoreboard only once the ball is in the net). It lives outside
 * the 3D view, so a view that had to be rebuilt carries on where it was. Pure TypeScript.
 */
import type { LiveEvent } from "@/lib/engine/live";

import { highlightFor, type Director, type Focus, type Highlight, type Side, type SoundCue } from "./director";

/** Scene time per real second (the director's choreography) at normal and fast speed. */
export const PACE = { normal: 1.25, fast: 2.4 };

export type PlaybackInput = {
  events: LiveEvent[];
  possession: Side;
  speed: number; // 1 = normal, more = fast
  paused: boolean;
  started: boolean;
  /** Events before this index were already seen (e.g. after a reload) and are not acted out again. */
  skipBefore: number;
  focus?: Focus | null;
  onBusy: (busy: boolean) => void;
  onReveal: (count: number) => void;
};

export type PlaybackHooks = {
  /** After every small step of the scene (`dt` seconds of scene time). */
  onStep: (dt: number) => void;
  onSound: (cue: SoundCue) => void;
  onOutcome: (h: Highlight | null) => void;
};

/** Longest step the director simulates at once (seconds); slow devices take several per picture. */
const STEP = 0.04;

export class Playback {
  /** Seconds of scene time that passed in the last frame (0 while paused or loading). */
  sceneDt = 0;
  private next = -1;
  private waiting = -1; // event whose scene is playing
  private busy = false;
  private outcomes = 0;
  private readonly scenes: Highlight[] = [];
  private unfocused = 0;

  constructor(private readonly director: Director) {}

  /** One frame, `delta` real seconds after the last. `ready`: the 3D view has loaded. */
  advance(delta: number, p: PlaybackInput, ready: boolean, hooks: PlaybackHooks) {
    const d = this.director;
    if (this.next < 0) {
      this.next = p.skipBefore;
      p.onReveal(this.next);
      // A new match: the teams line up in front of the main stand until the player starts it.
      if (!p.started && p.skipBefore === 0) d.lineUp();
    }
    if (p.started && d.liningUp) d.start("home");

    // Walk through newly revealed events in order. Scenes block the walk until their outcome.
    while (this.next < p.events.length && this.waiting < 0) {
      const e = p.events[this.next];
      const h = p.started ? highlightFor(e) : null;
      if (h) {
        d.play(h);
        this.scenes.push(h);
        this.waiting = this.next++;
        break;
      }
      if (e.type === "half_time") {
        d.kickoff("away");
        hooks.onSound("whistle-long");
      } else if (e.type === "full_time") {
        hooks.onSound("whistle-long");
      } else if (e.type === "yellow_card" || e.type === "red_card") {
        hooks.onSound("whistle");
      }
      this.next++;
      p.onReveal(this.next);
    }

    // A key moment waiting for the player's button: cut to the attack and let it run live. When the
    // call is made, the resulting event starts its scene from there; if none follows, back to play.
    if (p.focus && !d.inFocus && !d.busy) d.focus(p.focus);
    if (p.focus?.action && d.inFocus) d.commit(p.focus.action); // the button, acted out at once
    if (!p.focus && d.inFocus) {
      this.unfocused += delta;
      if (this.unfocused > 1.2) d.release();
    } else this.unfocused = 0;

    // Real-time pace even on slow devices: advance in small steps (smooth physics).
    this.sceneDt = p.paused || !p.started || !ready ? 0 : delta * (p.speed > 1 ? PACE.fast : PACE.normal);
    const steps = Math.max(1, Math.ceil(this.sceneDt / STEP));
    for (let i = 0; i < steps; i++) {
      d.step(this.sceneDt / steps, p.possession);
      hooks.onStep((this.sceneDt / steps) * d.timeScale);
    }
    for (const cue of d.takeCues()) hooks.onSound(cue);

    // A scene reached its outcome: its event may be shown.
    if (d.outcomes > this.outcomes) {
      const h = this.scenes[this.outcomes] ?? null;
      this.outcomes = d.outcomes;
      if (this.waiting >= 0) {
        this.waiting = -1;
        p.onReveal(this.next);
      }
      hooks.onOutcome(h);
    }

    const busy = d.busy || (p.started && !ready);
    if (busy !== this.busy) {
      this.busy = busy;
      p.onBusy(busy);
    }
  }
}
