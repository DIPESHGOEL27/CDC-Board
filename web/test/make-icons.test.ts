import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

type Img = { width: number; height: number; rgba: Uint8Array };
type IconTool = {
  decodePng(buf: Buffer): Img;
  encodePng(width: number, height: number, data: Uint8Array, options?: { channels?: number }): Buffer;
  resizeSquare(img: Img, size: number): Img;
  makeIcons(masterPath: string, iconsDir: string, manifestPath?: string): void;
};
// Loaded at run time: scripts/ is outside web/, so the site's deploy (and its type check) doesn't include it.
const { decodePng, encodePng, makeIcons, resizeSquare } = createRequire(import.meta.url)("../../scripts/make-icons.mjs") as IconTool;

const ICON128 = fileURLToPath(new URL("../../icons/icon128.png", import.meta.url));

/** A size×size RGBA image: an opaque red disc on a transparent background. */
function disc(size: number) {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inside = (x - size / 2 + 0.5) ** 2 + (y - size / 2 + 0.5) ** 2 < (size * 0.4) ** 2;
      if (inside) rgba.set([200, 30, 40, 255], (y * size + x) * 4);
    }
  }
  return rgba;
}

const pixel = (img: { width: number; rgba: Uint8Array }, x: number, y: number) =>
  [...img.rgba.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

describe("icon maker", () => {
  let tmp = "";
  afterEach(() => tmp && rmSync(tmp, { recursive: true, force: true }));

  it("round-trips a PNG and shrinks it without darkening transparent edges", () => {
    const png = encodePng(256, 256, disc(256));
    const img = decodePng(png);
    expect([img.width, img.height]).toEqual([256, 256]);
    const small = resizeSquare(img, 16);
    expect(pixel(small, 8, 8)).toEqual([200, 30, 40, 255]);
    expect(pixel(small, 0, 0)[3]).toBe(0);
    // An edge pixel is partly transparent but keeps the disc's colour (no dark fringe).
    const edge = small.rgba.findIndex((v, i) => i % 4 === 3 && v > 0 && v < 255);
    expect([...small.rgba.subarray(edge - 3, edge)]).toEqual([200, 30, 40]);
  });

  it("reads an RGB (no alpha) PNG and centre-crops a wide image to a square", () => {
    const rgb = new Uint8Array(300 * 200 * 3).fill(255);
    const png = encodePng(300, 200, rgb, { channels: 3 });
    const square = resizeSquare(decodePng(png), 32);
    expect([square.width, square.height]).toEqual([32, 32]);
    expect(pixel(square, 16, 16)).toEqual([255, 255, 255, 255]);
  });

  it("reads the extension's existing icon", () => {
    const img = decodePng(readFileSync(ICON128));
    expect([img.width, img.height]).toEqual([128, 128]);
  });

  it("writes every toolbar and store size and points the manifest at them", () => {
    tmp = mkdtempSync(join(tmpdir(), "icons-"));
    writeFileSync(join(tmp, "logo.png"), encodePng(512, 512, disc(512)));
    writeFileSync(join(tmp, "manifest.json"), JSON.stringify({ name: "x", action: { default_popup: "popup.html" } }));
    makeIcons(join(tmp, "logo.png"), join(tmp, "icons"), join(tmp, "manifest.json"));
    for (const size of [16, 32, 48, 128]) {
      expect(decodePng(readFileSync(join(tmp, "icons", `icon${size}.png`))).width).toBe(size);
    }
    const manifest = JSON.parse(readFileSync(join(tmp, "manifest.json"), "utf8"));
    expect(manifest.icons).toEqual({ 16: "icons/icon16.png", 32: "icons/icon32.png", 48: "icons/icon48.png", 128: "icons/icon128.png" });
    expect(manifest.action).toEqual({ default_popup: "popup.html", default_icon: { 16: "icons/icon16.png", 32: "icons/icon32.png" } });
  });

  it("trims the master's transparent margin for the 16 and 32 px toolbar icons, keeping it at 48 and 128", () => {
    tmp = mkdtempSync(join(tmpdir(), "icons-"));
    // A disc taking up the middle half of the canvas: a quarter-width transparent margin all round.
    const size = 512;
    const rgba = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if ((x - 255.5) ** 2 + (y - 255.5) ** 2 < 128 ** 2) rgba.set([200, 30, 40, 255], (y * size + x) * 4);
      }
    }
    writeFileSync(join(tmp, "logo.png"), encodePng(size, size, rgba));
    makeIcons(join(tmp, "logo.png"), join(tmp, "icons"));
    const icon = (s: number) => decodePng(readFileSync(join(tmp, "icons", `icon${s}.png`)));
    expect(pixel(icon(16), 0, 8)[3]).toBeGreaterThan(200); // the disc reaches the toolbar icon's edge
    expect(pixel(icon(32), 0, 16)[3]).toBeGreaterThan(200);
    expect(pixel(icon(128), 8, 64)[3]).toBe(0); // the store icon keeps the margin
  });

  it("refuses files that aren't PNGs", () => {
    expect(() => decodePng(Buffer.from("not a png"))).toThrow(/PNG/);
  });
});
