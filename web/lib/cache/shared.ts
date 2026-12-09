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
export const SHARED = { jobs: "board:jobs", notices: "board:notices", rooms: "board:rooms" } as const;
export type SharedTag = (typeof SHARED)[keyof typeof SHARED];

/** The part of Vercel's Runtime Cache this uses. */
export type SharedCache = {
  get: (key: string) => Promise<unknown>;
  set: (key: string, value: unknown, options?: { tags?: string[]; ttl?: number; name?: string }) => Promise<void>;
  expireTag: (tag: string | string[]) => Promise<void>;
};

const BACKSTOP_SEC = 3600;
const MEM_TTL_MS = 60_000;
const MAX_MEM_ENTRIES = 40;
const NAMESPACE = "cdc-board";

let cachedRuntime: SharedCache | null | undefined;
/** The Runtime Cache on Vercel (singleton per instance so memory hits share across routes); none elsewhere. */
function runtimeCache(): SharedCache | null {
  if (!process.env.VERCEL) return null;
  if (cachedRuntime === undefined) cachedRuntime = getCache({ namespace: NAMESPACE }) as SharedCache;
  return cachedRuntime;
}

type MemEntry = { value: unknown; tag: SharedTag; until: number };
// Per-instance RAM layer in front of Vercel's Runtime Cache: Hobby allows 1M read units (8 KB each) per month,
// and warm instances serving repeated check-ins/page views would otherwise pull hundreds of KB on every request.
const memByCache = new WeakMap<SharedCache, Map<string, MemEntry>>();

function memOf(cache: SharedCache): Map<string, MemEntry> {
  let map = memByCache.get(cache);
  if (!map) {
    map = new Map();
    memByCache.set(cache, map);
  }
  return map;
}

function setMem(cache: SharedCache, key: string, tag: SharedTag, value: unknown) {
  const map = memOf(cache);
  if (!map.has(key) && map.size >= MAX_MEM_ENTRIES) map.delete(map.keys().next().value as string);
  map.set(key, { value, tag, until: Date.now() + MEM_TTL_MS });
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
  const mem = memOf(cache);
  const local = mem.get(key);
  if (local && local.until > Date.now()) return local.value as R;
  mem.delete(key);

  try {
    const hit = await cache.get(key);
    if (hit !== null && hit !== undefined) {
      setMem(cache, key, tag, hit);
      return hit as R;
    }
  } catch (err) {
    console.warn(`[cache] unavailable for ${key}: ${message(err)}`);
    return read(db);
  }
  // A miss reads the database; logged so production logs show whether the cache is doing its job.
  console.info(`[cache] miss ${key}`);
  const value = await read(db);
  setMem(cache, key, tag, value);
  try {
    await cache.set(key, value, { tags: [tag], ttl: BACKSTOP_SEC, name: key });
  } catch (err) {
    console.warn(`[cache] couldn't store ${key}: ${message(err)}`);
  }
  return value;
}

/** After an upload changed the board: clears this instance's memory and expires the Runtime Cache tag. */
export async function refreshShared(tag: SharedTag, cache: SharedCache | null = runtimeCache()): Promise<void> {
  if (!cache) return;
  const mem = memOf(cache);
  for (const [key, entry] of mem) if (entry.tag === tag) mem.delete(key);
  try {
    await cache.expireTag(tag);
  } catch (err) {
    // The hour's backstop still applies; the next upload tries again.
    console.warn(`[cache] couldn't refresh ${tag}: ${message(err)}`);
  }
}
