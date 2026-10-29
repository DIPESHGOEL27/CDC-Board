import { count, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getDb } from "@/lib/db/client";
import { apikey, contributorState, uploads } from "@/lib/db/schema";
import { timeAgo } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { RevokeAllButton } from "./RevokeAllButton";

export const metadata: Metadata = { title: "Extension" };
export const dynamic = "force-dynamic";

export default async function ExtensionPage() {
  const user = await requireUser();
  const db = getDb();
  const [[keys], [mine], [contributions]] = await Promise.all([
    db.select({ n: count() }).from(apikey).where(eq(apikey.referenceId, user.id)),
    db.select().from(contributorState).where(eq(contributorState.userId, user.id)),
    db.select({ n: count() }).from(uploads).where(eq(uploads.userId, user.id)),
  ]);

  return (
    <>
      <section className="page-head">
        <h1>Help keep the board fresh</h1>
        <p className="muted" style={{ maxWidth: 680 }}>
          The CDC Notice &amp; Job Board extension fetches ERP in <b>your own</b> logged-in browser (EasyERP AutoLogin
          keeps you logged in) and uploads only the notice and job-posting data. Your ERP cookies, password, roll
          number and application status never leave your computer. The server takes turns between contributors, so
          ERP sees roughly one fetch every few minutes no matter how many people install it.
        </p>
      </section>

      <div className="grid-2">
        <section className="card card-pad" style={{ display: "grid", gap: 12 }}>
          <h2>Set up</h2>
          <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8 }}>
            <li>Install the CDC Notice &amp; Job Board extension in Chrome.</li>
            <li>Stay logged into ERP (EasyERP AutoLogin helps).</li>
            <li>
              Open the extension and click <b>Connect to CDC Board</b>. You&apos;ll sign in here once; the extension
              then gets its own key.
            </li>
            <li>Leave contributing switched on. That&apos;s it.</li>
          </ol>
        </section>

        <section className="card card-pad" style={{ display: "grid", gap: 8 }}>
          <h2>Your contribution</h2>
          <p>
            <span className="mono">{keys.n}</span> connected extension{keys.n === 1 ? "" : "s"}
          </p>
          <p>
            <span className="mono">{contributions.n}</span> uploads · last check-in {timeAgo(mine?.lastCheckinAt ?? null)}
          </p>
          <p className="small muted">
            Disconnecting in the extension revokes its key, and connecting again replaces the old one. Lost a laptop?
            Revoke every key here.
          </p>
          <RevokeAllButton />
        </section>
      </div>
    </>
  );
}
