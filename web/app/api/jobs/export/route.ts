import { listJobs } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { buildJobsWorkbook } from "@/lib/export/jobsWorkbook";
import { getSessionUser } from "@/lib/session";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const eligibleOnly = new URL(req.url).searchParams.get("scope") === "eligible";
  const all = await listJobs(getDb(), user.id);
  const rows = eligibleOnly ? all.filter((j) => j.sighted || j.starred) : all;
  const buffer = await buildJobsWorkbook(rows);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="cdc_jobs_${stamp}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
