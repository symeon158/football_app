/**
 * The user's hands: arrow keys and letters, a game controller, or the stick and buttons on a touch
 * screen. Whatever was used last counts; the match asks at every step what is pressed.
 */
import { A, B, pack, SPRINT, X } from "@/lib/play/controls";

export type Device = "keys" | "pad" | "touch";

const MOVES: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** A, B and X, and next to A the same three in a row: A · S · D. */
const LETTERS: Record<string, number> = { a: A, b: B, x: X, s: B, d: X };
/** Standard game controller: A, B and X as printed on it, the right shoulder and trigger to sprint. */
const PAD: readonly (readonly [number, number])[] = [[0, A], [1, B], [2, X], [5, SPRINT], [7, SPRINT]];
const PAD_START = 9, DEAD = 0.22;
/** Shorter than this is a tap (milliseconds). */
const TAP = 250;

/** What a key means. By its letter, or by its place on the keyboard when that is not a Latin letter (a Greek layout, for example). */
export function keyFor(e: { key: string; code: string }): number {
  if (e.code === "Space") return A;
  if (e.key === "Shift") return SPRINT;
  const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : "";
  return LETTERS[letter] ?? 0;
}

export type Wishes = { pause: () => void; confirm: () => void };

export class Devices {
  device: Device;
  /** The match is running: keys belong to it. Otherwise they work as usual on the page. */
  private active = false;
  /** Start or P (pause and go on), and A on a game controller while a panel is open. */
  private wishes: Wishes = { pause: () => {}, confirm: () => {} };
  private onDevice: (d: Device) => void = () => {};

  private readonly held = new Map<string, number>();
  private readonly arrows = new Set<string>();
  /** Pressed and perhaps already released since the last step: a quick tap is never lost. */
  private tapped = 0;
  private touchKeys = 0;
  private touchStick = { x: 0, z: 0 };
  /** The sprint button on the screen: under the thumb, and since when; or tapped, then he sprints until the stick is let go (or it is tapped again). */
  private sprint = { down: false, since: 0, stays: false };
  private padKeys = 0;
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
      const key = keyFor(e);
      if (!key && !MOVES[e.key]) return;
      e.preventDefault(); // no scrolling, no clicking
      this.use("keys");
      if (e.repeat) return;
      if (key) {
        this.held.set(e.code, key);
        this.tapped |= key;
      } else this.arrows.add(e.key);
    };
    const up = (e: KeyboardEvent) => {
      this.held.delete(e.code);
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
    this.tapped = this.touchKeys = 0;
    this.touchStick = { x: 0, z: 0 };
    this.sprint = { down: false, since: 0, stays: false };
  };

  /* touch */

  stick(x: number, z: number, sprint: boolean) {
    this.use("touch");
    this.touchStick = { x, z };
    if (!x && !z) this.sprint.stays = false;
    this.touchKeys = sprint ? this.touchKeys | SPRINT : this.touchKeys & ~SPRINT;
  }
  touch(key: number, down: boolean) {
    this.use("touch");
    if (down) {
      this.touchKeys |= key;
      this.tapped |= key;
    } else this.touchKeys &= ~key;
  }

  /** The sprint button: hold it, or tap it once to keep both thumbs free. Returns whether he goes on sprinting. */
  touchSprint(down: boolean, now: number): boolean {
    this.use("touch");
    const s = this.sprint;
    if (down) Object.assign(s, { down: true, since: now });
    else if (s.down) {
      s.stays = now - s.since < TAP && !s.stays;
      s.down = false;
    }
    return s.down || s.stays;
  }
  get sprinting() {
    return this.sprint.down || this.sprint.stays || (this.touchKeys & SPRINT) !== 0;
  }

  /** Once a picture: game controllers have to be asked. */
  poll() {
    this.padKeys = 0;
    this.padStick = { x: 0, z: 0 };
    let start = false;
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      for (const [i, key] of PAD) if (pad.buttons[i]?.pressed) this.padKeys |= key;
      start ||= Boolean(pad.buttons[PAD_START]?.pressed);
      const cross = (i: number) => (pad.buttons[i]?.pressed ? 1 : 0);
      let x = pad.axes[0] ?? 0, z = pad.axes[1] ?? 0;
      if (Math.hypot(x, z) < DEAD) x = z = 0;
      x += cross(15) - cross(14);
      z += cross(13) - cross(12);
      if (x || z) this.padStick = { x, z };
    }
    const now = this.padKeys | (start ? 1 << 8 : 0), fresh = now & ~this.padWas;
    this.padWas = now;
    this.spent = this.active ? this.spent & now : now;
    this.padKeys &= ~this.spent;
    if (now || this.padStick.x || this.padStick.z) this.use("pad");
    if (this.active) this.tapped |= fresh & (A | B | X);
    if (fresh & (1 << 8)) this.wishes.pause();
    else if (fresh & A && !this.active) this.wishes.confirm();
  }

  /** The input for the next step of the match. */
  read(): number {
    let x = 0, z = 0, keys = this.tapped | this.touchKeys | this.padKeys | (this.sprint.down || this.sprint.stays ? SPRINT : 0);
    this.tapped = 0;
    for (const k of this.held.values()) keys |= k;
    for (const k of this.arrows) {
      x += MOVES[k][0];
      z += MOVES[k][1];
    }
    if (!x && !z) ({ x, z } = this.device === "pad" ? this.padStick : this.touchStick);
    return pack(x, z, keys);
  }
}
