// Reads CDC notice text: CV deadlines, changes (extended, postponed, ...) and company keys.
// Rules come from last season's notices (docs/research/2025-26-cdc-content.md). Pure; times are IST.
// UMD: `NoticeInsights` in extension pages, module.exports under Node (tests).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NoticeInsights = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const IST_OFFSET = 5.5 * HOUR;
  const MAX_AHEAD = 60 * DAY; // further out than this is probably a typo: flag, don't trust
  const WINDOW = 80; // the time and date of one deadline sit within this many characters
  const REACH = 20; // after "till", "deadline", ... the time or date must start this close
  const TIGHT_REACH = 4; // after "by" and "before" it must follow directly ("by 5 PM", not "by Google on ...")

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
  // A new deadline in an extension notice comes first, so a restated old one ("the deadline was ...") loses.
  const EXTENSION_KEYWORD = /\bextended\s+(?:till|until|up\s*to|upto|to)\b\s*:?/gi;
  const KEYWORD =
    /\b(?:till|until|upto|up to|on or before|before|by|deadline\s+(?:to|for)\s+[a-z ]{1,40}?\s+is|deadline(?:\s+to\s+apply)?(?:\s+is)?|last date(?:\s+to\s+apply)?(?:\s+is)?|closes?(?:\s+on|\s+at)?)\b\s*:?/gi;
  const TIGHT_KEYWORD = /^(?:by|before)\b/i;
  // Groups: 1-3 "11:59 PM" / "12 Noon"; 4-5 "17:00 hrs"; 6 "noon"; 7-8 bare 24-hour "18:00".
  const TIME =
    /\b(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?|noon\b|midnight\b)|\b(\d{1,2})[:.](\d{2})\s*(?:hrs?|hours)\b|\b(noon|midnight)\b|\b(1[3-9]|2[0-3]):([0-5]\d)\b/i;
  const DATES = [
    { re: new RegExp(`\\b(\\d{1,2})\\s*(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MONTH}(?:,?\\s*(\\d{4}))?`, "i"), get: (m) => [m[3], m[2], m[1]] },
    { re: new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(\\d{4}))?`, "i"), get: (m) => [m[3], m[1], m[2]] },
    { re: /\b(\d{4})-(\d{2})-(\d{2})\b/, get: (m) => [m[1], m[2], m[3]] },
    { re: /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/, get: (m) => [m[3].length === 2 ? `20${m[3]}` : m[3], m[2], m[1]] },
    { re: /\b(today|tonight|tomorrow)\b/i, relative: true },
  ];
  const STRUCTURED_END = /Ending At\s*\(yyyy-mm-dd\)\s*:?\s*(\d{4})-(\d{2})-(\d{2})/i;

  /** IST wall-clock parts to a Date; null for impossible dates. */
  function istDate(year, month, day, hour = 0, minute = 0) {
    const ms = Date.UTC(year, month - 1, day, hour, minute) - IST_OFFSET;
    const check = new Date(ms + IST_OFFSET);
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
    return new Date(ms);
  }

  function istParts(date) {
    const d = new Date(date.getTime() + IST_OFFSET);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }

  /** ERP's "DD-MM-YYYY HH:MM" (IST). */
  function parseErpDateTime(text) {
    const m = /^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(String(text || "").trim());
    return m ? istDate(+m[3], +m[2], +m[1], +(m[4] || 0), +(m[5] || 0)) : null;
  }

  /** Notices carry word joiners, direction marks and line breaks inside dates; parse a single-spaced copy. */
  function clean(text) {
    return String(text || "")
      .replace(/[​-‍⁠-⁯‪-‮﻿]/g, "")
      .replace(/\s+/g, " ");
  }

  function readTime(m) {
    if (m[7]) return [+m[7], +m[8]];
    if (m[6]) return m[6].toLowerCase() === "noon" ? [12, 0] : [23, 59];
    if (m[4]) return [+m[4], +m[5]];
    const suffix = m[3].toLowerCase().replace(/[.\s]/g, "");
    if (suffix === "noon") return [12, 0];
    if (suffix === "midnight") return [23, 59];
    let hour = +m[1];
    if (hour >= 13 && hour <= 23 && suffix === "pm") return [hour, +(m[2] || 0)]; // "16:00 PM"
    if (hour < 1 || hour > 12) return null;
    if (suffix === "am" && hour === 12) hour = 0;
    if (suffix === "pm" && hour !== 12) hour += 12;
    return [hour, +(m[2] || 0)];
  }

  function firstDate(text) {
    let best = null;
    for (const kind of DATES) {
      const m = kind.re.exec(text);
      if (m && (!best || m.index < best.m.index)) best = { m, kind };
    }
    return best;
  }

  /** Year-less dates take the posting year, rolling forward when that lands well in the past (Dec notice, Jan date). */
  function resolveDate(parts, postedAt) {
    const [y, mo, d] = parts;
    const month = /^\d+$/.test(mo) ? +mo : MONTHS[mo.slice(0, 3).toLowerCase()];
    if (y) return { year: +y, month, day: +d };
    const base = postedAt ? istParts(postedAt).year : istParts(new Date()).year;
    const probe = istDate(base, month, +d);
    const rolled = probe && postedAt && probe.getTime() < postedAt.getTime() - MAX_AHEAD;
    return { year: rolled ? base + 1 : base, month, day: +d };
  }

  function finish(at, postedAt, tentative) {
    if (!at) return null;
    const outOfRange =
      Boolean(postedAt) && (at.getTime() < postedAt.getTime() - HOUR || at.getTime() > postedAt.getTime() + MAX_AHEAD);
    return { at, ambiguous: outOfRange || tentative };
  }

  /** Reads a deadline that follows a keyword, within one sentence. */
  function deadlineAfter(text, from, postedAt, reach) {
    const window = text.slice(from, from + WINDOW).split(/\.\s+(?=[A-Z])/)[0];
    const time = TIME.exec(window);
    const date = firstDate(window);
    const starts = [time && time.index, date && date.m.index].filter((i) => i != null);
    if (!date || !starts.length || Math.min(...starts) > reach) return null;
    const hm = time ? readTime(time) : [23, 59];
    if (!hm) return null;
    const tentative = /tentative/i.test(window);
    if (date.kind.relative) {
      if (!postedAt || !time) return null;
      const { year, month, day } = istParts(postedAt);
      const at = istDate(year, month, day, hm[0], hm[1]);
      return finish(at && /tomorrow/i.test(date.m[1]) ? new Date(at.getTime() + DAY) : at, postedAt, tentative);
    }
    const { year, month, day } = resolveDate(date.kind.get(date.m), postedAt);
    return finish(month ? istDate(year, month, day, hm[0], hm[1]) : null, postedAt, tentative);
  }

  function scan(body, keyword, postedAt) {
    keyword.lastIndex = 0;
    for (let m = keyword.exec(body); m; m = keyword.exec(body)) {
      const reach = TIGHT_KEYWORD.test(m[0]) ? TIGHT_REACH : REACH;
      const found = deadlineAfter(body, m.index + m[0].length, postedAt, reach);
      if (found) return found;
    }
    return null;
  }

  /** The notice's deadline: { at: Date, ambiguous } or null. "extended till ..." wins over other mentions. */
  function findDeadline(text, postedAt) {
    const body = clean(text);
    const structured = STRUCTURED_END.exec(body);
    if (structured) return finish(istDate(+structured[1], +structured[2], +structured[3], 23, 59), postedAt, false);
    return scan(body, EXTENSION_KEYWORD, postedAt) || scan(body, KEYWORD, postedAt);
  }

  const sentences = (text) => clean(text).split(/(?<=[.!?])\s+/);
  const EVENT = /\b(?:test|interview|ppt|pre-placement talk|presentation|drive|process|session|webinar|workshop|recruitment|round|visit|submission|registration|gd|group discussion)s?\b/i;
  const WARNING = /failing which|otherwise|\belse\b|shall be cancel|will be cancel|liable/i;

  /** A real cancellation names what was cancelled and isn't a "failing which ... cancelled" warning. */
  function isCancellation(text) {
    return sentences(text).some((s) => /\bcancel+(?:ed|ation)\b|\bstands?\s+cancel/i.test(s) && EVENT.test(s) && !WARNING.test(s));
  }

  /** An extension of a deadline or submission, not of an offer. */
  function isExtension(text) {
    const t = clean(text);
    return (
      /\bextended\s+(?:till|until|up\s*to|upto)\b/i.test(t) ||
      /\b(?:deadline|submission|registration|last date|cv|form)\b[^.]{0,60}\b(?:been|is|are)\s+extended\b/i.test(t)
    );
  }

  /** "cancelled" | "postponed" | "rescheduled" | "reopened" | "extended" | "revised" | null, most serious first. */
  function detectChange(text) {
    const t = clean(text);
    if (isCancellation(t)) return "cancelled";
    if (/\bpostpone/i.test(t)) return "postponed";
    if (/\bre-?schedul|\bprepone/i.test(t)) return "rescheduled";
    if (/\bre-?open/i.test(t)) return "reopened";
    if (isExtension(t)) return "extended";
    if (/\brevised\b/i.test(t)) return "revised";
    return null;
  }

  /** A notice about submitting CVs or applying, as opposed to schedules, shortlists or rooms. */
  function isCvNotice(text) {
    const t = clean(text);
    if (/shortlist|report(?:ing)?\s+(?:to|at)\b|venue|room\s+allot/i.test(t)) return false;
    return /\bCVs?\b|curriculum vitae|\bapply\b|\bapplications?\b|\bregist(?:er|ration)\b|Ending At/i.test(t);
  }

  const COMPANY_NOISE = new Set(["pvt", "private", "ltd", "limited", "inc", "incorporated", "llp", "llc", "india", "the", "corporation", "co"]);
  // Notices filed under these "companies" cover many firms; one deadline can't stand for them.
  const PSEUDO_COMPANY = /\b(?:multiple|various|several|companies|opportunities|open house|general|cdc|placecom)\b/;

  /** Grouping key so "WIPRO Ltd." and "Wipro Limited" are one company. */
  function normalizeCompany(name) {
    const words = String(name || "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    const kept = words.filter((w) => !COMPANY_NOISE.has(w));
    return (kept.length ? kept : words).join(" ");
  }

  function noticeOrder(a, b) {
    if (a.postedAt && b.postedAt && a.postedAt.getTime() !== b.postedAt.getTime()) return a.postedAt - b.postedAt;
    return (Number(a.n.id) || 0) - (Number(b.n.id) || 0);
  }

  /**
   * One current CV deadline per company from notices ({ id, company, content, dateTime }), latest notice first.
   * `extended` means a notice moved a deadline that was still open (a new round after the old one closed is not an
   * extension). A later notice cancelling the submission removes the entry. Ambiguous and tentative dates are dropped.
   */
  function latestDeadlines(notices) {
    const ordered = [...(notices || [])].map((n) => ({ n, postedAt: parseErpDateTime(n.dateTime) })).sort(noticeOrder);
    const byCompany = new Map();
    for (const { n, postedAt } of ordered) {
      const key = normalizeCompany(n.company);
      if (!key || PSEUDO_COMPANY.test(key)) continue;
      const change = detectChange(n.content);
      if (change === "cancelled" && byCompany.has(key) && /\b(?:cv|submission|registration|application)/i.test(n.content)) {
        byCompany.delete(key);
        continue;
      }
      if (!isCvNotice(n.content)) continue;
      const found = findDeadline(n.content, postedAt);
      if (!found || found.ambiguous) continue;
      const prev = byCompany.get(key);
      const stillOpen = Boolean(prev && postedAt && prev.at.getTime() >= postedAt.getTime() - HOUR);
      const extended = change === "extended" || (stillOpen && (found.at > prev.at || prev.extended));
      byCompany.set(key, { key, company: n.company, at: found.at, extended, change, noticeId: String(n.id) });
    }
    return [...byCompany.values()].sort((a, b) => a.at - b.at);
  }

  return { parseErpDateTime, findDeadline, detectChange, isCvNotice, normalizeCompany, latestDeadlines };
});
