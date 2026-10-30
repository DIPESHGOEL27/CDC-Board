#!/usr/bin/env node
// Builds the Chrome Web Store upload zip for an MV3 extension: node scripts/package-extension.mjs [extensionDir] [outDir]
//
// Ships an allowlist, never the folder: only files the manifest, its pages and the service worker's importScripts
// reference. (This repo's root also holds ERP captures with cookies, docs and the website.) The development "key"
// is removed from the shipped manifest; the store assigns the item's own. No dependencies.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const REMOTE = /^(?:https?:)?\/\//i;
// Patterns the store rejects: code built from strings, and javascript-obfuscator output (_0x4e2a style names).
const FORBIDDEN = [
  { pattern: /\beval\s*\(/, reason: "uses eval()" },
  { pattern: /\bnew\s+Function\s*\(/, reason: "uses new Function()" },
  { pattern: /\b_0x[0-9a-f]{4,6}\b[\s\S]*\b_0x[0-9a-f]{4,6}\b/, reason: "looks obfuscated (_0x names)" },
];
// Bundled third-party libraries are checked by the store against their published versions, not by us.
const VENDORED = /(?:^|\/)[^/]+\.min\.js$/;

const toPosix = (p) => p.split("\\").join("/");

/** Local file references in an HTML page: script src, link href, img src. Remote ones are an error. */
function htmlRefs(html, page) {
  const refs = [];
  for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    const ref = m[1].trim();
    if (REMOTE.test(ref)) throw new Error(`${page} loads remote code or assets (${ref}); the store requires everything bundled`);
    if (ref.startsWith("#") || ref.startsWith("data:") || ref.startsWith("chrome:")) continue;
    refs.push(posix.join(posix.dirname(page), ref.split(/[?#]/)[0]));
  }
  return refs;
}

/** Files a service worker pulls in with importScripts("a.js", "b.js"). */
function importedScripts(js, worker) {
  const files = [];
  for (const call of js.matchAll(/importScripts\s*\(([^)]*)\)/g)) {
    for (const s of call[1].matchAll(/["']([^"']+)["']/g)) files.push(posix.join(posix.dirname(worker), s[1]));
  }
  return files;
}

const iconPaths = (icons) => (typeof icons === "string" ? [icons] : Object.values(icons || {}));

/** Every file the extension needs, relative to `dir`, sorted. Throws on missing files and on store-policy problems. */
export function collectFiles(dir) {
  const root = resolve(dir);
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  const files = new Set(["manifest.json"]);
  const pages = [];

  const worker = manifest.background?.service_worker;
  if (worker) files.add(worker);
  for (const cs of manifest.content_scripts || []) [...(cs.js || []), ...(cs.css || [])].forEach((f) => files.add(f));
  for (const page of [
    manifest.action?.default_popup,
    manifest.options_page,
    manifest.options_ui?.page,
    manifest.side_panel?.default_path,
    manifest.devtools_page,
  ]) {
    if (page) pages.push(page);
  }
  [...iconPaths(manifest.icons), ...iconPaths(manifest.action?.default_icon)].forEach((f) => files.add(f));
  for (const war of manifest.web_accessible_resources || []) {
    for (const r of war.resources || []) if (!r.includes("*")) files.add(r);
  }

  for (const page of pages) {
    files.add(page);
    const path = join(root, page);
    if (!existsSync(path)) throw new Error(`manifest references ${page}, which doesn't exist`);
    htmlRefs(readFileSync(path, "utf8"), page).forEach((f) => files.add(f));
  }
  if (worker && existsSync(join(root, worker))) {
    importedScripts(readFileSync(join(root, worker), "utf8"), worker).forEach((f) => files.add(f));
  }

  const sorted = [...files].map(toPosix).sort();
  for (const f of sorted) {
    if (!existsSync(join(root, f)) || !statSync(join(root, f)).isFile()) throw new Error(`missing file: ${f}`);
    if (f.endsWith(".js") && !VENDORED.test(f)) {
      const code = readFileSync(join(root, f), "utf8");
      for (const { pattern, reason } of FORBIDDEN) if (pattern.test(code)) throw new Error(`${f} ${reason}; the store rejects this`);
    }
  }
  return sorted;
}

// ---- minimal zip writer/reader (deflate, fixed timestamps so the same input gives the same zip) ----

const DOS_TIME = 0; // 00:00:00
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1; // 2026-01-01

/** A zip archive of [{ name, data }] entries. */
export function writeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

/** Entries of a zip written by writeZip: [{ name, data }] with data still deflated. */
export function readZip(buf) {
  const endAt = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(endAt + 10);
  let at = buf.readUInt32LE(endAt + 16);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    entries.push({ name, data: buf.subarray(dataAt, dataAt + size) });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

const slug = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Writes <outDir>/<name>-v<version>.zip and returns its path and file list. */
export function buildPackage(dir, outDir) {
  const root = resolve(dir);
  const files = collectFiles(root);
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  const { key: _devKey, ...shipped } = manifest; // the store item has its own key
  const entries = files.map((name) => ({
    name,
    data: name === "manifest.json" ? Buffer.from(`${JSON.stringify(shipped, null, 2)}\n`) : readFileSync(join(root, name)),
  }));
  mkdirSync(outDir, { recursive: true });
  const zipPath = join(outDir, `${slug(manifest.short_name || manifest.name)}-v${manifest.version}.zip`);
  writeFileSync(zipPath, writeZip(entries));
  return { zipPath, files, bytes: statSync(zipPath).size };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] || ".";
  const out = process.argv[3] || join(dir, "release");
  try {
    const { zipPath, files, bytes } = buildPackage(dir, out);
    for (const f of files) console.log(`  ${f}  (${statSync(join(dir, f)).size.toLocaleString()} B)`);
    console.log(`\n${files.length} files -> ${zipPath} (${(bytes / 1024).toFixed(1)} KB)`);
  } catch (err) {
    console.error(`Packaging failed: ${err.message}`);
    process.exitCode = 1;
  }
}

