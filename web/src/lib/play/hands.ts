import type { Side, Vec } from "../match3d/director";
import { A, B, GONE, IDLE, unpack, X, Y, type Swipe, type Tap } from "./controls";
import { len, unit } from "./maths";
import { other } from "./team";

/** What a user wants done with the ball: said with a button (when it is let go), or with a finger on the pitch. */
export type Order = {
  /** A: towards the goal. B: to a team-mate. Y: into the space in front of one. */
  key: number;
  /** For how long the button was held (seconds), and the way the thumb left it (UP, DOWN …: another kind of the same kick). */
  t: number;
  flick: number;
  /** The finger was on this man (index); or it drew a line, to there between the posts (−1 … 1 along z), or simply that way. */
  who?: number;
  aim?: number;
  way?: Vec;
};

/**
 * Everything the match knows about one user: what their hands do right now, and which player of
 * their side they have. A match against the computer has one of these (home), a live match between
 * two people one for each side, and friends in the same team one each.
 */
export class Hands {
  /** The player under control (index), and the team-mate the next pass goes to (−1 when none). */
  me: number;
  mate = -1;
  /** Where the stick points, which buttons are down, and which of them have changed in this step. */
  stick: Vec = { x: 0, z: 0 };
  keys = 0;
  pressed = 0;
  released = 0;
  /** The way a thumb leaves a button; and what a finger has just done on the pitch. */
  flick = 0;
  tap: Tap | null = null;
  swipe: Swipe | null = null;
  sweep: Vec | null = null;
  private finger = false;
  /** The button that is being held for power; and the kick that waits for a ball on its way. */
  charge: { key: number; t: number } | null = null;
  queued: (Order & { till: number }) | null = null;
  /** The stick (not the plan) moves the player in this step. */
  steered = false;
  /** When the game gave this user another man; whether they have moved him since; and where the stick pointed at that moment. */
  switched = 0;
  used = false;
  carried: Vec | null = null;
  /** When this side lost the ball. */
  lost = 0;
  /** Without the ball: when they last asked for a tackle, and until when he goes for the man on the ball by himself; … */
  struck = -9;
  mark = 0;
  /** … until when team-mates go in hard, too; and until when the goalkeeper comes out. */
  urge = 0;
  rush = 0;
  /** A penalty against them: the side the finger has shown the goalkeeper (x in the picture). */
  lean = 0;
  /** Playing one man for the whole match (`pro`): when the stick last moved him, … */
  led = -9;
  /** … that he wants the ball, now: to his feet, or in front of him. */
  call: { ahead: boolean; till: number } | null = null;
  /** When he last called in vain. */
  missed = -9;
  /** Friends in one team: this one is away (the computer plays the man meanwhile), or was sent off and there was nobody left to play. */
  gone = false;
  benched = false;
  /** Has asked to go on (past a celebration, a replay, the break). */
  onward = false;
  readonly foe: Side;

  /** `first`: the index of the man they have at first. `pro`: that one stays theirs, and the computer plays the others (until he is sent off). */
  constructor(readonly side: Side, first: number, public pro = false) {
    this.me = first;
    this.foe = other(side);
  }

  /** Takes in the input of one step. */
  read(code = IDLE) {
    this.gone = code === GONE;
    const { x, z, keys, flick, tap, swipe, sweep } = unpack(this.gone ? IDLE : code);
    this.pressed = keys & ~this.keys;
    this.released = this.keys & ~keys;
    this.keys = keys;
    this.flick = flick;
    this.stick = { x, z };
    // What a finger does counts once.
    const finger = tap !== null || swipe !== null || sweep !== null, fresh = finger && !this.finger;
    this.finger = finger;
    this.tap = fresh ? tap : null;
    this.swipe = fresh ? swipe : null;
    this.sweep = fresh ? sweep : null;
  }

  /** There is somebody, and there is somebody to play. */
  get there() {
    return !this.gone && !this.benched;
  }

  /** One of the buttons has just gone down, or a finger has touched the pitch. */
  get tapped() {
    return (this.pressed & (A | B | X | Y)) !== 0 || this.tap !== null || this.swipe !== null || this.sweep !== null;
  }

  /** Where the stick points, or null. */
  pointing(): Vec | null {
    return len(this.stick.x, this.stick.z) > 0.2 ? unit(this.stick.x, this.stick.z) : null;
  }
  /** Whatever was about to be kicked is off. */
  drop() {
    this.charge = this.queued = null;
  }
}
