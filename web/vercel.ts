import { routes, type VercelConfig } from "@vercel/config/v1";

// Next.js bootstraps with inline scripts/styles, so those two need 'unsafe-inline';
// everything else stays same-origin. ERP-derived text is rendered as text, never HTML.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
].join("; ");

export const config: VercelConfig = {
  framework: "nextjs",
  // Functions run next to the database (Neon, Singapore), so a page's several queries don't each cross the world;
  // students in India are about as close to Singapore as to Mumbai.
  regions: ["sin1"],
  // Hobby allows one run per day; 01:30 UTC = 07:00 IST. Backstop only (deadline reminders, pruning).
  crons: [{ path: "/api/cron/daily", schedule: "30 1 * * *" }],
  headers: [
    routes.header("/(.*)", [
      { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ]),
  ],
};
