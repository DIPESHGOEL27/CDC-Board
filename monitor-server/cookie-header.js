// =============================================================================
// cookie-header.js — Turn a browser "Cookie:" header into the cookie objects
// that auth.js persists to data/cookies.json
// =============================================================================
const ERP_HOST = "erp.iitkgp.ac.in";

/**
 * Accepts "a=b; c=d", "Cookie: a=b; c=d", or one cookie per line.
 * @param {string} raw
 * @returns {Array<{name: string, value: string, domain: string, path: string}>}
 */
function parseCookieHeader(raw) {
  const cleaned = String(raw || "")
    .replace(/^\s*cookie\s*:\s*/i, "")
    .replace(/\r?\n/g, ";");

  const byName = new Map();
  for (const part of cleaned.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name) byName.set(name, { name, value, domain: ERP_HOST, path: "/" });
  }
  return [...byName.values()];
}

module.exports = { parseCookieHeader };
