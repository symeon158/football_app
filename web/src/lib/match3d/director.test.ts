import { describe, expect, it } from "vitest";

import { BALL_REST, basePosition, type Ball, Director, groundSpeedFor, highlightFor, LINE_UP_Z, PITCH, restingBall, type Slot, stepBall } from "./director";

const SLOTS: Slot[] = [[50, 6], [15, 28], [37, 24], [63, 24], [85, 28], [30, 50], [50, 46], [70, 50], [18, 76], [50, 84], [82, 76]].map(([x, y]) => ({ x, y }));
const names = (p: string) => SLOTS.map((_, i) => `${p} ${i}`);
const make = () => new Director(SLOTS, SLOTS, names("Home"), names("Away"));

/** Runs the director until it is idle again (or a safety limit). */
function runUntilIdle(d: Director, side: "home" | "away" = "home") {
  const cues: string[] = [];
  let busySeen = false;
  for (let i = 0; i < 60 * 30; i++) {
    d.step(1 / 60, side);
    cues.push(...d.takeCues());
    if (d.busy) busySeen = true;
    else if (busySeen) return { cues, frames: i };
  }
  throw new Error("scene never finished");
}

describe("3D match director", () => {
  it("places both teams in their own half, keepers in goal", () => {
    for (const s of SLOTS) {
      const h = basePosition(s, "home"), a = basePosition(s, "away");
      expect(Math.abs(h.x)).toBeLessThanOrEqual(PITCH.halfLength);
      expect(h.x).toBeLessThan(0);
      expect(a.x).toBeGreaterThan(0);
    }
    expect(basePosition(SLOTS[0], "home").x).toBeLessThan(-45);
  });

  it("acts out a goal: shot into the net, roar, celebration, replay, then kick-off", () => {
    const d = make();
    d.play({ kind: "goal", side: "home", scorer: "Home 9", penalty: false });
    let maxX = -999;
    let sawReplay = false;
    const cues: string[] = [];
    for (let i = 0; i < 60 * 30; i++) {
      d.step(1 / 60, "home");
      cues.push(...d.takeCues());
      maxX = Math.max(maxX, d.ball.pos.x);
      if (d.camera === "replay") sawReplay = true;
      if (i > 10 && !d.busy) break;
    }
    expect(maxX).toBeGreaterThan(PITCH.halfLength); // in the net, beyond the goal line
    expect(cues).toContain("roar");
    expect(sawReplay).toBe(true);
    expect(d.busy).toBe(false);
    // Kick-off by the side that conceded.
    expect(d.carrier()?.side).toBe("away");
  });

  it("acts out a save: the keeper ends up with the ball", () => {
    const d = make();
    d.play({ kind: "save", side: "away", scorer: "Away 9", penalty: false });
    const { cues } = runUntilIdle(d, "away");
    expect(cues).toContain("save");
    expect(d.carrier()?.isKeeper).toBe(true);
    expect(d.carrier()?.side).toBe("home");
  });

  it("a miss never crosses the goal line between the posts", () => {
    const d = make();
    d.play({ kind: "miss", side: "home", scorer: null, penalty: false });
    let crossedInside = false;
    for (let i = 0; i < 60 * 20 && (i < 10 || d.busy); i++) {
      d.step(1 / 60, "home");
      if (d.ball.pos.x > PITCH.halfLength && Math.abs(d.ball.pos.z) < PITCH.goalHalf && d.ball.y < PITCH.goalHeight) crossedInside = true;
    }
    expect(crossedInside).toBe(false);
  });

  it("wins the ball back by closing down and tackling when possession changes", () => {
    const d = make();
    for (let i = 0; i < 60 * 4 || (!d.carrier() && i < 60 * 20); i++) d.step(1 / 60, "home"); // home keep the ball after kick-off
    expect(d.carrier()?.side).toBe("home");
    let won = false;
    for (let i = 0; i < 60 * 6 && !won; i++) {
      d.step(1 / 60, "away");
      won = d.carrier()?.side === "away";
    }
    expect(won).toBe(true);
  });

  it("players keep their distance and turn smoothly", () => {
    const d = make();
    let maxTurn = 0;
    const before = d.agents.map((a) => a.facing);
    for (let i = 0; i < 60 * 8; i++) {
      d.step(1 / 60, i < 240 ? "home" : "away");
      d.agents.forEach((a, k) => {
        const turn = Math.abs(Math.atan2(Math.sin(a.facing - before[k]), Math.cos(a.facing - before[k])));
        if (a.kick === 0 && a.tackle === 0) maxTurn = Math.max(maxTurn, turn);
        before[k] = a.facing;
      });
    }
    expect(maxTurn).toBeLessThan(0.2); // never snaps around in one frame
    const crowded = d.agents.filter((a) => d.agents.some((b) => b !== a && Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) < 0.5));
    expect(crowded.length).toBeLessThanOrEqual(2);
  });

  it("headers and volleys: the ball is met in the air, and the replay starts from the cross", () => {
    // Find a scorer whose goal is scripted as an aerial finish (it depends on the player).
    let seen = false;
    for (let k = 1; k <= 10 && !seen; k++) {
      const d = make();
      d.play({ kind: "goal", side: "home", scorer: `Home ${k}`, penalty: false });
      let strikeY = 0;
      let aerialKick = false;
      for (let i = 0; i < 60 * 30; i++) {
        d.step(1 / 60, "home");
        const shooter = d.agents.find((a) => a.name === `Home ${k}`)!;
        if (shooter.kick > 0 && (shooter.kickKind === "header" || shooter.kickKind === "volley")) aerialKick = true;
        if (aerialKick && d.ballFast) strikeY = Math.max(strikeY, d.ball.y);
        if (i > 10 && !d.busy) break;
      }
      if (aerialKick) {
        seen = true;
        expect(strikeY).toBeGreaterThan(1.5);
        expect(d.carrier()?.side).toBe("away"); // and the match carried on with the kick-off
      }
    }
    expect(seen).toBe(true);
  });

  it("a shot straight at the keeper is caught rather than dived for", () => {
    let caught = false;
    for (let k = 1; k <= 10 && !caught; k++) {
      const d = make();
      d.play({ kind: "save", side: "home", scorer: `Home ${k}`, penalty: false });
      for (let i = 0; i < 60 * 20 && (i < 10 || d.busy); i++) {
        d.step(1 / 60, "home");
        const keeper = d.agents.find((a) => a.side === "away" && a.isKeeper)!;
        if (keeper.catching > 0) {
          caught = true;
          expect(keeper.dive).toBe(0);
        }
      }
    }
    expect(caught).toBe(true);
  });

  it("nobody shoots from far out: every chance comes from an attack in the last third", () => {
    for (const kind of ["goal", "save", "miss"] as const) {
      for (let k = 1; k <= 10; k++) {
        const d = make();
        const scorer = d.agents[k].name;
        for (let i = 0; i < 60 * (1 + (k % 4) * 2); i++) d.step(1 / 60, "home");
        d.play({ kind, side: "home", scorer, penalty: false });
        let t = 0;
        while (!d.ball.shot && t < 12) {
          d.step(1 / 60, "home");
          t += 1 / 60;
        }
        const range = Math.hypot(PITCH.halfLength - d.ball.pos.x, d.ball.pos.z);
        expect(range, `${kind} by ${scorer}`).toBeLessThan(24);
        if (d.ball.y > 1.2) expect(range, `header by ${scorer}`).toBeLessThan(12.5);
        expect(t, `${kind} by ${scorer} takes too long`).toBeLessThan(9);
      }
    }
  });

  it("lines the teams up before the match, then kicks off from the centre spot", () => {
    const d = make();
    d.lineUp();
    expect(d.liningUp).toBe(true);
    expect(d.busy).toBe(false);
    for (let i = 0; i < 120; i++) d.step(1 / 60, "home");
    for (const a of d.agents) {
      expect(a.pos.z).toBe(LINE_UP_Z);
      expect(Math.sign(a.pos.x)).toBe(a.side === "home" ? -1 : 1);
      expect(Math.hypot(a.vel.x, a.vel.z)).toBe(0);
    }
    d.start("home");
    expect(d.liningUp).toBe(false);
    const cues: string[] = [];
    let first = -1;
    for (let i = 0; i < 60 * 8 && first < 0; i++) {
      d.step(1 / 60, "home");
      cues.push(...d.takeCues());
      if (cues.includes("kick")) first = i / 60;
      else expect(Math.hypot(d.ball.pos.x, d.ball.pos.z)).toBeLessThan(1.5); // the ball waits on the spot
    }
    expect(cues[0]).toBe("whistle");
    expect(first).toBeGreaterThan(3);
    expect(d.busy).toBe(false);
  });

  it("the referee stays on the pitch, near the play, and never touches the ball", () => {
    const d = make();
    const gaps: number[] = [];
    for (let i = 0; i < 60 * 60; i++) {
      if (i === 900) d.play({ kind: "goal", side: "home", scorer: null, penalty: false });
      d.step(1 / 60, i % 2400 < 1200 ? "home" : "away");
      const r = d.referee.pos;
      expect(Math.abs(r.x)).toBeLessThan(PITCH.halfLength);
      expect(Math.abs(r.z)).toBeLessThan(PITCH.halfWidth);
      gaps.push(Math.hypot(r.x - d.ball.pos.x, r.z - d.ball.pos.z));
      expect(Math.hypot(d.referee.vel.x, d.referee.vel.z)).toBeLessThan(9);
    }
    expect(d.agents).not.toContain(d.referee);
    expect(gaps.reduce((s, x) => s + x, 0) / gaps.length).toBeLessThan(22);
  });

  it("a substitute takes over the position (and scores under their own name)", () => {
    const d = make();
    expect(d.substitute(9, d.agents[9].name, 14)).toBe(false);
    expect(d.substitute(9, "Nikos Fresh", 14)).toBe(true);
    expect(d.agents[9]).toMatchObject({ name: "Nikos Fresh", number: 14 });
    d.play({ kind: "goal", side: "home", scorer: "Nikos Fresh", penalty: false });
    for (let i = 0; i < 60 * 12 && d.camera !== "celebrate"; i++) d.step(1 / 60, "home");
    expect(d.hero?.name).toBe("Nikos Fresh");
  });

  it("every kind of scene, for every scorer, finishes (no stuck scenes)", () => {
    const kinds = ["goal", "save", "miss", "blocked"] as const;
    for (const side of ["home", "away"] as const) {
      for (const kind of kinds) {
        for (let k = 1; k <= 10; k++) {
          for (const penalty of kind === "blocked" ? [false] : [false, true]) {
            const d = make();
            // Some open play first, with possession changing hands.
            for (let i = 0; i < 60 * 3; i++) d.step(1 / 60, i % 90 < 45 ? "home" : "away");
            d.play({ kind, side, scorer: `${side === "home" ? "Home" : "Away"} ${k}`, penalty });
            let frames = 0;
            while ((frames < 5 || d.busy) && frames < 60 * 25) {
              d.step(1 / 60, side);
              frames++;
            }
            expect(d.busy, `${side} ${kind} by #${k}${penalty ? " (pen)" : ""}`).toBe(false);
          }
        }
      }
    }
  }, 30_000); // 140 full scenes: allow time when the whole suite runs in parallel

  it("a key moment waits for the player's button: the carrier drives on, nothing is decided", () => {
    const d = make();
    d.focus({ side: "home", player: "Home 9", mate: "Home 10", penalty: false });
    const cues: string[] = [];
    for (let i = 0; i < 60 * 20; i++) {
      d.step(1 / 60, "away"); // whatever the feed says, the moment holds
      cues.push(...d.takeCues());
    }
    expect(d.inFocus).toBe(true);
    expect(d.outcomes).toBe(0);
    expect(cues).not.toContain("kick"); // no shot, no pass on its own
    expect(d.carrier()?.name).toBe("Home 9");
    expect(d.carrier()!.pos.x).toBeGreaterThan(PITCH.halfLength - 24); // drove towards the box
    expect(d.busy).toBe(false); // the clock is held by the moment itself, not by a scene
  });

  it("after the call, the move plays out from where it stood (a pass, then the goal)", () => {
    const d = make();
    d.focus({ side: "home", player: "Home 9", mate: "Home 10", penalty: false });
    for (let i = 0; i < 60 * 3; i++) d.step(1 / 60, "home");
    d.play({ kind: "goal", side: "home", scorer: "Home 10", penalty: false }); // B: pass to the team-mate
    let maxX = -99;
    const cues: string[] = [];
    for (let i = 0; i < 60 * 30 && (i < 5 || d.busy); i++) {
      d.step(1 / 60, "home");
      cues.push(...d.takeCues());
      maxX = Math.max(maxX, d.ball.pos.x);
    }
    expect(cues).toContain("roar");
    expect(maxX).toBeGreaterThan(PITCH.halfLength);
    expect(d.inFocus).toBe(false);
  });

  it("a penalty waits for the kick too, and release() returns to play when nothing follows", () => {
    const d = make();
    d.focus({ side: "home", player: "Home 9", penalty: true });
    for (let i = 0; i < 60 * 10; i++) d.step(1 / 60, "home");
    expect(d.inFocus).toBe(true);
    expect(Math.hypot(d.ball.vel.x, d.ball.vel.z)).toBe(0); // the ball waits on the spot
    d.release();
    d.step(1 / 60, "home");
    expect(d.inFocus).toBe(false);
  });

  /** Steps until idle, collecting sound cues and the furthest the ball went towards the away goal. */
  const settle = (d: Director) => {
    const cues: string[] = [];
    let maxX = -99;
    for (let i = 0; i < 60 * 30 && (i < 5 || d.busy || d.inFocus); i++) {
      d.step(1 / 60, "home");
      cues.push(...d.takeCues());
      maxX = Math.max(maxX, d.ball.pos.x);
    }
    return { cues, maxX };
  };

  it("A: he sets himself at once, and the leg swings only when the result is there: nobody kicks the air", () => {
    const d = make();
    d.focus({ side: "home", player: "Home 9", mate: "Home 10", penalty: false });
    for (let i = 0; i < 60; i++) d.step(1 / 60, "home");
    d.takeCues();
    d.commit("power", true);
    const shooter = d.agents.find((a) => a.name === "Home 9")!;
    // The server takes its time: slow motion, the ball stays with him, the leg stays down.
    for (let i = 0; i < 60 * 8; i++) {
      d.step(1 / 60, "home");
      expect(d.timeScale).toBeLessThan(1);
      expect([shooter.kick, d.ball.shot]).toEqual([0, false]);
    }
    d.play({ kind: "goal", side: "home", scorer: "Home 9", penalty: false });
    let swing = 0;
    for (let i = 0; i < 60 * 2 && !d.ball.shot; i++) {
      d.step(1 / 60, "home");
      if (shooter.kick > 0) swing++;
    }
    expect(d.ball.shot).toBe(true);
    expect(swing).toBeGreaterThan(10); // a full swing, then the strike
    expect(Math.hypot(d.ball.pos.x - shooter.pos.x, d.ball.pos.z - shooter.pos.z)).toBeLessThan(1.2);
    const { cues, maxX } = settle(d);
    expect(cues).toContain("net");
    expect(maxX).toBeGreaterThan(PITCH.halfLength);
  });

  it("B: a pass; X: a skill move at once; a lost duel gives the ball away", () => {
    const pass = make();
    pass.focus({ side: "home", player: "Home 9", mate: "Home 10", penalty: false });
    pass.step(1 / 60, "home");
    pass.takeCues();
    pass.commit("pass");
    pass.play({ kind: "blocked", side: "home", scorer: "Home 9", penalty: false }); // intercepted
    settle(pass);
    for (let i = 0; i < 60 && !pass.carrier(); i++) pass.step(1 / 60, "away"); // the ball rolls on to him
    expect(pass.carrier()?.side).toBe("away");

    const skill = make();
    skill.focus({ side: "home", player: "Home 9", mate: "Home 10", penalty: false });
    skill.step(1 / 60, "home");
    skill.commit("dribble");
    expect(skill.carrier()?.skill).toBeGreaterThan(0);
    skill.play({ kind: "save", side: "home", scorer: "Home 9", penalty: false }); // got past him, then saved
    const { cues } = settle(skill);
    expect(cues).toContain("save");
  });

  it("defending: the tackle goes in at once; winning it gives us the ball", () => {
    const d = make();
    d.focus({ side: "away", player: "Away 9", defender: "Home 3", penalty: false, defend: true });
    for (let i = 0; i < 30; i++) d.step(1 / 60, "away");
    d.commit("tackle");
    expect(d.agents.find((a) => a.name === "Home 3")!.tackle).toBeGreaterThan(0);
    d.play({ kind: "blocked", side: "away", scorer: "Away 9", penalty: false });
    settle(d);
    expect(d.carrier()?.side).toBe("home");
  });

  it("penalty: A shoots the chosen corner straight away", () => {
    const d = make();
    d.focus({ side: "home", player: "Home 9", penalty: true });
    for (let i = 0; i < 30; i++) d.step(1 / 60, "home");
    d.commit("right");
    d.play({ kind: "goal", side: "home", scorer: "Home 9", penalty: true });
    for (let i = 0; i < 120 && !d.ball.shot; i++) d.step(1 / 60, "home");
    expect(d.ball.shot).toBe(true);
    expect(d.ball.vel.z).toBeGreaterThan(0); // home attacks +x: the taker's right is +z
    const { cues } = settle(d);
    expect(cues).toContain("net");
  });

  it("THE BALL NEVER MOVES BY ITSELF: every change is physics, a touch, or a cut", () => {
    const d = make();
    const copy = (b: Ball): Ball => ({ ...b, pos: { ...b.pos }, vel: { ...b.vel } });
    const script: Array<[number, () => void]> = [
      [60 * 6, () => d.play({ kind: "goal", side: "home", scorer: "Home 9", penalty: false })],
      [60 * 30, () => d.play({ kind: "save", side: "away", scorer: "Away 10", penalty: false })],
      [60 * 45, () => d.play({ kind: "miss", side: "home", scorer: "Home 8", penalty: false })],
      [60 * 55, () => d.focus({ side: "home", player: "Home 9", mate: "Home 10", penalty: false })],
      [60 * 58, () => d.commit("pass")],
      [60 * 59, () => d.play({ kind: "goal", side: "home", scorer: "Home 10", penalty: false })],
    ];
    let checked = 0, touched = 0;
    for (let i = 0; i < 60 * 80; i++) {
      for (const [at, act] of script) if (at === i) act();
      const before = copy(d.ball), touches = d.touches, cuts = d.cuts;
      d.step(1 / 60, Math.floor(i / 400) % 2 ? "away" : "home");
      if (d.touches !== touches || d.cuts !== cuts) {
        touched++;
        continue;
      }
      const expected = copy(before);
      stepBall(expected, (1 / 60) * d.timeScale);
      expect(d.ball.pos.x).toBeCloseTo(expected.pos.x, 9);
      expect(d.ball.pos.z).toBeCloseTo(expected.pos.z, 9);
      expect(d.ball.y).toBeCloseTo(expected.y, 9);
      checked++;
    }
    expect(checked).toBeGreaterThan(1000);
    expect(touched).toBeGreaterThan(50);
  });

  it("ball physics: a ground pass rolls, slows and stops where it was aimed; a lofted ball falls and bounces", () => {
    const b: Ball = restingBall({ x: 0, z: 0 });
    b.vel = { x: groundSpeedFor(20, 0.05), z: 0 };
    for (let i = 0; i < 60 * 15; i++) stepBall(b, 1 / 60);
    expect(b.pos.x).toBeGreaterThan(18.5);
    expect(b.pos.x).toBeLessThan(21.5);
    expect(Math.abs(b.vel.x)).toBeLessThan(0.01);
    const lob: Ball = restingBall({ x: 0, z: 0 });
    lob.vel = { x: 12, z: 0 };
    lob.vy = 8;
    let peak = 0, bounces = 0, wasDown = false;
    for (let i = 0; i < 60 * 6; i++) {
      stepBall(lob, 1 / 60);
      peak = Math.max(peak, lob.y);
      const down = lob.y <= BALL_REST + 1e-6;
      if (down && !wasDown && i > 0) bounces++;
      wasDown = down;
    }
    expect(peak).toBeGreaterThan(3);
    expect(bounces).toBeGreaterThanOrEqual(2);
    expect(lob.y).toBeCloseTo(BALL_REST, 5);
  });

  it("the net holds the ball; the boards stop it", () => {
    const into: Ball = restingBall({ x: PITCH.halfLength - 5, z: 0 });
    into.vel = { x: 30, z: 0 };
    for (let i = 0; i < 60 * 3; i++) stepBall(into, 1 / 60);
    expect(into.netted).toBe(true);
    expect(into.pos.x).toBeGreaterThan(PITCH.halfLength);
    expect(into.pos.x).toBeLessThan(PITCH.halfLength + 2.1);
    const wide: Ball = restingBall({ x: PITCH.halfLength - 5, z: 10 });
    wide.vel = { x: 30, z: 0 };
    for (let i = 0; i < 60 * 3; i++) stepBall(wide, 1 / 60);
    expect(wide.netted).toBe(false);
    expect(wide.pos.x).toBeLessThan(PITCH.halfLength + 4.7);
  });

  it("turns match events into the right scenes", () => {
    expect(highlightFor({ type: "goal", side: "home", player: "A", detail: "2–1 (pen)" })).toMatchObject({ kind: "goal", penalty: true, scorer: "A" });
    expect(highlightFor({ type: "save", side: "away", player: "Keeper", detail: "Denies Max Power" })).toMatchObject({ kind: "save", side: "home", scorer: "Max Power" });
    expect(highlightFor({ type: "chance", side: "home", player: "B", detail: "Tackled" })).toMatchObject({ kind: "blocked", how: "Tackled!" });
    expect(highlightFor({ type: "yellow_card", side: "home", player: "C", detail: null })).toBeNull();
  });
});
