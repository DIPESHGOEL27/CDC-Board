const INR_PER_LPA = 100_000;

export function formatIst(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatCtc(ctc: number | null, currency: string): string {
  if (ctc == null) return "—";
  if (currency === "INR") return `₹${(ctc / INR_PER_LPA).toFixed(1)} LPA`;
  return `${Math.round(ctc).toLocaleString("en-US")} ${currency}`;
}

export function timeAgo(value: Date | string | null, now = new Date()): string {
  if (!value) return "never";
  const minutes = Math.round((now.getTime() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export function hoursLeft(value: string | null, now = new Date()): number | null {
  return value ? (new Date(value).getTime() - now.getTime()) / 3_600_000 : null;
}

export function formatDuration(hours: number): string {
  // Round the total once, then split it: rounding each part on its own printed "29 h 60 min" and "4 d 24 h".
  const minutes = Math.max(1, Math.round(hours * 60));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) {
    const m = minutes % 60;
    return m ? `${Math.floor(minutes / 60)} h ${m} min` : `${minutes / 60} h`;
  }
  const wholeHours = Math.round(minutes / 60);
  const h = wholeHours % 24;
  return h ? `${Math.floor(wholeHours / 24)} d ${h} h` : `${wholeHours / 24} d`;
}
