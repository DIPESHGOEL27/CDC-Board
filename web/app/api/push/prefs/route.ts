import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { DEFAULT_PUSH_PREFS, pushSubscriptions, type PushPrefs } from "@/lib/db/schema";
import { requireReader } from "@/lib/session";

const TYPES = new Set(DEFAULT_PUSH_PREFS.types);

/** Validates untrusted input into a complete PushPrefs object. */
export function sanitizePrefs(input: unknown): PushPrefs {
  const p = (input && typeof input === "object" ? input : {}) as Partial<Record<keyof PushPrefs, unknown>>;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const minCtc = typeof p.minCtcLpa === "number" && Number.isFinite(p.minCtcLpa) && p.minCtcLpa >= 0 ? p.minCtcLpa : null;
  return {
    types: strings(p.types).filter((t) => TYPES.has(t)),
    jobsScope: p.jobsScope === "all" ? "all" : "eligible",
    noticeTypes: strings(p.noticeTypes).slice(0, 20).map((t) => t.slice(0, 40)),
    companyContains: typeof p.companyContains === "string" ? p.companyContains.trim().slice(0, 60) : "",
    minCtcLpa: minCtc,
  };
}

export async function PUT(req: Request) {
  const user = await requireReader(req);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => ({}))) as { endpoint?: string; prefs?: unknown };
  if (!body.endpoint) return Response.json({ ok: false }, { status: 400 });
  const prefs = sanitizePrefs(body.prefs);
  const rows = await getDb()
    .update(pushSubscriptions)
    .set({ prefs })
    .where(and(eq(pushSubscriptions.endpoint, body.endpoint), eq(pushSubscriptions.userId, user.id)))
    .returning({ id: pushSubscriptions.id });
  return Response.json({ ok: rows.length > 0, prefs }, { status: rows.length ? 200 : 404 });
}
