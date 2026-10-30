import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyErpResponse } from "./classify";

const read = (name: string) =>
  readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), "utf8");

describe("classifyErpResponse", () => {
  it.each([
    ["notices.xml", "notices_grid"],
    ["jobs.xml", "jobs_grid"],
    ["job-detail.html", "job_detail"],
    ["login.html", "no_session"],
  ])("classifies %s as %s", (file, expected) => {
    expect(classifyErpResponse(read(file))).toBe(expected);
  });

  it("classifies an empty or unrelated body as unknown", () => {
    expect(classifyErpResponse("")).toBe("unknown");
    expect(classifyErpResponse("<html><body>Service unavailable</body></html>")).toBe("unknown");
  });
});

describe("notice pages", () => {
  it("recognises ERP's ShowContent notice page", () => {
    expect(classifyErpResponse(read("notice-detail.html"))).toBe("notice_detail");
  });
});
