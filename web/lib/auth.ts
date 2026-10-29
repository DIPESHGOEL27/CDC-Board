import { apiKey } from "@better-auth/api-key";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "./db/client";
import * as schema from "./db/schema";

export const KGP_EMAIL_DOMAIN = "@kgpian.iitkgp.ac.in";

/** Only verified @kgpian.iitkgp.ac.in Google accounts may sign in. The Google `hd` param is just a hint. */
export function isAllowedEmail(email: string | null | undefined, verified: boolean): boolean {
  if (!verified || !email) return false;
  const normalized = email.trim().toLowerCase();
  const at = normalized.indexOf("@");
  return at > 0 && normalized.indexOf("@", at + 1) === -1 && normalized.endsWith(KGP_EMAIL_DOMAIN);
}

function createAuth() {
  return betterAuth({
    database: drizzleAdapter(getDb(), { provider: "pg", schema }),
    socialProviders: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID ?? "",
        clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        hd: "kgpian.iitkgp.ac.in",
        prompt: "select_account",
      },
    },
    session: { cookieCache: { enabled: true, maxAge: 5 * 60 } },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!isAllowedEmail(user.email, Boolean(user.emailVerified))) {
              throw new APIError("FORBIDDEN", { message: "Only @kgpian.iitkgp.ac.in accounts can sign in." });
            }
            return { data: user };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const db = getDb();
            const [user] = await db.query.user.findMany({
              where: (u, { eq }) => eq(u.id, session.userId),
              limit: 1,
            });
            const banned = await db.query.bannedUsers.findFirst({
              where: (b, { eq }) => eq(b.userId, session.userId),
            });
            if (!user || !isAllowedEmail(user.email, user.emailVerified) || banned) {
              throw new APIError("FORBIDDEN", { message: "This account cannot sign in." });
            }
            return { data: session };
          },
        },
      },
    },
    plugins: [
      // Our own per-user limits live in lib/sync/ratelimit.ts; the plugin default (10/day) would break sync.
      apiKey({ defaultPrefix: "cdc_", rateLimit: { enabled: false } }),
      nextCookies(),
    ],
  });
}

let auth: ReturnType<typeof createAuth> | null = null;

/** Lazy so that `next build` works without DATABASE_URL. */
export function getAuth() {
  auth ??= createAuth();
  return auth;
}
