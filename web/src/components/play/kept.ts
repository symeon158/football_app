/**
 * A match that counts is kept on this device while it is played: after a reload, a lost connection
 * or an update of the site it goes on where it was. Only what was pressed is kept (`Tape`).
 */
import { Tape } from "@/lib/play/controls";
import { PLAY_VERSION } from "@/lib/play/record";

const PREFIX = "fl-match-";
/** Matches nobody came back to are thrown away after this long (milliseconds). */
const OLD = 3 * 24 * 60 * 60 * 1000;

type Entry = { version: string; tape: string; at: number };

const read = (key: string): Entry | null => {
  try {
    const e = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Entry> | null;
    return typeof e?.tape === "string" && typeof e.version === "string" ? { version: e.version, tape: e.tape, at: Number(e.at) || 0 } : null;
  } catch {
    return null;
  }
};

export function keep(id: string, tape: Tape) {
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify({ version: PLAY_VERSION, tape: tape.toString(), at: Date.now() } satisfies Entry));
  } catch {
    /* private mode, or no room: then the match just can't be taken up again */
  }
}

export function forget(id: string) {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    /* see above */
  }
}

/** What has been played of this match so far. `updated`: it was begun with an older version of the game, whose tape means nothing now. */
export function kept(id: string): { tape: Tape | null; updated: boolean } {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX) && Date.now() - (read(key)?.at ?? 0) > OLD) localStorage.removeItem(key);
  } catch {
    return { tape: null, updated: false };
  }
  const e = read(PREFIX + id);
  if (!e) return { tape: null, updated: false };
  return e.version === PLAY_VERSION ? { tape: Tape.from(e.tape), updated: false } : { tape: null, updated: true };
}
