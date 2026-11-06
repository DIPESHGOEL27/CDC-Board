import { deflateSync } from "node:zlib";

export type PdfCell = { x: number; y: number; text: string };

const escape = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`);

/**
 * A minimal real PDF (Helvetica, one text item per cell) for exercising pdf.js in tests. `extraStream` adds a
 * Flate-compressed stream object of those bytes (for "decompression bomb" tests); `repeat` repeats each page's text
 * operators that many times, and `sharedContent` makes every page draw the first page's content (both for "slow to
 * read" tests: a file with many pages reusing one big content stream).
 */
export function makePdf(
  pages: PdfCell[][],
  opts: { extraStream?: Buffer; repeat?: number; sharedContent?: boolean } = {},
): Uint8Array<ArrayBuffer> {
  const bodies: Buffer[] = [];
  const add = (body: string | Buffer) => bodies.push(Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"));
  const stream = (data: Buffer, dict = "") =>
    Buffer.concat([Buffer.from(`<< /Length ${data.length}${dict} >>\nstream\n`, "latin1"), data, Buffer.from("\nendstream", "latin1")]);

  const pageIds = pages.map((_, i) => 4 + i * 2);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  pages.forEach((cells, i) => {
    const contents = opts.sharedContent ? pageIds[0] + 1 : pageIds[i] + 1;
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contents} 0 R >>`);
    const ops = cells.map((c) => `BT /F1 10 Tf 1 0 0 1 ${c.x} ${c.y} Tm (${escape(c.text)}) Tj ET`).join("\n");
    const content = opts.sharedContent && i > 0 ? "" : Array.from({ length: opts.repeat ?? 1 }, () => ops).join("\n");
    add(stream(deflateSync(Buffer.from(content, "latin1")), " /Filter /FlateDecode"));
  });
  if (opts.extraStream) add(stream(deflateSync(opts.extraStream), " /Filter /FlateDecode"));

  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets: number[] = [];
  let size = parts[0].length;
  bodies.forEach((body, i) => {
    const obj = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), body, Buffer.from("\nendobj\n", "latin1")]);
    offsets.push(size);
    parts.push(obj);
    size += obj.length;
  });
  const xref = [`xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`, "latin1"));
  return new Uint8Array(Buffer.concat(parts));
}
