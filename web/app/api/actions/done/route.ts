import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { actionDone } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/session";

const MAX_KEY = 600; // "company|host/path" (lib/actions/extract.ts)

type Read = { ok: false; response: Response } | { ok: true; userId: string; key: string };

async function read(req: Request): Promise<Read> {
  const user = await getSessionUser();
  if (!user) return { ok: false, response: Response.json({ error: "unauthorized" }, { status: 401 }) };
  const { key } = (await req.json().catch(() => ({}))) as { key?: unknown };
  if (typeof key !== "string" || !key || key.length > MAX_KEY) {
    return { ok: false, response: Response.json({ error: "bad_key" }, { status: 400 }) };
  }
  return { ok: true, userId: user.id, key };
}

/** Body {key}: the student filled this form or portal; it leaves their to-do list and stops its reminders. */
export async function PUT(req: Request) {
  const r = await read(req);
  if (!r.ok) return r.response;
  await getDb().insert(actionDone).values({ userId: r.userId, actionKey: r.key }).onConflictDoNothing();
  return Response.json({ done: true });
}

export async function DELETE(req: Request) {
  const r = await read(req);
  if (!r.ok) return r.response;
  await getDb().delete(actionDone).where(and(eq(actionDone.userId, r.userId), eq(actionDone.actionKey, r.key)));
  return Response.json({ done: false });
}
