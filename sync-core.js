// Pure helpers for the contributor mode. UMD: `SyncCore` in the service worker, module.exports under Node (tests).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SyncCore = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  /** Same semantics as web/lib/erp/classify.ts: never mistake a login page for data. */
  function classifyErpResponse(body) {
    const text = body || "";
    if (/<rows\b/.test(text) && /<row\b/.test(text)) {
      if (/TPJNFView\(/.test(text)) return "jobs_grid";
      if (/ViewNotice\s*\(/.test(text)) return "notices_grid";
      return "unknown";
    }
    if (/<rows\b/.test(text)) return "empty_grid";
    if (/<h4>\s*Job Profile\s*<\/h4>/i.test(text)) return "job_detail";
    if (/<form\b/i.test(text) && /login/i.test(text)) return "no_session";
    return "unknown";
  }

  /**
   * Blanks the student's own Application status (9th cell, index 8) in every job row.
   * Everything else stays byte-identical so the server can still parse the raw grid.
   */
  function redactJobListXml(xml) {
    return xml.replace(/<row\b[^>]*>[\s\S]*?<\/row>/g, (row) => {
      let index = -1;
      return row.replace(/<cell>[\s\S]*?<\/cell>/g, (cell) => {
        index += 1;
        return index === 8 ? "<cell><![CDATA[]]></cell>" : cell;
      });
    });
  }

  async function sha256Hex(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function gzip(text) {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function containsRollNumber(body, rollNo) {
    return Boolean(rollNo) && (body || "").toUpperCase().includes(String(rollNo).toUpperCase());
  }

  /** "2026-2027-171-3" -> { year: "2026-2027", comId: "171", jnfId: "3" } */
  function parseJobKey(key) {
    const match = /^(\d{4}-\d{4})-(\d+)-(\d+)$/.exec(key || "");
    return match ? { year: match[1], comId: match[2], jnfId: match[3] } : null;
  }

  return { classifyErpResponse, redactJobListXml, sha256Hex, gzip, containsRollNumber, parseJobKey };
});
