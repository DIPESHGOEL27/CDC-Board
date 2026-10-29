// Dependency-free so client components can import it without pulling in the database layer.
export type PushPrefs = {
  types: string[];
  jobsScope: "eligible" | "all";
  noticeTypes: string[];
  companyContains: string;
  minCtcLpa: number | null;
};

export const DEFAULT_PUSH_PREFS: PushPrefs = {
  types: ["notice.new", "job.new", "job.window_changed", "deadline"],
  jobsScope: "eligible",
  noticeTypes: [],
  companyContains: "",
  minCtcLpa: null,
};

const TYPES = new Set(DEFAULT_PUSH_PREFS.types);

/** Validates untrusted input into a complete PushPrefs object. */
export function sanitizePrefs(input: unknown): PushPrefs {
  const p = (input && typeof input === "object" ? input : {}) as Partial<Record<keyof PushPrefs, unknown>>;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const minCtc = typeof p.minCtcLpa === "number" && Number.isFinite(p.minCtcLpa) && p.minCtcLpa >= 0 ? p.minCtcLpa : null;
  return {
    types: strings(p.types).filter((t) => TYPES.has(t)),
    jobsScope: p.jobsScope === "all" ? "all" : "eligible",
    noticeTypes: strings(p.noticeTypes).slice(0, 20).map((t) => t.slice(0, 40)),
    companyContains: typeof p.companyContains === "string" ? p.companyContains.trim().slice(0, 60) : "",
    minCtcLpa: minCtc,
  };
}

// Browser push services. The server POSTs to subscription endpoints, so accept only these hosts.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /\.notify\.windows\.com$/];

export function isPushServiceEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}
