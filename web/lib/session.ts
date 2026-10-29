import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";
import { getDb } from "./db/client";
import { bannedUsers } from "./db/schema";

export type SessionUser = { id: string; email: string; name: string; isAdmin: boolean };

export function isAdmin(email: string): boolean {
  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(email.trim().toLowerCase());
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const requestHeaders = await headers(); // first: marks the route dynamic before any DB access
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const { id, email, name } = session.user;
  return { id, email, name, isAdmin: isAdmin(email) };
}

/** For pages: redirects to /sign-in when there is no session. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  return user;
}

/** For admin route handlers: a 401/403 Response, or the admin user. */
export async function requireAdmin(): Promise<SessionUser | Response> {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!user.isAdmin) return Response.json({ error: "forbidden" }, { status: 403 });
  return user;
}

/** For extension endpoints: Authorization: Bearer <api key>. */
export async function requireApiKeyUser(req: Request): Promise<{ id: string; keyId: string } | Response> {
  const header = req.headers.get("authorization") ?? "";
  const key = header.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!key) return Response.json({ error: "unauthorized" }, { status: 401 });

  const result = await getAuth().api.verifyApiKey({ body: { key } });
  const userId = result.valid ? result.key?.referenceId : null;
  const keyId = result.valid ? result.key?.id : null;
  if (!userId || !keyId) return Response.json({ error: "unauthorized" }, { status: 401 });

  const banned = await getDb().select().from(bannedUsers).where(eq(bannedUsers.userId, userId));
  if (banned.length) return Response.json({ error: "forbidden" }, { status: 403 });
  return { id: userId, keyId };
}

/** Session cookie or API key — for read endpoints shared by the website and the extension. */
export async function requireReader(req: Request): Promise<{ id: string } | Response> {
  if (req.headers.get("authorization")) return requireApiKeyUser(req);
  const user = await getSessionUser();
  return user ? { id: user.id } : Response.json({ error: "unauthorized" }, { status: 401 });
}
