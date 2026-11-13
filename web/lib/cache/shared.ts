import { getCache } from "@vercel/functions";
import type { Db } from "@/lib/db/client";

/**
 * Reads that are the same for every student (the board's jobs, recent notices) are kept in Vercel's Runtime Cache and
 * read from the database again only when an upload changes them (refreshShared), or after an hour at most. Each page
 * view used to read them afresh: hundreds of KB from the database per view, which used up Neon's monthly transfer.
 *
 * Next's unstable_cache was tried first (Nov 2026) and missed across routes: its key includes the cached function's
 * source, which differs between each route's server bundle. The Runtime Cache is keyed by our own key only.
 */
export const SHARED = { jobs: "board:jobs", notices: "board:notices" } as const;
export type SharedTag = (typeof SHARED)[keyof typeof SHARED];

/** The part of Vercel's Runtime Cache this uses. */
export type SharedCache = {
  get: (key: string) => Promise<unknown>;
  set: (key: string, value: unknown, options?: { tags?: string[]; ttl?: number; name?: string }) => Promise<void>;
  expireTag: (tag: string | string[]) => Promise<void>;
};

const BACKSTOP_SEC = 3600;
const NAMESPACE = "cdc-board";

/** The Runtime Cache on Vercel; none elsewhere (tests, local dev), where reads go straight to the database. */
function runtimeCache(): SharedCache | null {
  return process.env.VERCEL ? (getCache({ namespace: NAMESPACE }) as SharedCache) : null;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * `read` with its result cached under `key` (values pass through JSON: return strings, not Dates). If the cache fails
 * the read goes to the database (and says so in the logs); a failing read still fails.
 */
export async function sharedRead<R>(
  db: Db,
  key: string,
  tag: SharedTag,
  read: (db: Db) => Promise<R>,
  cache: SharedCache | null = runtimeCache(),
): Promise<R> {
  if (!cache) return read(db);
  try {
    const hit = await cache.get(key);
    if (hit !== null && hit !== undefined) return hit as R;
  } catch (err) {
    console.warn(`[cache] unavailable for ${key}: ${message(err)}`);
    return read(db);
  }
  // A miss reads the database; logged so production logs show whether the cache is doing its job.
  console.info(`[cache] miss ${key}`);
  const value = await read(db);
  try {
    await cache.set(key, value, { tags: [tag], ttl: BACKSTOP_SEC, name: key });
  } catch (err) {
    console.warn(`[cache] couldn't store ${key}: ${message(err)}`);
  }
  return value;
}

/** After an upload changed the board: the next view reads the database again. */
export async function refreshShared(tag: SharedTag, cache: SharedCache | null = runtimeCache()): Promise<void> {
  if (!cache) return;
  try {
    await cache.expireTag(tag);
  } catch (err) {
    // The hour's backstop still applies; the next upload tries again.
    console.warn(`[cache] couldn't refresh ${tag}: ${message(err)}`);
  }
}
