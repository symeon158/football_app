import { describe, expect, it } from "vitest";

import { friendCodeOf, spacedCode } from "./friends";

describe("friendCodeOf", () => {
  it.each(["ABCD2345", "abcd2345", " abcd 2345 ", "ABCD-2345", "https://example.test/friends/ABCD2345", "Be my friend! http://localhost:3000/friends/abcd2345 see you"])("reads %j", (text) => {
    expect(friendCodeOf(text)).toBe("ABCD2345");
  });
  it.each(["", "ABCD234", "ABCD23456", "ABCD234O", "ABCD2341", "maria_k", "https://example.test/friends/ABCD23456789", "https://example.test/leagues/ABCD2345", "ABCD2345!"])("finds none in %j", (text) => {
    expect(friendCodeOf(text)).toBeNull();
  });
  it("reads what it writes", () => expect(friendCodeOf(spacedCode("ABCD2345"))).toBe("ABCD2345"));
});
