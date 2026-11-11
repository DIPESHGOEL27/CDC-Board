import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listUsers } from "@/lib/admin/users";
import { getDb } from "@/lib/db/client";
import { formatIst } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { BanButton, DeleteAccountButton } from "./AdminActions";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const me = await requireUser();
  if (!me.isAdmin) redirect("/");
  const now = new Date();
  // Fellow students signed in with their institute account: show who they are, not an internal ID.
  const users = await listUsers(getDb(), now);
  const online = users.filter((u) => u.extensionOnline).length;
  const withAlerts = users.filter((u) => u.hasAlerts).length;

  return (
    <>
      <section className="page-head">
        <h1>Users</h1>
        <p className="muted">
          {users.length} signed up · {online} extension{online === 1 ? "" : "s"} syncing now · {withAlerts} with app alerts on
        </p>
      </section>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Student</th>
              <th>Last active (IST)</th>
              <th>Extension</th>
              <th className="hide-sm">Alerts</th>
              <th className="hide-sm">Joined</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td className="small">
                  <a href={`mailto:${u.email}`}>{u.email}</a>
                  {u.name && <div className="muted">{u.name}</div>}
                </td>
                <td className="mono">{u.lastSeenAt ? formatIst(u.lastSeenAt) : "—"}</td>
                <td>
                  {u.extensionOnline ? (
                    <span className="badge open">syncing</span>
                  ) : u.hasExtension ? (
                    <span className="badge upcoming">connected, idle</span>
                  ) : (
                    <span className="muted small">none</span>
                  )}
                </td>
                <td className="hide-sm">{u.hasAlerts ? <span className="badge open">on</span> : <span className="muted small">off</span>}</td>
                <td className="mono hide-sm">{formatIst(u.joinedAt)}</td>
                <td>
                  {u.id !== me.id && (
                    <>
                      <DeleteAccountButton userId={u.id} />
                      <BanButton userId={u.id} />
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
