import { describe, expect, it } from "vitest";
import { config } from "./proxy";

// The matcher as Next applies it: a path it matches needs a session cookie.
const needsSignIn = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

describe("which pages need signing in", () => {
  it("keeps the shared pages public: sign-in, the setup guide, privacy and support", () => {
    for (const path of ["/sign-in", "/guide", "/privacy", "/support"]) expect(needsSignIn(path)).toBe(false);
  });

  it("keeps the board itself behind sign-in", () => {
    for (const path of ["/", "/jobs", "/my", "/schedule", "/setup", "/admin"]) expect(needsSignIn(path)).toBe(true);
  });
});
