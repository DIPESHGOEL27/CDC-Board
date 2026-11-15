import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { SetupGuide } from "@/app/guide/SetupGuide";

export const metadata: Metadata = { title: "Get started" };

/** How to set up the extension, the phone app with alerts, and room alerts, step by step for each device. */
export default async function SetupPage() {
  await requireUser();
  return (
    <>
      <section className="page-head">
        <h1>Get started</h1>
        <p className="muted">
          Three things make CDC Board work for you: the extension on your laptop, alerts on your phone, and your roll
          number for test rooms. Each takes a minute.
        </p>
      </section>

      <SetupGuide />
    </>
  );
}
