import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { uploads, user as users } from "@/lib/db/schema";
import { formatIst } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { BanButton, DeleteAccountButton, RevertButton } from "./AdminActions";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/");
  // Contributors are fellow students signed in with their institute account: show who, not an internal ID.
  const recent = await getDb()
    .select({ upload: uploads, email: users.email, name: users.name })
    .from(uploads)
    .leftJoin(users, eq(users.id, uploads.userId))
    .orderBy(desc(uploads.receivedAt))
    .limit(200);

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
            {recent.map(({ upload: u, email, name }) => (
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
                <td className="small">
                  {email ? (
                    <>
                      <a href={`mailto:${email}`}>{email}</a>
                      {name && <div className="muted">{name}</div>}
                    </>
                  ) : (
                    <span className="muted" title={u.userId}>
                      Account deleted
                    </span>
                  )}
                </td>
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
