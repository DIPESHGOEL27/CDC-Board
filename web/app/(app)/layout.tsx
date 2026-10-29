import Link from "next/link";
import { requireUser } from "@/lib/session";
import { SignOutButton } from "./SignOutButton";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            CDC<span>·</span>Board
          </Link>
          <nav className="nav" aria-label="Main">
            <Link href="/">Board</Link>
            <Link href="/jobs">Jobs</Link>
            <Link href="/notices">Notices</Link>
            <Link href="/alerts">Alerts</Link>
            <Link href="/extension">Extension</Link>
            {user.isAdmin && <Link href="/admin">Admin</Link>}
          </nav>
          <span className="muted small hide-sm">{user.email}</span>
          <SignOutButton />
        </div>
      </header>
      <main className="shell">{children}</main>
    </>
  );
}
