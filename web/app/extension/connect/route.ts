import { eq } from "drizzle-orm";
import { getAuth } from "@/lib/auth";
import { getDb } from "@/lib/db/client";
import { apikey } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/session";

const REDIRECT_PATTERN = /^https:\/\/([a-p]{32})\.chromiumapp\.org\/$/;

function allowedExtensionIds(): Set<string> {
  return new Set(
    (process.env.ALLOWED_EXTENSION_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

/**
 * Opened by the extension via chrome.identity.launchWebAuthFlow. Mints a revocable API key for
 * the signed-in student and hands it back in the redirect fragment (never in a query string).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const redirectUri = url.searchParams.get("redirect_uri") ?? "";
  const extensionId = redirectUri.match(REDIRECT_PATTERN)?.[1];
  if (!extensionId || !allowedExtensionIds().has(extensionId)) {
    return new Response("This extension is not allowed to connect.", { status: 400 });
  }

  const user = await getSessionUser();
  if (!user) {
    const back = `${url.pathname}${url.search}`;
    return Response.redirect(new URL(`/sign-in?next=${encodeURIComponent(back)}`, url.origin), 302);
  }

  // One extension key per student: connecting again replaces (revokes) the previous one.
  await getDb().delete(apikey).where(eq(apikey.referenceId, user.id));
  const created = await getAuth().api.createApiKey({
    body: { name: `extension ${new Date().toISOString().slice(0, 10)}`, userId: user.id },
  });
  return Response.redirect(`${redirectUri}#key=${encodeURIComponent(created.key)}`, 302);
}
