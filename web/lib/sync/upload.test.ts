import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readUploadBody, sha256Hex } from "./upload";

const post = (body: Uint8Array) => new Request("http://x/upload", { method: "POST", body: new Uint8Array(body) });

describe("readUploadBody", () => {
  it("returns the decompressed text when the hash matches", async () => {
    const text = "<rows><row id='0'></row></rows>";
    const result = await readUploadBody(post(gzipSync(text)), await sha256Hex(text));
    expect(result).toMatchObject({ text });
  });

  it("rejects a body whose hash doesn't match", async () => {
    const result = await readUploadBody(post(gzipSync("hello")), await sha256Hex("other"));
    expect(result).toEqual({ error: "hash_mismatch" });
  });

  it("rejects a body that isn't gzip", async () => {
    const result = await readUploadBody(post(new TextEncoder().encode("plain text")), await sha256Hex("plain text"));
    expect(result).toEqual({ error: "bad_gzip" });
  });

  it("cuts off a gzip bomb at 8 MB decompressed", async () => {
    const bomb = gzipSync(Buffer.alloc(9 * 1024 * 1024));
    expect(bomb.byteLength).toBeLessThan(4 * 1024 * 1024);
    const result = await readUploadBody(post(bomb), "0".repeat(64));
    expect(result).toEqual({ error: "too_large" });
  });

  it("rejects a compressed body over 4 MB", async () => {
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    const result = await readUploadBody(post(big), "0".repeat(64));
    expect(result).toEqual({ error: "too_large" });
  });
});
