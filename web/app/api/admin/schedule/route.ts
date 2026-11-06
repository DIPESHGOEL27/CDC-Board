import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { scheduleRemovals } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/session";

const KEY = /^(test|ppt)\|[^|]{1,200}\|[^|]{0,120}\|\d{4}-\d{2}-\d{2}$/;
const MAX_LABEL = 200;

type Read = { ok: false; response: Response } | { ok: true; email: string; key: string; label: string };

async function read(req: Request): Promise<Read> {
  const admin = await requireAdmin();
  if (admin instanceof Response) return { ok: false, response: admin };
  const { key, label } = (await req.json().catch(() => ({}))) as { key?: unknown; label?: unknown };
  if (typeof key !== "string" || !KEY.test(key)) return { ok: false, response: Response.json({ error: "bad_key" }, { status: 400 }) };
  return { ok: true, email: admin.email, key, label: typeof label === "string" ? label.slice(0, MAX_LABEL) : "" };
}

/** Body {key, label}: takes a session off everyone's schedule (CDC cancelled it, or a notice was read wrongly). */
export async function PUT(req: Request) {
  const r = await read(req);
  if (!r.ok) return r.response;
  await getDb().insert(scheduleRemovals).values({ sessionKey: r.key, label: r.label, removedBy: r.email }).onConflictDoNothing();
  return Response.json({ removed: true });
}

/** Body {key}: puts a removed session back. */
export async function DELETE(req: Request) {
  const r = await read(req);
  if (!r.ok) return r.response;
  await getDb().delete(scheduleRemovals).where(eq(scheduleRemovals.sessionKey, r.key));
  return Response.json({ removed: false });
}
