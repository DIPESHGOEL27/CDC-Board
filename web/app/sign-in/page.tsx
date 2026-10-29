import type { Metadata } from "next";
import Link from "next/link";
import { GoogleButton } from "./GoogleButton";

export const metadata: Metadata = { title: "Sign in" };

/** Only same-site relative paths are allowed as the post-sign-in destination. */
function safeNext(value: string | string[] | undefined): string {
  const next = typeof value === "string" ? value : "/";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const failed = typeof sp.error === "string";

  return (
    <main className="shell" style={{ maxWidth: 460, paddingTop: "12vh" }}>
      <div className="card card-pad" style={{ display: "grid", gap: 16 }}>
        <h1>
          CDC<span style={{ color: "var(--accent)" }}>·</span>Board
        </h1>
        <p className="muted">
          IIT Kharagpur CDC notices and job openings, kept fresh by students. Sign in with your
          <b> @kgpian.iitkgp.ac.in</b> Google account.
        </p>
        {failed && (
          <div className="callout warn" role="alert">
            Only verified @kgpian.iitkgp.ac.in accounts can sign in.
          </div>
        )}
        <GoogleButton next={next} />
        <p className="small muted">
          <Link href="/privacy">What we store and what we never collect</Link>
        </p>
      </div>
    </main>
  );
}
