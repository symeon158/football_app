import { afterEach, describe, expect, it, vi } from "vitest";

import { A, B, DOWN, IDLE, LEFT, RIGHT, SPRINT, sweepTo, tapOn, unpack, UP, X, Y } from "@/lib/play/controls";

import { Devices, flickOf, keyFor, Slide } from "./devices";

const wishes = () => ({ pause: vi.fn(), confirm: vi.fn() });
/** The next steps of the match, as it sees them. */
const steps = (d: Devices, n: number) => Array.from({ length: n }, () => unpack(d.read()));
afterEach(() => vi.unstubAllGlobals());

describe("game controller", () => {
  const plug = () => {
    const pad = { connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
    vi.stubGlobal("navigator", { getGamepads: () => [pad] });
    return pad;
  };

  it("a button that answers a panel does nothing in the match until it is pressed again", () => {
    const pad = plug(), devices = new Devices("pad"), wishes = { pause: vi.fn(), confirm: vi.fn(() => devices.serve(true, wishes)) };
    const keys = () => {
      devices.poll();
      return unpack(devices.read()).keys;
    };
    devices.serve(false, wishes);
    pad.buttons[0].pressed = true;
    expect(keys()).toBe(0);
    expect(wishes.confirm).toHaveBeenCalledTimes(1);
    expect(keys()).toBe(0); // still held
    pad.buttons[0].pressed = false;
    expect(keys()).toBe(0);
    pad.buttons[0].pressed = true;
    expect(keys()).toBe(A);
  });

  it("has all four buttons, and the shoulder buttons for other kinds of kicks", () => {
    const pad = plug(), d = new Devices("pad");
    d.serve(true, wishes());
    const press = (...on: number[]) => {
      pad.buttons.forEach((b, i) => (b.pressed = on.includes(i)));
      d.poll();
      return unpack(d.read());
    };
    expect([0, 1, 2, 3, 7].map((i) => press(i).keys)).toEqual([A, B, X, Y, SPRINT]);
    expect(press(0, 4)).toMatchObject({ keys: A, flick: UP });
    expect(press(4)).toMatchObject({ keys: 0, flick: UP }); // the button is let go: this is when it counts
    for (let i = 0; i < 20; i++) press();
    expect(press(1, 5)).toMatchObject({ keys: B, flick: DOWN });
    expect(press(1, 4, 5)).toMatchObject({ keys: B, flick: RIGHT });
  });
});

describe("keyboard", () => {
  it("knows the buttons by their letters, also with Shift held", () => {
    expect(keyFor({ key: "a", code: "KeyA" })).toBe(A);
    expect(keyFor({ key: "B", code: "KeyB" })).toBe(B);
    expect(keyFor({ key: "x", code: "KeyX" })).toBe(X);
    expect(keyFor({ key: "y", code: "KeyY" })).toBe(Y);
    expect(["s", "d", "w"].map((k) => keyFor({ key: k, code: `Key${k.toUpperCase()}` }))).toEqual([B, X, Y]);
    expect(keyFor({ key: " ", code: "Space" })).toBe(A);
    expect(keyFor({ key: "Shift", code: "ShiftLeft" })).toBe(SPRINT);
    expect(keyFor({ key: "q", code: "KeyQ" })).toBe(0);
  });

  it("works with a Greek layout, and on a French keyboard the letter counts, not its place", () => {
    expect(keyFor({ key: "α", code: "KeyA" })).toBe(A);
    expect(keyFor({ key: "β", code: "KeyB" })).toBe(B);
    expect(keyFor({ key: "χ", code: "KeyX" })).toBe(X);
    expect(keyFor({ key: "ς", code: "KeyW" })).toBe(Y);
    expect(keyFor({ key: "a", code: "KeyQ" })).toBe(A);
    expect(keyFor({ key: "q", code: "KeyA" })).toBe(0);
  });

  /** A page with somebody at its keyboard. */
  const type = () => {
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    vi.stubGlobal("HTMLInputElement", class {});
    const d = new Devices("keys"), say = (type: string) => (code: string) => {
      const e = Object.assign(new Event(type, { cancelable: true }), { code, key: code.startsWith("Key") ? code[3].toLowerCase() : code, repeat: false, ctrlKey: false, metaKey: false, altKey: false });
      page.dispatchEvent(e);
      return e.defaultPrevented;
    };
    d.serve(true, wishes());
    d.listen(() => {});
    return { d, down: say("keydown"), up: say("keyup") };
  };

  it("Q and E make another kind of the same kick, both together a third one, whichever of the keys goes up first", () => {
    for (const [held, flick] of [[["KeyQ"], UP], [["KeyE"], DOWN], [["KeyQ", "KeyE"], RIGHT]] as const) for (const first of [true, false]) {
      const { d, down, up } = type();
      for (const k of held) expect(down(k)).toBe(true);
      down("KeyS");
      expect(steps(d, 4).at(-1)).toMatchObject({ keys: B, flick });
      if (first) up(held[0]);
      steps(d, 3);
      up("KeyS");
      expect(steps(d, 1)[0]).toMatchObject({ keys: 0, flick });
      for (const k of held) up(k);
      expect(steps(d, 12).at(-1)).toMatchObject({ flick: 0 });
    }
  });

  it("never loses a quick tap, and lets go of everything when the match stops", () => {
    const { d, down, up } = type();
    down("KeyW");
    up("KeyW");
    expect(steps(d, 2).map((s) => s.keys)).toEqual([Y, 0]);
    down("KeyA");
    down("ArrowLeft");
    down("KeyQ");
    expect(steps(d, 1)[0]).toMatchObject({ x: -1, keys: A, flick: UP });
    d.serve(false, wishes());
    expect(d.read()).toBe(IDLE);
    expect(down("KeyA")).toBe(false); // it belongs to the page again
  });
});

describe("the touch screen", () => {
  const touch = () => {
    const d = new Devices("touch");
    d.serve(true, wishes());
    return d;
  };

  it("a button is down for at least one step, and the way the thumb leaves it counts in the step in which it does", () => {
    const d = touch();
    d.touch(A, true);
    d.touch(A, false);
    expect(steps(d, 3).map((s) => [s.keys, s.flick])).toEqual([[A, 0], [0, 0], [0, 0]]);
    d.touch(B, true);
    expect(steps(d, 20).every((s) => s.keys === B)).toBe(true); // held for power
    d.touch(B, false, UP);
    expect(steps(d, 2).map((s) => [s.keys, s.flick])).toEqual([[0, UP], [0, 0]]);
  });

  it("the big button sprints while it is held; tapped it is X, swiped X that way, and the man goes on as before", () => {
    const d = touch();
    d.stick(0, 1, false);
    d.run(true);
    expect(d.sprinting).toBe(true);
    expect(steps(d, 1)[0]).toMatchObject({ z: 1, keys: SPRINT });
    d.skill({ x: -1, z: 0 });
    expect(steps(d, 2)).toMatchObject([{ x: -1, z: 0, keys: X | SPRINT, flick: LEFT }, { x: 0, z: 1, keys: SPRINT, flick: 0 }]);
    d.run(false);
    d.skill(null);
    d.skill(null);
    expect(steps(d, 4).map((s) => s.keys)).toEqual([X, 0, X, 0]); // two taps are two
    d.stick(1, 0, true); // far out with the stick he sprints, too
    expect(steps(d, 1)[0]).toMatchObject({ x: 1, keys: SPRINT });
    expect(d.sprinting).toBe(true);
  });

  it("what fingers do on the picture comes one after the other, each of them for one step, with a step in between", () => {
    const d = touch(), tap = tapOn({ who: 7, ahead: false, twice: false }), twice = tapOn({ who: 7, ahead: false, twice: true });
    d.point(tap);
    d.point(twice);
    d.point(sweepTo({ x: 0, z: 1 }), DOWN);
    const seen = steps(d, 6);
    expect(seen.map((s) => s.tap?.twice ?? (s.sweep ? "line" : null))).toEqual([false, null, true, null, "line", null]);
    expect(seen[4]).toMatchObject({ flick: DOWN, sweep: { x: 0, z: 1 } });
    d.point(tap);
    d.release();
    expect(d.read()).toBe(IDLE);
  });

  it("says that the user has a touch screen as soon as they use it", () => {
    vi.stubGlobal("window", new EventTarget());
    const d = new Devices("keys"), heard: string[] = [];
    d.listen((x) => heard.push(x));
    d.point(IDLE);
    d.stick(1, 0, false);
    expect(heard).toEqual(["touch"]);
  });
});

describe("a thumb that slides off a button", () => {
  it("has swiped as soon as it is far enough, in one of four directions", () => {
    const s = new Slide(30);
    s.start(100, 100, 0);
    expect(s.move(110, 100, 20)).toBeNull();
    const way = s.move(128, 88, 900)!; // (however long it was held)
    expect(Math.hypot(way.x, way.z)).toBeCloseTo(1);
    expect(flickOf(way)).toBe(RIGHT);
    expect([{ x: 0, z: -1 }, { x: 0.2, z: 1 }, { x: -1, z: 0.4 }].map(flickOf)).toEqual([UP, DOWN, LEFT]);
  });

  it("on the button that is held for long only a quick movement counts, and the next one from where it ended", () => {
    const s = new Slide(30, 170);
    s.start(0, 0, 0);
    for (let t = 20; t <= 1000; t += 20) expect(s.move(t / 20, 0, t)).toBeNull(); // the thumb wanders
    expect(s.move(50, 40, 1040)).not.toBeNull();
    expect(s.move(52, 42, 1060)).toBeNull();
    expect(flickOf(s.move(52, 0, 1120)!)).toBe(UP);
  });
});
