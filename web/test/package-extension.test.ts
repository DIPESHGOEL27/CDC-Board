import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";

type Packager = {
  collectFiles(dir: string): string[];
  buildPackage(dir: string, outDir: string): { zipPath: string; files: string[]; bytes: number };
  readZip(buf: Buffer): { name: string; data: Buffer }[];
};
// Loaded at run time: scripts/ is outside web/, so the site's deploy (and its type check) doesn't include it.
const { buildPackage, collectFiles, readZip } = createRequire(import.meta.url)("../../scripts/package-extension.mjs") as Packager;

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

describe("extension packager", () => {
  let tmp = "";
  afterEach(() => tmp && rmSync(tmp, { recursive: true, force: true }));

  it("ships exactly what the manifest, its pages and the background's importScripts use", () => {
    const files = collectFiles(ROOT);
    expect(files).toEqual(
      expect.arrayContaining([
        "manifest.json",
        "background.js",
        "sync-config.js",
        "sync-core.js",
        "sync.js",
        "utils.js",
        "content.js",
        "job-board.js",
        "job-content.js",
        "popup.html",
        "popup.css",
        "popup.js",
        "notice-insights.js",
        "icons/icon128.png",
      ]),
    );
    // Legacy pages, captures of authenticated ERP sessions, docs and the site never ship.
    for (const f of files) expect(f).not.toMatch(/options|notices-view|email\.js|\.har$|\.mhtml$|\.md$|^web\/|^monitor-server\//);
  });

  it("writes a zip whose manifest has no development key", () => {
    tmp = mkdtempSync(join(tmpdir(), "pkg-"));
    const { zipPath, files } = buildPackage(ROOT, tmp);
    const entries = readZip(readFileSync(zipPath));
    expect(entries.map((e) => e.name).sort()).toEqual([...files].sort());
    const manifest = JSON.parse(inflateRawSync(entries.find((e) => e.name === "manifest.json")!.data).toString("utf8"));
    expect(manifest.key).toBeUndefined();
    expect(manifest.version).toBe(JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")).version);
  });

  it("refuses a package that references a missing file or loads remote code", () => {
    tmp = mkdtempSync(join(tmpdir(), "pkg-"));
    mkdirSync(join(tmp, "ext"));
    const manifest = { manifest_version: 3, name: "x", version: "1", action: { default_popup: "popup.html" } };
    writeFileSync(join(tmp, "ext", "manifest.json"), JSON.stringify(manifest));
    writeFileSync(join(tmp, "ext", "popup.html"), '<script src="popup.js"></script>');
    expect(() => collectFiles(join(tmp, "ext"))).toThrow(/popup\.js/);
    writeFileSync(join(tmp, "ext", "popup.html"), '<script src="https://cdn.example.com/x.js"></script>');
    expect(() => collectFiles(join(tmp, "ext"))).toThrow(/remote/i);
    writeFileSync(join(tmp, "ext", "popup.html"), '<script src="popup.js"></script>');
    writeFileSync(join(tmp, "ext", "popup.js"), "var _0x4e2a=['a'];function _0x1b3c(){return _0x4e2a[0]}eval('1');");
    expect(() => collectFiles(join(tmp, "ext"))).toThrow(/eval|obfuscat/i);
  });
});
