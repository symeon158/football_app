/** For the tests: hands that do everything hands can do, always the same for the same seed. */
import { A, B, IDLE, pack, SPRINT, sweepTo, swipeAt, tapOn, X, Y } from "./controls";

export function random(seed: number) {
  let a = seed * 7919;
  return () => (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

const KEYS = [0, 0, SPRINT, A, B, B, X, X | SPRINT, Y, A | B];

/** What they do in each step. `ahead`: how much more the stick points to the right than to the left. */
export function fidget(seed: number, ahead = 0.5) {
  const dice = random(seed), side = () => dice() * 2 - 1;
  let code = IDLE;
  return (tick: number) => {
    const t = tick % 14;
    if (t === 1 || t === 8) code &= (1 << 15) - 1; // the thumb has left, the finger is up
    if (t === 0) code = pack(side() + ahead, side(), KEYS[Math.floor(dice() * KEYS.length)], dice() < 0.5 ? Math.floor(dice() * 5) : 0);
    if (t === 7 && dice() < 0.25) {
      const kind = dice(), finger = kind < 0.5 ? tapOn({ who: Math.floor(dice() * 23) - 1, ahead: dice() < 0.4, twice: dice() < 0.3 }) : kind < 0.75 ? swipeAt({ aim: side(), power: dice() }) : sweepTo({ x: side() + ahead, z: side() });
      code = (code & ((1 << 15) - 1)) | pack(0, 0, 0, Math.floor(dice() * 5), finger) & ~((1 << 10) - 1);
    }
    return code;
  };
}
