// One-off: derive redacted test fixtures from the local ERP captures (which are git-ignored).
// Run from web/: node scripts/make-fixtures.mjs
// Redactions: application status (job cell 8), noticeBy roll numbers (notice cell 5),
// phone numbers and email addresses anywhere in the text.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const OUT = path.resolve(import.meta.dirname, "..", "test", "fixtures");
const NOTICE_ROWS = 150;

const maskContacts = (text) =>
  text
    .replace(/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g, "9999999999")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "redacted@example.com")
    // KGP roll numbers (e.g. shortlists inside notice text): 2 digits, 2 letters, 5 alphanumerics
    .replace(/\d{2}[A-Z]{2}\d[0-9A-Z]{4}/g, "00XX00000");

const replaceCell = (rowXml, index, value) => {
  let i = -1;
  return rowXml.replace(/<cell>[\s\S]*?<\/cell>/g, (cell) => {
    i += 1;
    return i === index ? `<cell><![CDATA[${value}]]></cell>` : cell;
  });
};

function noticesFixture() {
  const xml = fs.readFileSync(path.join(ROOT, "Notice_Board_Response.xml"), "utf8");
  const rows = [...xml.matchAll(/<row\b[^>]*>[\s\S]*?<\/row>/g)]
    .slice(0, NOTICE_ROWS)
    .map((m) => replaceCell(m[0], 5, "REDACTED"));
  return maskContacts(`<?xml version='1.0' encoding='utf-8'?>\n<rows><page>1</page>${rows.join("")}</rows>\n`);
}

function harEntries() {
  const har = JSON.parse(fs.readFileSync(path.join(ROOT, "ERP_Job_Board.har"), "utf8"));
  return har.log.entries;
}

function jobsFixture(entries) {
  const xml = entries[24].response.content.text;
  return maskContacts(xml.replace(/<row\b[^>]*>[\s\S]*?<\/row>/g, (row) => replaceCell(row, 8, "")));
}

function jobDetailFixture(entries) {
  return maskContacts(entries[40].response.content.text);
}

const LOGIN_HTML = `<!DOCTYPE html><html><head><title>IIT Kharagpur ERP - Login</title></head>
<body><form id="loginForm" action="/SSOAdministration/auth.htm" method="post">
<input name="user_id"><input type="password" name="password">
<button id="loginFormSubmitButton">login</button></form></body></html>
`;

fs.mkdirSync(OUT, { recursive: true });
const entries = harEntries();
fs.writeFileSync(path.join(OUT, "notices.xml"), noticesFixture());
fs.writeFileSync(path.join(OUT, "jobs.xml"), jobsFixture(entries));
fs.writeFileSync(path.join(OUT, "job-detail.html"), jobDetailFixture(entries));
fs.writeFileSync(path.join(OUT, "login.html"), LOGIN_HTML);
console.log("fixtures written to", OUT);
