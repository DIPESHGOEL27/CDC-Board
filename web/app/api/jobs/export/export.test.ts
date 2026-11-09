import { describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ isAdmin: false }));
vi.mock("@/lib/session", () => ({
  getSessionUser: async () => ({ id: "u1", email: "s@kgpian.iitkgp.ac.in", name: "Student", isAdmin: who.isAdmin }),
}));
vi.mock("@/lib/board", () => ({ listJobs: async () => [] }));
vi.mock("@/lib/db/client", () => ({ getDb: () => ({}) }));

const { GET } = await import("./route");

describe("Excel export", () => {
  it("is for admins only", async () => {
    who.isAdmin = false;
    expect((await GET(new Request("http://x/api/jobs/export?scope=all"))).status).toBe(403);
  });

  it("gives an admin the workbook", async () => {
    who.isAdmin = true;
    const res = await GET(new Request("http://x/api/jobs/export?scope=all"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
  });
});
