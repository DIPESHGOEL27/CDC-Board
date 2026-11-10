import { listJobs } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { buildJobsWorkbook } from "@/lib/export/jobsWorkbook";
import { getSessionUser } from "@/lib/session";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * ?scope=open (open listings) | eligible (seen by my extension or starred) | all (default).
 * ?dept= fills the "Eligibility / Notes" column for that department.
 */
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  // The whole board as a file is an admin tool; students browse it on the Jobs page.
  if (!user.isAdmin) return Response.json({ error: "forbidden" }, { status: 403 });

  const params = new URL(req.url).searchParams;
  const scope = params.get("scope");
  const myDepartment = (params.get("dept") ?? "").slice(0, 120);
  const all = await listJobs(getDb(), user.id, new Date(), { full: true });
  const rows =
    scope === "eligible"
      ? all.filter((j) => j.sighted || j.starred)
      : scope === "open"
        ? all.filter((j) => j.status === "open")
        : all;
  const buffer = await buildJobsWorkbook(rows, { myDepartment });
  const stamp = new Date().toISOString().slice(0, 10);
  const name = scope === "open" ? "cdc_open_listings" : "cdc_jobs";
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${name}_${stamp}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
