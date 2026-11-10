"use client";

import { useCallback, useRef, useState } from "react";
import type { BoardJob, JobPages } from "@/lib/board";

export type PagesState = { status: "loading" } | { status: "failed" } | { status: "ready"; pages: JobPages };

/**
 * The jobs list arrives trimmed (no JDs, department names only); a job's full pages load when it opens and stay for
 * the visit. Untrimmed jobs (nothing to load) read as ready.
 */
export function useJobPages() {
  const [loaded, setLoaded] = useState<ReadonlyMap<string, PagesState>>(() => new Map());
  // Requests in flight or done, so opening a job twice (or a re-render) doesn't fetch it again.
  const requested = useRef(new Set<string>());

  const load = useCallback((key: string) => {
    if (requested.current.has(key)) return;
    requested.current.add(key);
    // No entry reads as loading; a retry clears the failure.
    setLoaded((m) => {
      if (!m.has(key)) return m;
      const next = new Map(m);
      next.delete(key);
      return next;
    });
    fetch(`/api/board/jobs/${encodeURIComponent(key)}`)
      .then((res) => (res.ok ? (res.json() as Promise<JobPages>) : Promise.reject(new Error(String(res.status)))))
      .then((pages) => setLoaded((m) => new Map(m).set(key, { status: "ready", pages })))
      .catch(() => {
        requested.current.delete(key); // opening it again retries
        setLoaded((m) => new Map(m).set(key, { status: "failed" }));
      });
  }, []);

  const pagesOf = (job: BoardJob): PagesState =>
    job.trimmed ? (loaded.get(job.jobKey) ?? { status: "loading" }) : { status: "ready", pages: job };

  return { load, pagesOf };
}
