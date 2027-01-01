/** The chat of a league, as the page keeps it (oldest first). */
export type ChatMessage = { id: number; userId: string; name: string; text: string; at: string };

/** As many are fetched at a time. */
export const CHAT_PAGE = 50;
/** As long may a message be (send_league_message checks it again). */
export const CHAT_LENGTH = 300;

/**
 * What the page has, and the newest messages as the database has them now. Those are the truth for
 * their stretch: what the page still has from there and the database doesn't has been deleted.
 */
export function withLatest(had: readonly ChatMessage[], latest: readonly ChatMessage[]): ChatMessage[] {
  if (latest.length < CHAT_PAGE) return [...latest]; // there are no others
  return [...had.filter((m) => m.id < latest[0].id), ...latest];
}

/** The ones before the first. */
export const withEarlier = (had: readonly ChatMessage[], earlier: readonly ChatMessage[]): ChatMessage[] =>
  had.length === 0 ? [...earlier] : [...earlier.filter((m) => m.id < had[0].id), ...had];

const GROUP = 5 * 60_000;
/** For each message: whether a new day begins with it, and whether its author has to be named again. */
export function layOut(list: readonly ChatMessage[]): { day: boolean; name: boolean }[] {
  return list.map((m, i) => {
    const before = list[i - 1];
    const day = !before || new Date(before.at).toDateString() !== new Date(m.at).toDateString();
    return { day, name: day || before.userId !== m.userId || Date.parse(m.at) - Date.parse(before.at) > GROUP };
  });
}
