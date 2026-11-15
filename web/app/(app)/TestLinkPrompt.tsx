"use client";

import { useState } from "react";
import type { LinkReport } from "@/lib/tests/links";

type Props = { testKey: string; report: LinkReport; formUrl: string | null };

const others = (n: number) => (n === 1 ? "1 student" : `${n} students`);

/** Moves the student's own answer between the counts, so the numbers update the moment they tap. */
function withAnswer(r: LinkReport, mine: boolean | null): LinkReport {
  const got = r.got - (r.mine === true ? 1 : 0) + (mine === true ? 1 : 0);
  const notYet = r.notYet - (r.mine === false ? 1 : 0) + (mine === false ? 1 : 0);
  return { got, notYet, mine };
}

/**
 * On a test's day: "Got your test link?" Students used to find out theirs was late by asking around; here everyone on
 * the test sees how many got theirs, and a "not yet" gets CDC's form for missing links when its notice had one.
 */
export function TestLinkPrompt({ testKey, report: initial, formUrl }: Props) {
  const [report, setReport] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function answer(mine: boolean | null) {
    const before = report;
    setReport(withAnswer(report, mine));
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/tests/link", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: testKey, received: mine }),
      });
      if (!res.ok) throw new Error();
      setReport((await res.json()) as LinkReport);
    } catch {
      setReport(before);
      setError("Couldn't save that. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const gotLine = report.got > 0 ? `${others(report.got)} got theirs` : "Be the first to say";
  const waitingLine = report.notYet > 0 ? ` · ${others(report.notYet)} still waiting` : "";

  return (
    <div className="link-ask" role="group" aria-label="Test link">
      {report.mine === null && (
        <>
          <span className="link-q">
            <b>Got your test link?</b> <span className="muted">{gotLine}{waitingLine}</span>
          </span>
          <span className="link-actions">
            <button type="button" className="btn small" disabled={saving} onClick={() => answer(true)}>
              Yes, got it
            </button>
            <button type="button" className="btn ghost small" disabled={saving} onClick={() => answer(false)}>
              Not yet
            </button>
          </span>
        </>
      )}
      {report.mine === true && (
        <span className="link-q">
          <b className="link-ok">✓ You got your link.</b>{" "}
          <span className="muted">
            {others(report.got)} got theirs{waitingLine}.{" "}
          </span>
          <button type="button" className="link-undo" disabled={saving} onClick={() => answer(null)}>
            Undo
          </button>
        </span>
      )}
      {report.mine === false && (
        <>
          <span className="link-q">
            <b>Link not here yet.</b>{" "}
            <span className="muted">
              {report.got > 0 ? `${others(report.got)} got theirs. ` : ""}Check your institute mail&apos;s spam folder too.
            </span>
          </span>
          <span className="link-actions">
            {formUrl && (
              <a className="btn small" href={formUrl} target="_blank" rel="noopener noreferrer">
                Fill CDC&apos;s missing-link form
              </a>
            )}
            <button type="button" className="btn ghost small" disabled={saving} onClick={() => answer(true)}>
              Got it now
            </button>
          </span>
        </>
      )}
      {error && (
        <span className="small" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
