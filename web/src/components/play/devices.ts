/**
 * The user's hands: arrow keys and letters, a game controller, or the stick, the buttons and the
 * picture itself on a touch screen. Whatever was used last counts; the match asks at every step what
 * is pressed.
 */
import { A, B, DOWN, LEFT, pack, RIGHT, SPRINT, UP, X, Y } from "@/lib/play/controls";

export type Device = "keys" | "pad" | "touch";

const MOVES: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** The names of the buttons, and the same four next to each other: A · S · D, and W above them. */
const LETTERS: Record<string, number> = { a: A, b: B, x: X, y: Y, s: B, d: X, w: Y };
/** Held together with a button they make another kick of it, as a thumb does that slides off it: up, down, and both of them to the right. */
const KINDS: Record<string, number> = { q: UP, e: DOWN };
/** Standard game controller: A, B, X and Y as printed on it, the right trigger to sprint; the two shoulder buttons are Q and E. */
const PAD: readonly (readonly [number, number])[] = [[0, A], [1, B], [2, X], [3, Y], [7, SPRINT]];
const PAD_KINDS = [4, 5], PAD_START = 9, DEAD = 0.22;
/** Nobody lets go of two keys in the same moment: for so many steps after it Q (or E) still counts. */
const LINGER = 8;

/** The letter on a key; by its place on the keyboard when that is not a Latin one (a Greek layout, for example). */
const letterOf = ({ key, code }: { key: string; code: string }) => (/^[a-z]$/i.test(key) ? key.toLowerCase() : /^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : "");
/** What a key means. */
export function keyFor(e: { key: string; code: string }): number {
  if (e.code === "Space") return A;
  if (e.key === "Shift") return SPRINT;
  return LETTERS[letterOf(e)] ?? 0;
}

/** The way a thumb went, as one of four. */
export const flickOf = ({ x, z }: { x: number; z: number }) => (Math.abs(x) > Math.abs(z) ? (x < 0 ? LEFT : RIGHT) : z < 0 ? UP : DOWN);

/**
 * A thumb that slides off to one side: it is a swipe as soon as it has gone `reach` pixels within
 * `time` milliseconds (the thumb need not leave the glass for it, and the match need not wait).
 */
export class Slide {
  private way: { x: number; y: number; t: number }[] = [];
  constructor(private readonly reach: number, private readonly time = Infinity) {}

  start(x: number, y: number, t: number) {
    this.way = [{ x, y, t }];
  }
  /** Where it went (a length of 1), or null as long as it is no swipe. */
  move(x: number, y: number, t: number): { x: number; z: number } | null {
    while (this.way.length > 1 && t - this.way[0].t > this.time) this.way.shift();
    this.way.push({ x, y, t });
    const dx = x - this.way[0].x, dy = y - this.way[0].y, d = Math.hypot(dx, dy);
    if (d < this.reach || t - this.way[0].t > this.time) return null;
    this.start(x, y, t);
    return { x: dx / d, z: dy / d };
  }
}

export type Wishes = { pause: () => void; confirm: () => void };

/** One thing the fingers on a touch screen do in one step of the match. */
type Deed = { down?: number; up?: number; keys?: number; flick?: number; stick?: { x: number; z: number }; finger?: number };

export class Devices {
  device: Device;
  /** The match is running: keys belong to it. Otherwise they work as usual on the page. */
  private active = false;
  /** Start or P (pause and go on), and A on a game controller while a panel is open. */
  private wishes: Wishes = { pause: () => {}, confirm: () => {} };
  private onDevice: (d: Device) => void = () => {};

  private readonly held = new Map<string, number>();
  private readonly arrows = new Set<string>();
  private readonly kinds = new Map<string, number>();
  /** Pressed and perhaps already released since the last step: a quick tap is never lost. */
  private tapped = 0;
  private kind = { flick: 0, left: 0 };
  /** What the fingers have done since the last step, in order: every step takes one. (The same twice in a row needs a step in between, or it would be one and the same.) */
  private deeds: Deed[] = [];
  private before: Deed | undefined;
  private touchKeys = 0;
  private touchStick = { x: 0, z: 0 };
  /** Sprinting: with the stick far out, or with the button for it. */
  private far = false;
  private running = false;
  private padKeys = 0;
  private padKind = 0;
  private padStick = { x: 0, z: 0 };
  private padWas = 0;
  /** Buttons that answered a panel: they mean nothing to the match until they are let go. */
  private spent = 0;

  constructor(first: Device) {
    this.device = first;
  }

  private use(d: Device) {
    if (this.device === d) return;
    this.device = d;
    this.onDevice(d);
  }

  /** Whether the match has the user's hands right now, and what to do about "pause" and "yes". */
  serve(active: boolean, wishes: Wishes) {
    if (this.active && !active) this.release();
    this.active = active;
    this.wishes = wishes;
  }

  /** Listens to the page (and says when the user takes up another device); returns the way to stop. */
  listen(onDevice: (d: Device) => void): () => void {
    this.onDevice = onDevice;
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement && e.target.type === "text") return; // (somebody is writing)
      if (e.code === "KeyP" || e.key === "Escape") {
        if (!e.repeat) this.wishes.pause();
        return;
      }
      if (!this.active) return;
      const key = keyFor(e), kind = KINDS[letterOf(e)];
      if (!key && !kind && !MOVES[e.key]) return;
      e.preventDefault(); // no scrolling, no clicking
      this.use("keys");
      if (e.repeat) return;
      if (key) {
        this.held.set(e.code, key);
        this.tapped |= key;
      } else if (kind) this.kinds.set(e.code, kind);
      else this.arrows.add(e.key);
    };
    const up = (e: KeyboardEvent) => {
      this.held.delete(e.code);
      this.kinds.delete(e.code);
      this.arrows.delete(e.key);
      if (e.key === "Shift") for (const [code, k] of this.held) if (k === SPRINT) this.held.delete(code);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", this.release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", this.release);
    };
  }

  /** Lets go of everything (another window, a panel). */
  release = () => {
    this.held.clear();
    this.arrows.clear();
    this.kinds.clear();
    this.tapped = this.touchKeys = 0;
    this.kind = { flick: 0, left: 0 };
    this.deeds = [];
    this.touchStick = { x: 0, z: 0 };
    this.far = this.running = false;
  };

  /* touch */

  stick(x: number, z: number, sprint: boolean) {
    this.use("touch");
    this.touchStick = { x, z };
    this.far = sprint;
  }
  /** A button goes down, or the thumb leaves it: straight up, or to one side (`flick`). */
  touch(key: number, down: boolean, flick = 0) {
    this.use("touch");
    this.deeds.push(down ? { down: key } : { up: key, flick });
  }
  /** The button for sprints: held. */
  run(down: boolean) {
    this.use("touch");
    this.running = down;
  }
  /** … tapped, or swiped that way: a skill move with the ball, a tackle without it. */
  skill(way: { x: number; z: number } | null) {
    this.use("touch");
    this.deeds.push(way ? { keys: X, stick: way, flick: flickOf(way) } : { keys: X });
  }
  /** A finger on the picture: `code` says what it did there (see `controls.ts`). */
  point(code: number, flick = 0) {
    this.use("touch");
    this.deeds.push({ finger: code, flick });
  }
  get sprinting() {
    return this.running || this.far;
  }

  /** Once a picture: game controllers have to be asked. */
  poll() {
    this.padKeys = this.padKind = 0;
    this.padStick = { x: 0, z: 0 };
    let start = false;
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      const on = (i: number) => Boolean(pad.buttons[i]?.pressed);
      for (const [i, key] of PAD) if (on(i)) this.padKeys |= key;
      const [up, down] = PAD_KINDS.map(on);
      this.padKind ||= up && down ? RIGHT : up ? UP : down ? DOWN : 0;
      start ||= on(PAD_START);
      let x = pad.axes[0] ?? 0, z = pad.axes[1] ?? 0;
      if (Math.hypot(x, z) < DEAD) x = z = 0;
      x += Number(on(15)) - Number(on(14));
      z += Number(on(13)) - Number(on(12));
      if (x || z) this.padStick = { x, z };
    }
    const now = this.padKeys | (start ? 1 << 8 : 0), fresh = now & ~this.padWas;
    this.padWas = now;
    this.spent = this.active ? this.spent & now : now;
    this.padKeys &= ~this.spent;
    if (now || this.padStick.x || this.padStick.z) this.use("pad");
    if (this.active) this.tapped |= fresh & (A | B | X | Y);
    if (fresh & (1 << 8)) this.wishes.pause();
    else if (fresh & A && !this.active) this.wishes.confirm();
  }

  /** Q, E or both of them (also for a moment after they have been let go). */
  private kindNow() {
    const held = [...this.kinds.values()], up = held.includes(UP), down = held.includes(DOWN), now = this.padKind || (up && down ? RIGHT : up ? UP : down ? DOWN : 0), k = this.kind;
    // (Of two keys one always goes up first: that is still both of them.)
    if (now && !(k.flick === RIGHT && now !== RIGHT && k.left > 0)) this.kind = { flick: now, left: LINGER };
    else if (k.left > 0) k.left--;
    return this.kind.left > 0 ? this.kind.flick : 0;
  }

  /** The input for the next step of the match. */
  read(): number {
    const next = this.deeds[0], deed = next && ((next.finger && this.before?.finger) || (next.keys && this.before?.keys)) ? undefined : this.deeds.shift();
    this.before = deed;
    if (deed?.down) this.touchKeys |= deed.down;
    if (deed?.up) this.touchKeys &= ~deed.up;
    let x = 0, z = 0, keys = this.tapped | this.touchKeys | this.padKeys | (deed?.keys ?? 0) | (this.sprinting ? SPRINT : 0);
    this.tapped = 0;
    for (const k of this.held.values()) keys |= k;
    for (const k of this.arrows) {
      x += MOVES[k][0];
      z += MOVES[k][1];
    }
    if (!x && !z) ({ x, z } = this.device === "pad" ? this.padStick : this.touchStick);
    if (deed?.stick) ({ x, z } = deed.stick);
    return pack(x, z, keys, this.kindNow() || deed?.flick, deed?.finger);
  }
}
