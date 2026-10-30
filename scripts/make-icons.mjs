#!/usr/bin/env node
// Makes the extension's icons from one square master logo:
//   node scripts/make-icons.mjs <master.png> [iconsDir=icons] [manifest=manifest.json]
// Writes icon16/32/48/128.png (toolbar, extensions page, store) and points manifest.json at them; the toolbar sizes
// drop the logo's transparent margin.
// A non-square master is centre-cropped. No dependencies: a small PNG reader/writer and an area-average resize
// that weights by transparency, so soft edges don't pick up a dark fringe.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";

export const SIZES = [16, 32, 48, 128];
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** { width, height, rgba } from PNG bytes (8- or 16-bit, any colour type, not interlaced). */
export function decodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error("Not a PNG file: save the logo as PNG");
  }
  let header;
  let palette;
  let paletteAlpha;
  const idat = [];
  for (let at = 8; at < buf.length; ) {
    const length = buf.readUInt32BE(at);
    const type = buf.toString("latin1", at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      header = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], colorType: data[9], interlace: data[12] };
    } else if (type === "PLTE") palette = data;
    else if (type === "tRNS") paletteAlpha = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    at += 12 + length;
  }
  if (!header) throw new Error("Not a PNG file: no header");
  const { width, height, depth, colorType, interlace } = header;
  const channels = CHANNELS[colorType];
  if (!channels) throw new Error(`Unsupported PNG colour type ${colorType}`);
  if (interlace) throw new Error("Interlaced PNGs aren't supported: re-save the logo without interlacing");
  if (depth !== 8 && depth !== 16) throw new Error(`Unsupported PNG bit depth ${depth}: re-save as 8-bit`);
  if (colorType === 3 && depth !== 8) throw new Error("Unsupported palette PNG: re-save as 8-bit RGBA");

  const bytes = depth / 8;
  const bpp = channels * bytes;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    const prev = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i += 1) {
      const a = i >= bpp ? out[i - bpp] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= bpp ? prev[i - bpp] : 0;
      const predictor = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
      if (predictor === undefined) throw new Error(`Corrupt PNG: unknown row filter ${filter}`);
      out[i] = (line[i] + predictor) & 0xff;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  const sample = (p, ch) => pixels[p * bpp + ch * bytes]; // high byte of 16-bit samples
  for (let p = 0; p < width * height; p += 1) {
    let px;
    if (colorType === 6) px = [sample(p, 0), sample(p, 1), sample(p, 2), sample(p, 3)];
    else if (colorType === 2) px = [sample(p, 0), sample(p, 1), sample(p, 2), 255];
    else if (colorType === 4) px = [sample(p, 0), sample(p, 0), sample(p, 0), sample(p, 1)];
    else if (colorType === 0) px = [sample(p, 0), sample(p, 0), sample(p, 0), 255];
    else {
      const index = pixels[p];
      px = [palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2], paletteAlpha?.[index] ?? 255];
    }
    rgba.set(px, p * 4);
  }
  return { width, height, rgba };
}

/** The image centre-cropped to a square and shrunk to size×size by area averaging, weighted by alpha. */
export function resizeSquare(img, size) {
  const side = Math.min(img.width, img.height);
  const left = Math.floor((img.width - side) / 2);
  const top = Math.floor((img.height - side) / 2);
  const scale = side / size;
  const out = new Uint8Array(size * size * 4);
  for (let ty = 0; ty < size; ty += 1) {
    const y0 = ty * scale;
    const y1 = y0 + scale;
    for (let tx = 0; tx < size; tx += 1) {
      const x0 = tx * scale;
      const x1 = x0 + scale;
      let r = 0;
      let g = 0;
      let b = 0;
      let alpha = 0;
      let weight = 0;
      for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy += 1) {
        const wy = Math.min(sy + 1, y1) - Math.max(sy, y0);
        for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx += 1) {
          const w = wy * (Math.min(sx + 1, x1) - Math.max(sx, x0));
          const i = ((top + sy) * img.width + left + sx) * 4;
          const a = img.rgba[i + 3] * w;
          r += img.rgba[i] * a;
          g += img.rgba[i + 1] * a;
          b += img.rgba[i + 2] * a;
          alpha += a;
          weight += w;
        }
      }
      const o = (ty * size + tx) * 4;
      if (alpha > 0) out.set([Math.round(r / alpha), Math.round(g / alpha), Math.round(b / alpha)], o);
      out[o + 3] = Math.round(alpha / weight);
    }
  }
  return { width: size, height: size, rgba: out };
}

function chunk(type, data) {
  const typed = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed) >>> 0);
  return Buffer.concat([length, typed, crc]);
}

/** PNG bytes for width×height pixels with 4 (RGBA) or 3 (RGB) channels. */
export function encodePng(width, height, data, { channels = 4 } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 4 ? 6 : 2;
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) raw.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const TOOLBAR_MAX = 32; // 16 and 32 px icons sit in Chrome's toolbar, where a transparent margin wastes the space

/** The image cut to the square around its visible pixels (alpha > 8), so a logo with margins fills a small icon. */
export function trimToContent(img) {
  let x0 = img.width;
  let y0 = img.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      if (img.rgba[(y * img.width + x) * 4 + 3] > 8) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  }
  if (x1 < 0) return img;
  const side = Math.max(x1 - x0 + 1, y1 - y0 + 1);
  const left = Math.round((x0 + x1 + 1 - side) / 2);
  const top = Math.round((y0 + y1 + 1 - side) / 2);
  const rgba = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y += 1) {
    const sy = top + y;
    if (sy < 0 || sy >= img.height) continue;
    for (let x = 0; x < side; x += 1) {
      const sx = left + x;
      if (sx >= 0 && sx < img.width) rgba.set(img.rgba.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * side + x) * 4);
    }
  }
  return { width: side, height: side, rgba };
}

/**
 * Writes icon<size>.png for every size into iconsDir and, if given, points the manifest's icons at them. The 16 and
 * 32 px toolbar icons use the logo without its transparent margin; 48 and 128 px keep the master's composition.
 */
export function makeIcons(masterPath, iconsDir, manifestPath) {
  const master = decodePng(readFileSync(masterPath));
  const trimmed = trimToContent(master);
  mkdirSync(iconsDir, { recursive: true });
  for (const size of SIZES) {
    const icon = resizeSquare(size <= TOOLBAR_MAX ? trimmed : master, size);
    writeFileSync(join(iconsDir, `icon${size}.png`), encodePng(size, size, icon.rgba));
  }
  if (!manifestPath) return;
  const folder = relative(dirname(resolve(manifestPath)), resolve(iconsDir)).split("\\").join(posix.sep);
  const path = (size) => posix.join(folder, `icon${size}.png`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.icons = Object.fromEntries(SIZES.map((s) => [s, path(s)]));
  manifest.action = { ...manifest.action, default_icon: { 16: path(16), 32: path(32) } };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [master, iconsDir = "icons", manifest = "manifest.json"] = process.argv.slice(2);
  if (!master) {
    console.error("Usage: node scripts/make-icons.mjs <master.png> [iconsDir=icons] [manifest=manifest.json]");
    process.exitCode = 1;
  } else {
    try {
      const { width, height } = decodePng(readFileSync(master));
      if (width < 512 || height < 512) console.warn(`Warning: master is ${width}×${height}; 1024×1024 gives crisper icons.`);
      makeIcons(master, iconsDir, manifest);
      console.log(`Wrote ${SIZES.map((s) => `icon${s}.png`).join(", ")} to ${iconsDir} and updated ${manifest}.`);
    } catch (err) {
      console.error(`Icon export failed: ${err.message}`);
      process.exitCode = 1;
    }
  }
}
