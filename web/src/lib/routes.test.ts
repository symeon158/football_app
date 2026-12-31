import { describe, expect, it } from "vitest";

import { ACCOUNT_NAV, MAIN_NAV } from "./navigation";
import { isAuthPath, isProtectedPath, safeNextPath } from "./routes";

describe("isProtectedPath", () => {
  it.each(["/dashboard", "/team/abc", "/marketplace", "/settings", "/leagues/abc", "/reset-password"])("protects %s", (p) => {
    expect(isProtectedPath(p)).toBe(true);
  });
  it("protects every page of the menu", () => {
    for (const { href } of [...MAIN_NAV, ...ACCOUNT_NAV]) expect(isProtectedPath(href), href).toBe(true);
  });
  it.each(["/", "/login", "/signup", "/forgot-password", "/auth/confirm", "/dashboards-public"])("leaves %s public", (p) => {
    expect(isProtectedPath(p)).toBe(false);
  });
});

describe("isAuthPath", () => {
  it("detects auth pages", () => {
    expect(isAuthPath("/login")).toBe(true);
    expect(isAuthPath("/signup")).toBe(true);
    expect(isAuthPath("/forgot-password")).toBe(true);
    expect(isAuthPath("/reset-password")).toBe(false); // needs the recovery session
    expect(isAuthPath("/dashboard")).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("allows same-site paths", () => {
    expect(safeNextPath("/team/123?tab=bench")).toBe("/team/123?tab=bench");
  });
  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "/ok\r\nSet-Cookie: x=y",
    null,
    42,
  ])("blocks open redirect %j", (next) => {
    expect(safeNextPath(next)).toBe("/dashboard");
  });
});
