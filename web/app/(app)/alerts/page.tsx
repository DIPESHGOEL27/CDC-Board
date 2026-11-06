import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { PushSettings } from "./PushSettings";

export const metadata: Metadata = { title: "Alerts" };

export default async function AlertsPage() {
  await requireUser();
  return (
    <>
      <section className="page-head">
        <h1>Alerts on this device</h1>
        <p className="muted">
          Get a notification for new notices, new jobs you&apos;re eligible for, forms you still have to fill (6 h and 1 h
          before they close), and resume deadlines (24 h, 6 h and 1 h
          before they close). At most 5 at once and 20 an hour; anything beyond that arrives as one summary.
        </p>
      </section>
      <PushSettings vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />
    </>
  );
}
