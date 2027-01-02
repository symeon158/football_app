/** How long somebody plays today, as the database tells it (supabase/migrations/20270102000100_play_time.sql). */
export type PlayTime = {
  /** Today's question has its answer. */
  chosen: boolean;
  /** For the whole day; null is no limit. */
  minutes: number | null;
  /** Seconds. */
  used: number;
  /** The 15 minutes more, once a day, are still there. */
  more: boolean;
  /** A parent has laid a code over it, and `max` minutes are the most for a day without it. */
  code: boolean;
  max: number | null;
};

const USUAL = [30, 60, 120];
/** What a parent can choose as the most for a day. */
export const MAXIMA = [15, 30, 45, 60, 90, 120, 180, 240];
/** What a parent can add to a single day. */
export const EXTRA = [15, 30, 60];
const WARN_AT = [5, 10];

/** The answers to "How long will you play today?"; null is no limit, which a parent's code rules out. */
export const choicesFor = (max: number | null): (number | null)[] => (max === null ? [...USUAL, null] : [...USUAL.filter((m) => m < max), max]);

export function inWords(minutes: number) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  const hours = `${h} ${h === 1 ? "hour" : "hours"}`, rest = `${m} ${m === 1 ? "minute" : "minutes"}`;
  return h === 0 ? rest : m === 0 ? hours : `${hours} ${rest}`;
}

/** `here`: seconds this device has counted and not told yet. Null: no limit, or not asked yet. */
export const secondsLeft = (t: PlayTime | null, here = 0) => (t?.chosen && t.minutes !== null ? t.minutes * 60 - t.used - here : null);

/** Full minutes played today. Chosen as the time for the day it means: enough. (The database counts the same way.) */
export const minutesPlayed = (t: PlayTime) => Math.floor(t.used / 60);

/** What to say when the time left has gone from `before` to `now` seconds. */
export function warning(before: number | null, now: number | null, playing: boolean): string | null {
  if (before === null || now === null) return null;
  if (now <= 0) return before > 0 && playing ? "Your time for today is up. Play this match to its end!" : null;
  return WARN_AT.some((m) => before > m * 60 && now <= m * 60) ? `${inWords(Math.ceil(now / 60))} left today.` : null;
}
