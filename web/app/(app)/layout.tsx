import { requireUser } from "@/lib/session";
import { AlertsBar } from "./AlertsBar";
import { AppNav } from "./AppNav";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <AppNav email={user.email} isAdmin={user.isAdmin} />
      <main className="shell">
        <AlertsBar />
        {children}
      </main>
    </>
  );
}
