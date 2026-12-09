// Company drive-day labels ("Day 0", "Day 1", "Day 0–2") and Intraday interview venue summaries,
// built from CDC's tentative basket notices, interview-date notices, and Intraday PDFs.

import type { IntradaySheet } from "@/lib/rooms/store";
import { companyNameKey, sameCompany } from "@/lib/schedule/match";

export type CompanyDriveLabel = {
  /** Most specific known day badge, e.g. "Day 0", "Day 1", or "Day 0–2". */
  day: string | null;
  detail: string;
  /** True when listed in CDC's early placement drive basket (e.g. till 2nd December). */
  inEarlyBasket: boolean;
  intraday: { mode: string; reportingRoom: string; allottedRooms: string; profile: string } | null;
};

export type BasketInfo = { label: string; detail: string; companies: string[] };

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const BASKET_RE = /\btentative\s{1,3}basket\s{1,3}of\s{1,3}companies\b/i;
const TILL_RE = /\btill\s{1,3}(\d{1,2})(?:st|nd|rd|th)?\s{1,3}(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}/i;
const DAY_WORD_RE = /\bday[\s-]{0,2}(\d{1,2})\b/i;
const INTERVIEW_DATE_RE =
  /\b(?:interview|slot|intraday|schedule)s?[^.\n]{0,70}\b(\d{1,2})(?:st|nd|rd|th)?\s{1,3}(nov|dec)[a-z]{0,6}\b/i;
const FOR_DATE_RE = /\bfor\s{1,3}(\d{1,2})(?:st|nd|rd|th)?\s{1,3}(nov|dec)[a-z]{0,6}\b/i;

const CAP_MONTH = (m: string) => `${m[0].toUpperCase()}${m.slice(1, 3).toLowerCase()}`;

function dayFromMonthDate(dayNum: number, monthPrefix: string): string | null {
  const m = monthPrefix.slice(0, 3).toLowerCase();
  if (m === "nov" && dayNum === 30) return "Day 0";
  if (m === "dec" && dayNum >= 1 && dayNum <= 20) return `Day ${dayNum}`;
  return null;
}

/** Parses "tentative basket of companies expected to participate in the placement drive till 2nd December 2026". */
export function parseBasketNotice(text: string): BasketInfo | null {
  if (!BASKET_RE.test(text)) return null;
  const till = TILL_RE.exec(text);
  const cutoffDay = till ? Number(till[1]) : null;
  const cutoffMonth = till ? till[2].slice(0, 3).toLowerCase() : "";
  const label = cutoffMonth === "dec" && cutoffDay != null && cutoffDay <= 2 ? "Day 0–2" : till ? `Till ${cutoffDay} ${CAP_MONTH(till[2])}` : "Early drive";
  const detail = till ? `Tentative basket till ${cutoffDay} ${CAP_MONTH(till[2])}` : "Tentative placement basket";

  const body = text.replace(/\bCDC,\s*IIT\s*Kharagpur\b[\s\S]*$/i, "");
  const companies = body
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d{1,3}[.)]\s*/, "").trim())
    .filter(
      (line) =>
        line.length >= 2 &&
        line.length <= 100 &&
        !/^(?:the following is|students are advised|all students|note:|please\b)/i.test(line),
    );
  if (!companies.length) return null;
  return { label, detail, companies };
}

/** Infers the placement day ("Day 0", "Day 1", ...) for an Intraday venue sheet. */
export function intradayDayLabel(sheet: { company: string; content: string; postedAt: string | null }): string {
  const combined = `${sheet.company} ${sheet.content}`;
  const explicitDay = DAY_WORD_RE.exec(combined);
  if (explicitDay) return `Day ${Number(explicitDay[1])}`;
  const explicitDate = INTERVIEW_DATE_RE.exec(combined) ?? FOR_DATE_RE.exec(combined);
  if (explicitDate) {
    const mapped = dayFromMonthDate(Number(explicitDate[1]), explicitDate[2]);
    if (mapped) return mapped;
  }
  if (!sheet.postedAt) return "Intraday";
  const ist = new Date(new Date(sheet.postedAt).getTime() + IST_OFFSET_MS);
  const month = ist.getUTCMonth(); // 10 = Nov, 11 = Dec
  const dom = ist.getUTCDate();
  const hour = ist.getUTCHours();
  if (month === 10 && (dom === 29 || (dom === 30 && hour < 18))) return "Day 0";
  if (month === 10 && dom === 30 && hour >= 18) return "Day 1";
  if (month === 11 && dom >= 1 && dom <= 20) return `Day ${hour >= 18 ? dom + 1 : dom}`;
  return "Intraday";
}

function explicitInterviewDay(text: string): string | null {
  const head = text.slice(0, 800);
  const d = DAY_WORD_RE.exec(head);
  if (d) return `Day ${Number(d[1])}`;
  const m = INTERVIEW_DATE_RE.exec(head) ?? FOR_DATE_RE.exec(head);
  return m ? dayFromMonthDate(Number(m[1]), m[2]) : null;
}

export function buildCompanyLabels({
  jobCompanies,
  notices,
  intraday = [],
}: {
  jobCompanies: { company: string; profile: string }[];
  notices: { noticeKey: string; company: string; category: string; text: string; noticeAt: Date | null }[];
  intraday?: Pick<IntradaySheet, "company" | "content" | "postedAt" | "entries">[];
}): Map<string, CompanyDriveLabel> {
  const labels = new Map<string, CompanyDriveLabel>();
  const jobsByKey = new Map<string, { name: string; profiles: string[] }>();
  for (const j of jobCompanies) {
    const key = companyNameKey(j.company);
    if (!key) continue;
    const cur = jobsByKey.get(key) ?? { name: j.company, profiles: [] };
    if (j.profile) cur.profiles.push(j.profile.toLowerCase());
    jobsByKey.set(key, cur);
  }
  const jobEntries = [...jobsByKey.entries()];

  const resolveKeys = (rawName: string, hintText = ""): string[] => {
    const exact = companyNameKey(rawName);
    if (!exact) return [];
    if (jobsByKey.has(exact)) return [exact];
    const lowerHint = hintText.toLowerCase();
    const profileMatch = jobEntries.filter(
      ([, v]) => (sameCompany(rawName, v.name) || sameCompany(v.name, rawName)) && v.profiles.some((p) => lowerHint.includes(p)),
    );
    if (profileMatch.length) return profileMatch.map(([k]) => k);
    const prefix = jobEntries.filter(([, v]) => sameCompany(rawName, v.name));
    if (prefix.length === 1) return [prefix[0][0]];
    return [exact];
  };

  const upsert = (key: string, patch: Partial<CompanyDriveLabel> & { specificDay?: boolean }) => {
    const cur = labels.get(key) ?? { day: null, detail: "", inEarlyBasket: false, intraday: null };
    const nextDay = patch.specificDay || !cur.day ? (patch.day ?? cur.day) : cur.day;
    const nextDetail = patch.specificDay || !cur.detail ? (patch.detail ?? cur.detail) : cur.detail;
    labels.set(key, {
      day: nextDay,
      detail: nextDetail,
      inEarlyBasket: cur.inEarlyBasket || Boolean(patch.inEarlyBasket),
      intraday: cur.intraday ?? patch.intraday ?? null,
    });
  };

  // 1. Apply tentative early-drive basket(s).
  for (const n of notices) {
    const basket = parseBasketNotice(n.text);
    if (!basket) continue;
    for (const rawCompany of basket.companies) {
      for (const key of resolveKeys(rawCompany)) {
        upsert(key, { day: basket.label, detail: basket.detail, inEarlyBasket: true });
      }
    }
  }

  // 2. Apply explicit interview-day notices ("interview shortlist ... for 30th November", "Day 1"), never test shortlists.
  for (const n of notices) {
    if (!n.company || /^multiple\s+compan/i.test(n.company) || /placement\s+process/i.test(n.company)) continue;
    const head = n.text.slice(0, 500);
    if (!/\binterview\b/i.test(head) || /\b(?:test\s+shortlist|for\s+the\s+(?:assessment|test|coding\s+round))\b/i.test(head)) continue;
    const day = explicitInterviewDay(n.text);
    if (!day) continue;
    for (const key of resolveKeys(n.company, n.text.slice(0, 1200))) {
      upsert(key, { day, detail: `${day} interviews`, specificDay: true });
    }
  }

  // 3. Apply Intraday sheets (already sorted newest first, so keep the newest venue per company).
  for (const sheet of intraday) {
    const day = intradayDayLabel(sheet);
    for (const row of sheet.entries) {
      for (const key of resolveKeys(row.company, row.profile)) {
        upsert(key, {
          day,
          detail: row.reportingRoom ? `${day} · Report ${row.reportingRoom}` : day,
          specificDay: day !== "Intraday",
          intraday: {
            mode: row.mode,
            reportingRoom: row.reportingRoom,
            allottedRooms: row.allottedRooms,
            profile: row.profile,
          },
        });
      }
    }
  }

  return labels;
}
