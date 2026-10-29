"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function GoogleButton({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await authClient.signIn.social({
          provider: "google",
          callbackURL: next,
          errorCallbackURL: `/sign-in?error=forbidden&next=${encodeURIComponent(next)}`,
        });
      }}
    >
      {busy ? "Opening Google…" : "Continue with Google"}
    </button>
  );
}
