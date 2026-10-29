import { desc } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { uploads } from "@/lib/db/schema";
import { formatIst } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { BanButton, DeleteAccountButton, RevertButton } from "./AdminActions";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/");
  const recent = await getDb().select().from(uploads).orderBy(desc(uploads.receivedAt)).limit(200);

  return (
    <>
      <section className="page-head">
        <h1>Uploads</h1>
        <p className="muted">Last 200 contributions. Reverting removes only rows an upload introduced.</p>
      </section>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>When (IST)</th>
              <th>Kind</th>
              <th>Result</th>
              <th>New / updated</th>
              <th>Contributor</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {recent.map((u) => (
              <tr key={u.id}>
                <td className="mono">{formatIst(u.receivedAt)}</td>
                <td>{u.kind}</td>
                <td>
                  <span className={`badge ${u.result === "accepted" ? "open" : "closed"}`}>{u.result}</span>
                  {u.reason && <div className="small muted">{u.reason}</div>}
                </td>
                <td className="mono">
                  {u.counts.new} / {u.counts.updated}
                </td>
                <td className="mono small">{u.userId.slice(0, 10)}…</td>
                <td>
                  {u.result === "accepted" && <RevertButton uploadId={u.id} />}
                  <DeleteAccountButton userId={u.userId} />
                  <BanButton userId={u.userId} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
