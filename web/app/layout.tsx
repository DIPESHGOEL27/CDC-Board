import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "CDC Board", template: "%s · CDC Board" },
  description: "Community-synced IIT Kharagpur CDC notices and job openings, for KGP students.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "CDC Board", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-48.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  // The installed app draws to the screen's edges; the tab bar keeps clear of the gesture bar (safe-area insets).
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#141210" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        {/* Chrome offers installing the app once per page load, possibly before the app's own scripts run. */}
        <Script id="install-offer" strategy="beforeInteractive">
          {`addEventListener("beforeinstallprompt",function(e){if(!/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent))return;e.preventDefault();window.__cdcInstallPrompt=e;});`}
        </Script>
        {children}
      </body>
    </html>
  );
}
