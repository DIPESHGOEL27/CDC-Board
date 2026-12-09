"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useSyncExternalStore } from "react";
import { installKind, promptInstall, subscribeInstall } from "./install";
import { SignOutButton } from "./SignOutButton";

type Props = { email: string; isAdmin: boolean };
type Item = { href: string; label: string; icon: ReactNode };

const MENU_ID = "more-menu";

const glyph = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths}
  </svg>
);

// The places students go every day; on phones they are the tab bar.
const TABS: Item[] = [
  {
    href: "/",
    label: "Board",
    icon: glyph(<><rect x="4" y="5" width="16" height="15" rx="2" /><circle cx="12" cy="5" r="1.6" /><path d="M8 11h8M8 15h5" /></>),
  },
  {
    href: "/jobs",
    label: "Jobs",
    icon: glyph(<><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18" /></>),
  },
  {
    href: "/my",
    label: "My",
    icon: glyph(<><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>),
  },
  {
    href: "/schedule",
    label: "Schedule",
    icon: glyph(<><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>),
  },
  {
    href: "/notices",
    label: "Notices",
    icon: glyph(<><path d="M6 3h8.5L19 7.5V21H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>),
  },
];

const isCurrent = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

/** The header (links on a computer; brand and a More menu on a phone) and, on phones, the bottom tab bar. */
export function AppNav({ email, isAdmin }: Props) {
  const pathname = usePathname();
  const install = useSyncExternalStore(subscribeInstall, installKind, () => null);
  const closeMenu = () => document.getElementById(MENU_ID)?.hidePopover?.();
  const current = (href: string) => (isCurrent(pathname, href) ? "page" : undefined);
  const more = [
    { href: "/alerts", label: "Alerts" },
    { href: "/setup", label: "Get started" },
    { href: "/extension", label: "Extension" },
    ...(isAdmin ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link prefetch={false} href="/" className="brand">
            CDC<span>·</span>Board
          </Link>
          <nav className="nav" aria-label="Main">
            {[...TABS, ...more].map((item) => (
              <Link prefetch={false} key={item.href} href={item.href} aria-current={current(item.href)}>
                {item.label}
              </Link>
            ))}
          </nav>
          <span className="muted small hide-sm">{email}</span>
          <span className="topbar-signout">
            <SignOutButton />
          </span>
          <button type="button" className="icon-btn more-btn" popoverTarget={MENU_ID} aria-label="More">
            {glyph(<><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>)}
          </button>
          <div id={MENU_ID} popover="auto" className="more-menu">
            <p className="muted small">{email}</p>
            {more.map((item) => (
              <Link prefetch={false} key={item.href} href={item.href} aria-current={current(item.href)} onClick={closeMenu}>
                {item.label}
              </Link>
            ))}
            {install === "prompt" && (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  closeMenu();
                  void promptInstall();
                }}
              >
                Install the app
              </button>
            )}
            <SignOutButton />
          </div>
        </div>
      </header>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((tab) => (
          <Link prefetch={false} key={tab.href} href={tab.href} aria-current={current(tab.href)}>
            {tab.icon}
            <span>{tab.label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
