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
    if (/class="header"[^>]*>\s*Job Profile\s*</i.test(text) && /Cost to Company per year|Stipend per month/i.test(text)) {
      return "job_listing";
    }
    if (/id=["']?printableArea/i.test(text) && /<b>\s*Type\s*<\/b>\s*:/i.test(text)) return "notice_detail";
    if (/<form\b/i.test(text) && /login/i.test(text)) return "no_session";
    return "unknown";
  }

  /** Blanks one cell in every grid row; everything else stays byte-identical for the server's parser. */
  function blankCell(xml, cellIndex) {
    return xml.replace(/<row\b[^>]*>[\s\S]*?<\/row>/g, (row) => {
      let index = -1;
      return row.replace(/<cell>[\s\S]*?<\/cell>/g, (cell) => {
        index += 1;
        return index === cellIndex ? "<cell><![CDATA[]]></cell>" : cell;
      });
    });
  }

  /** Job grid: removes the student's own Application status (cell index 8). */
  function redactJobListXml(xml) {
    return blankCell(xml, 8);
  }

  /** Notice grid: removes the hidden noticeBy column (cell index 5), the posting student's roll number. */
  function redactNoticesXml(xml) {
    return blankCell(xml, 5);
  }

  /**
   * Every ERP fetch uses these options. When an ERP app session has lapsed, ERP redirects to
   * /SSOAdministration/logout.htm; following that from a background fetch ends the user's whole ERP sign-in.
   */
  const ERP_FETCH_INIT = { credentials: "include", redirect: "manual" };

  /** ERP's JSP pages are ISO-8859-1/windows-1252; response.text() would assume UTF-8 and garble quotes and dashes. */
  async function decodeErpBody(response) {
    const type = (response.headers && response.headers.get("content-type")) || "";
    const charset = (/charset=([\w-]+)/i.exec(type) || [])[1];
    if (!charset || /^utf-?8$/i.test(charset) || typeof response.arrayBuffer !== "function") return response.text();
    try {
      return new TextDecoder(charset).decode(await response.arrayBuffer());
    } catch {
      return response.text();
    }
  }

  /** A redirect (opaque under redirect:"manual") means no session; its body is never read. */
  async function readErpResponse(response) {
    const status = Number(response.status) || 0;
    if (response.type === "opaqueredirect" || (status >= 300 && status < 400)) return { kind: "no_session", text: "" };
    const text = await decodeErpBody(response);
    return { kind: classifyErpResponse(text), text };
  }

  /** A PDF starts with "%PDF-" within its first 1 KB (the board checks the same). */
  function isPdfBytes(bytes) {
    let head = "";
    for (const b of bytes.subarray(0, 1024)) head += String.fromCharCode(b);
    return head.includes("%PDF-");
  }

  /** A notice attachment's bytes: { kind: "pdf", bytes }, or why not (ERP's sign-in page means no session). */
  function classifyErpPdf(bytes, maxBytes) {
    if (bytes.byteLength > maxBytes) return { kind: "too_large" };
    if (isPdfBytes(bytes)) return { kind: "pdf", bytes };
    const text = new TextDecoder("latin1").decode(bytes.subarray(0, 64 * 1024));
    return { kind: classifyErpResponse(text) === "no_session" ? "no_session" : "not_pdf" };
  }

  /** The body as bytes, or null once it passes maxBytes (ERP sends files chunked, without a length; the rest isn't read). */
  async function readCappedBytes(response, maxBytes) {
    if (!response.body || typeof response.body.getReader !== "function") {
      const all = new Uint8Array(await response.arrayBuffer());
      return all.byteLength > maxBytes ? null : all;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.byteLength;
    }
    return out;
  }

  /** ERP's answer for AdmFilePDF.htm. Like readErpResponse, a redirect means no session and its body is never read. */
  async function readErpPdf(response, maxBytes) {
    const status = Number(response.status) || 0;
    if (response.type === "opaqueredirect" || (status >= 300 && status < 400)) return { kind: "no_session" };
    const length = Number(response.headers && response.headers.get("content-length")) || 0;
    if (length > maxBytes) return { kind: "too_large" };
    const bytes = await readCappedBytes(response, maxBytes);
    return bytes ? classifyErpPdf(bytes, maxBytes) : { kind: "too_large" };
  }

  /** True for ERP's SSO sign-in page; judged by host and path only (its query names other ERP pages). */
  function isErpLoginUrl(url) {
    try {
      const u = new URL(url);
      return u.hostname === "erp.iitkgp.ac.in" && u.pathname.toLowerCase() === "/ssoadministration/login.htm";
    } catch {
      return false;
    }
  }

  /** True for an ERP page that only loads when signed in: any erp.iitkgp.ac.in page outside the SSO sign-in pages. */
  function isErpSignedInPage(url) {
    try {
      const u = new URL(url);
      return u.hostname === "erp.iitkgp.ac.in" && !u.pathname.toLowerCase().startsWith("/ssoadministration/");
    } catch {
      return false;
    }
  }

  /** "DD-MM-YYYY HH:MM" in IST, as ERP writes notice times. */
  function erpIstDateTime(iso) {
    const t = Date.parse(iso || "");
    if (Number.isNaN(t)) return "";
    const s = new Date(t + 5.5 * 60 * 60 * 1000).toISOString();
    return `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)} ${s.slice(11, 16)}`;
  }

  /** A notice from the board's API in the shape the popup keeps notices read from ERP. */
  function boardNoticeToLocal(item) {
    return {
      id: String(item.noticeId || ""),
      company: item.company || "",
      category: item.category || "",
      type: item.type || "",
      content: item.content || "",
      dateTime: erpIstDateTime(item.noticeAt),
    };
  }

  async function sha256Hex(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function gzip(text) {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /**
   * The shareable part of ERP's listing page: from the "Company :" row to the end of the departments table.
   * Everything above it (Apply with CV / View applied Resume) is personal, so it is never uploaded.
   */
  function listingSection(html) {
    const page = html || "";
    const start = page.search(/<tr>\s*<td class="header"[^>]*>\s*Company\s*:/i);
    const end = page.lastIndexOf("</table>");
    if (start < 0 || end < start) return "";
    return page
      .slice(start, end + "</table>".length)
      .replace(/<script\b[\s\S]*?<\/script>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "");
  }

  /**
   * ERP's notice page (ShowContent.jsp) without its print button: just the notice's own div. Found by scanning, as
   * the server does; a lazy regex would rescan the page from every start on a page that never closes the div.
   */
  function noticeSection(html) {
    const page = html || "";
    const lower = page.toLowerCase();
    const id = lower.search(/id=["']?printablearea\b/);
    const open = id < 0 ? -1 : lower.lastIndexOf("<div", id);
    const end = open < 0 ? -1 : lower.indexOf("</div>", id);
    if (end < 0 || lower.lastIndexOf("<", id) !== open) return "";
    return `<div id="printableArea">${page.slice(lower.indexOf(">", id) + 1, end)}</div>`;
  }

  /** Removes every occurrence of the student's roll number (pages echo it in links); the rest is unchanged. */
  function stripRollNumber(body, rollNo) {
    if (!rollNo) return body || "";
    const escaped = String(rollNo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return (body || "").replace(new RegExp(escaped, "gi"), "");
  }

  function containsRollNumber(body, rollNo) {
    return Boolean(rollNo) && (body || "").toUpperCase().includes(String(rollNo).toUpperCase());
  }

  /** "2026-2027-171-3" -> { year: "2026-2027", comId: "171", jnfId: "3" } */
  function parseJobKey(key) {
    const match = /^(\d{4}-\d{4})-(\d+)-(\d+)$/.exec(key || "");
    return match ? { year: match[1], comId: match[2], jnfId: match[3] } : null;
  }

  /** The board keys ("year-comId-jnfId") of the jobs in this browser's list that ERP shows as applied, sorted. */
  function appliedJobKeys(jobs) {
    const keys = Object.values(jobs || {})
      .filter((job) => job && job.hasApplied)
      .map((job) => `${job.year}-${job.comId}-${job.jnfId}`)
      .filter((key) => parseJobKey(key));
    return [...new Set(keys)].sort();
  }

  return {
    ERP_FETCH_INIT,
    readErpResponse,
    readErpPdf,
    classifyErpPdf,
    isErpLoginUrl,
    isErpSignedInPage,
    boardNoticeToLocal,
    classifyErpResponse,
    redactJobListXml,
    redactNoticesXml,
    sha256Hex,
    gzip,
    listingSection,
    noticeSection,
    stripRollNumber,
    containsRollNumber,
    parseJobKey,
    appliedJobKeys,
  };
});
