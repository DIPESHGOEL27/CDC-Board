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
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${Math.floor(hours)} h ${Math.round((hours % 1) * 60)} min`;
  return `${Math.floor(hours / 24)} d ${Math.round(hours % 24)} h`;
}
