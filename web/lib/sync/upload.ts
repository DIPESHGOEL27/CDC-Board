export const MAX_COMPRESSED_BYTES = 4 * 1024 * 1024;
export const MAX_DECOMPRESSED_BYTES = 8 * 1024 * 1024;

export type UploadBody = { text: string; bytes: number } | { error: "too_large" | "bad_gzip" | "hash_mismatch" };

/** Reads a stream into memory, or null once it passes `cap` bytes (the rest is never read). */
export async function readCapped(stream: ReadableStream<Uint8Array>, cap: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Reads a gzip-compressed upload with hard size caps on both sides of decompression
 * (a gzip bomb is cut off at 8 MB), then checks the declared SHA-256 of the text.
 */
export async function readUploadBody(req: Request, declaredSha256: string): Promise<UploadBody> {
  if (!req.body) return { error: "bad_gzip" };
  const compressed = await readCapped(req.body, MAX_COMPRESSED_BYTES);
  if (!compressed) return { error: "too_large" };

  let decompressed: Uint8Array<ArrayBuffer> | null;
  try {
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    decompressed = await readCapped(stream, MAX_DECOMPRESSED_BYTES);
  } catch {
    return { error: "bad_gzip" };
  }
  if (!decompressed) return { error: "too_large" };

  const text = new TextDecoder().decode(decompressed);
  if ((await sha256Hex(text)) !== declaredSha256.trim().toLowerCase()) return { error: "hash_mismatch" };
  return { text, bytes: compressed.byteLength };
}
