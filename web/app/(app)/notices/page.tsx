import type { Metadata } from "next";
import Link from "next/link";
import { listNotices, noticeFilterOptions } from "@/lib/board";
import { getDb } from "@/lib/db/client";
import { formatIst } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { paragraphs } from "@/lib/text/format";
import { LinkedText } from "../LinkedText";

export const metadata: Metadata = { title: "Notices" };
export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function NoticesPage({ searchParams }: PageProps<"/notices">) {
  await requireUser();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100);
  const type = one(sp.type);
  const category = one(sp.category);
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const db = getDb();
  const [result, options] = await Promise.all([
    listNotices(db, { q, type, category, page, pageSize: PAGE_SIZE }),
    noticeFilterOptions(db),
  ]);
  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
  const linkTo = (p: number) => `/notices?${new URLSearchParams({ q, type, category, page: String(p) })}`;

  return (
    <>
      <section className="page-head">
        <h1>Notices</h1>
        <span className="muted">{result.total} notices</span>
      </section>

      <form className="toolbar" method="get">
        <input type="search" name="q" defaultValue={q} placeholder="Search company or text…" aria-label="Search notices" />
        <select name="type" defaultValue={type} aria-label="Type">
          <option value="">All types</option>
          {options.types.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select name="category" defaultValue={category} aria-label="Category">
          <option value="">All categories</option>
          {options.categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button className="btn" type="submit">
          Filter
        </button>
      </form>

      <div className="card">
        {result.items.length ? (
          <ul className="list">
            {result.items.map((n) => (
              <li key={n.noticeKey} className="notice">
                <div>
                  <span className="company">{n.company || "CDC"}</span>{" "}
                  <span className="muted small">
                    · {n.type} · {n.category} · <span className="mono">{formatIst(n.noticeAt)}</span>
                  </span>
                </div>
                {/* ERP separates nearly every line with a blank one; a small gap per paragraph reads tighter. */}
                <div className="notice-text">
                  {paragraphs(n.text).map((para, i) => (
                    <p key={i}>{n.linkable ? <LinkedText text={para} /> : para}</p>
                  ))}
                </div>
                {n.attachmentUrl && (
                  <a className="attachment" href={n.attachmentUrl} target="_blank" rel="noopener noreferrer">
                    Open attachment on ERP
                  </a>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">No notices match.</p>
        )}
      </div>

      {pages > 1 && (
        <nav className="pager" aria-label="Pages">
          {page > 1 && (
            <Link className="btn ghost" href={linkTo(page - 1)}>
              ← Newer
            </Link>
          )}
          <span className="muted small">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link className="btn ghost" href={linkTo(page + 1)}>
              Older →
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
