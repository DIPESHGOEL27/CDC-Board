import { createHash } from "node:crypto";

// Extension keys verified recently, per server instance. Every extension call (check-ins, the popup's notices, job
// pages) used to run the full API key check and its database write; Vercel's Hobby CPU budget can't afford that.
// A revoked key or a ban takes effect within the time to live.

export type KeyUser = { id: string; keyId: string };

type Options = { ttlMs: number; maxEntries: number; now?: () => number };

export function createKeyCache({ ttlMs, maxEntries, now = Date.now }: Options) {
  const entries = new Map<string, { user: KeyUser; until: number }>();
  const digest = (key: string) => createHash("sha256").update(key).digest("base64url");

  return {
    /** The key's user from memory, or from `verify` (remembered only when it accepts the key). */
    async get(key: string, verify: (key: string) => Promise<KeyUser | null>): Promise<KeyUser | null> {
      const id = digest(key);
      const hit = entries.get(id);
      if (hit && hit.until > now()) return hit.user;
      entries.delete(id);
      const user = await verify(key);
      if (!user) return null;
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value as string);
      entries.set(id, { user, until: now() + ttlMs });
      return user;
    },
  };
}
