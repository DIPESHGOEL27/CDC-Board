// =============================================================================
// import-cookies.js — Save the Cookie header copied from your logged-in browser
//
//   npm run import-cookies -- cookie.txt     (file containing the header)
//   type cookie.txt | npm run import-cookies (or pipe it in)
//
// How to get it: open the CDC page in Chrome → DevTools → Network → click any
// request to erp.iitkgp.ac.in → Request Headers → copy the whole Cookie value.
// (HAR exports from Chrome strip cookies, so the header must be copied directly.)
// =============================================================================
const fs = require("fs");
const config = require("./config");
const { parseCookieHeader } = require("./cookie-header");

async function readInput() {
  const file = process.argv[2];
  if (file) return fs.readFileSync(file, "utf-8");
  if (process.stdin.isTTY) {
    console.error("Usage: npm run import-cookies -- <file-with-cookie-header>");
    process.exit(1);
  }
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf-8");
}

(async () => {
  const cookies = parseCookieHeader(await readInput());
  if (!cookies.length) {
    console.error("No cookies found in the input.");
    process.exit(1);
  }
  fs.mkdirSync(config.paths.dataDir, { recursive: true });
  fs.writeFileSync(config.paths.cookieFile, JSON.stringify(cookies, null, 2));
  console.log(
    `Saved ${cookies.length} cookies (${cookies.map((c) => c.name).join(", ")}) ` +
      `to ${config.paths.cookieFile}`,
  );
})();
