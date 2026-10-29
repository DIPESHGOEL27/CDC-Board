const IST_OFFSET = "+05:30";

/**
 * ERP shows times in IST. Accepts "DD-MM-YYYY HH:MM" (notices) and "YYYY-MM-DD HH:MM" (job grid).
 * Returns null for anything else, including impossible dates such as 31 February.
 */
export function parseIstDateTime(raw: string): Date | null {
  const text = (raw ?? "").trim();
  const dmy = text.match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})/);
  const ymd = text.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
  const parts = dmy
    ? { y: dmy[3], m: dmy[2], d: dmy[1], hh: dmy[4], mm: dmy[5] }
    : ymd
      ? { y: ymd[1], m: ymd[2], d: ymd[3], hh: ymd[4], mm: ymd[5] }
      : null;
  if (!parts) return null;

  const date = new Date(`${parts.y}-${parts.m}-${parts.d}T${parts.hh}:${parts.mm}:00${IST_OFFSET}`);
  if (Number.isNaN(date.getTime())) return null;

  // Reject rollover (e.g. 31-02 silently becoming 03-03): the IST calendar day must match.
  const istDay = new Date(date.getTime() + 5.5 * 60 * 60 * 1000).getUTCDate();
  return istDay === Number(parts.d) ? date : null;
}
