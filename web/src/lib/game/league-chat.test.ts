import { describe, expect, it } from "vitest";

import { CHAT_PAGE, layOut, withEarlier, withLatest, type ChatMessage } from "./league-chat";

const msg = (id: number, userId = "a", at = new Date(2027, 0, 1, 12, 0, id).toISOString()): ChatMessage => ({ id, userId, name: userId, text: `m${id}`, at });
const row = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(from + i));
const ids = (list: ChatMessage[]) => list.map((m) => m.id);

describe("the chat of a league", () => {
  it("takes the newest as they are: what is missing there has been deleted", () => {
    expect(ids(withLatest(row(1, 3), [msg(1), msg(3), msg(4)]))).toEqual([1, 3, 4]);
    expect(withLatest(row(1, 3), [])).toEqual([]);
  });
  it("keeps the older ones that were fetched before", () => {
    const latest = row(41, 40 + CHAT_PAGE).filter((m) => m.id !== 60).concat(msg(41 + CHAT_PAGE));
    expect(latest).toHaveLength(CHAT_PAGE);
    const now = ids(withLatest(row(1, 89), latest));
    expect(now.slice(0, 41)).toEqual(ids(row(1, 41)));
    expect(now).not.toContain(60);
    expect(now.at(-1)).toBe(91);
    expect(new Set(now).size).toBe(now.length);
  });
  it("puts earlier ones in front, each once", () => {
    expect(ids(withEarlier(row(5, 7), row(2, 5)))).toEqual([2, 3, 4, 5, 6, 7]);
    expect(ids(withEarlier([], row(1, 2)))).toEqual([1, 2]);
  });
  it("names the author again after somebody else, after a while, and on a new day", () => {
    const at = (d: number, h: number, m: number) => new Date(2027, 0, d, h, m).toISOString();
    const list = [msg(1, "a", at(1, 12, 0)), msg(2, "a", at(1, 12, 1)), msg(3, "b", at(1, 12, 2)), msg(4, "b", at(1, 12, 9)), msg(5, "b", at(2, 0, 1))];
    expect(layOut(list).map((l) => l.name)).toEqual([true, false, true, true, true]);
    expect(layOut(list).map((l) => l.day)).toEqual([true, false, false, false, true]);
  });
});
