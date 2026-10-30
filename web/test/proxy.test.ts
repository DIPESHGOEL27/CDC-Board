import { describe, expect, it } from "vitest";
import { config } from "@/proxy";

// The sign-in redirect runs on every path the matcher matches; the Chrome Web Store listings link to some pages,
// which must open without signing in.
const guarded = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));

describe("sign-in redirect", () => {
  it("leaves the pages the store listings link to public", () => {
    for (const path of ["/support", "/privacy", "/privacy/easyerp", "/sign-in", "/icons/logo-192.png", "/favicon.ico"]) {
      expect(guarded(path), path).toBe(false);
    }
  });

  it("still sends signed-out visitors of the board to sign in", () => {
    for (const path of ["/", "/jobs", "/notices", "/alerts", "/extension", "/admin"]) {
      expect(guarded(path), path).toBe(true);
    }
  });
});
