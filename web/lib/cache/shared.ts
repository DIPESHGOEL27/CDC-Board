import { revalidateTag, unstable_cache } from "next/cache";
import type { Db } from "@/lib/db/client";

/**
 * Reads that are the same for every student (the board's jobs, recent notices) are kept in Next's data cache and
 * read from the database again only when an upload changes them (refreshShared), or after an hour at most. Each page
 * view used to read them afresh: about 3 MB from the database per view, most of the project's monthly transfer.
 */
export const SHARED = { jobs: "board:jobs", notices: "board:notices" } as const;
export type SharedTag = (typeof SHARED)[keyof typeof SHARED];

const BACKSTOP_SEC = 3600;

/**
 * `read` with its result cached under `key` (values pass through JSON: return strings, not Dates). When the cache
 * itself can't be used (outside a Next server: tests, scripts) it simply reads; a failing read still fails.
 */
export async function sharedRead<R>(db: Db, key: string, tag: SharedTag, read: (db: Db) => Promise<R>): Promise<R> {
  let readFailed = false;
  const tracked = async () => {
    // A miss reads the database; logged so production logs show whether the cache is doing its job.
    console.info(`[cache] miss ${key}`);
    try {
      return await read(db);
    } catch (err) {
      readFailed = true;
      throw err;
    }
  };
  try {
    return await unstable_cache(tracked, [key], { tags: [tag], revalidate: BACKSTOP_SEC })();
  } catch (err) {
    if (readFailed) throw err;
    // Inside the Next server this is a fault (every view would read the database), so it is logged.
    if (process.env.NEXT_RUNTIME) console.warn(`[cache] unavailable for ${key}: ${err instanceof Error ? err.message : String(err)}`);
    return read(db);
  }
}

/** After an upload changed the board: the next view reads the database again. */
export function refreshShared(tag: SharedTag): void {
  try {
    revalidateTag(tag, { expire: 0 });
  } catch (err) {
    // Outside a Next server there is no cache to refresh.
    if (!(err instanceof Error && /static generation store missing|outside a request scope/i.test(err.message))) throw err;
  }
}
