import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getDb } from "@/lib/db/client";
import { studentRolls } from "@/lib/db/schema";
import { requireUser } from "@/lib/session";
import { PushSettings } from "./PushSettings";
import { RoomAlerts } from "./RoomAlerts";

export const metadata: Metadata = { title: "Alerts" };
export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const user = await requireUser();
  const [mine] = await getDb().select({ roll: studentRolls.rollNo }).from(studentRolls).where(eq(studentRolls.userId, user.id));
  return (
    <>
      <section className="page-head">
        <h1>Alerts on this device</h1>
        <p className="muted">
          Get a notification for new notices, new jobs you&apos;re eligible for, forms you still have to fill (6 h and 1 h
          before they close), resume deadlines (24 h, 6 h and 1 h before they close), and your test room once you save
          your roll number below. At most 5 at once and 20 an hour; anything beyond that arrives as one summary.
        </p>
      </section>
      <PushSettings vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />
      <RoomAlerts initialRoll={mine?.roll ?? null} />
    </>
  );
}
