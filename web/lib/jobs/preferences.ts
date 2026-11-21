import { and, eq } from "drizzle-orm";
import type { NoticeAction } from "@/lib/actions/extract";
import type { Db } from "@/lib/db/client";
import { jobPreferences, jobs } from "@/lib/db/schema";
import { companyNameKey } from "@/lib/schedule/match";

// Preference forms: a company hiring for several roles asks students who applied to more than one to pick the role
// they'll be considered for ("required to kindly fill the preference form given below"). So six roles applied to at
// one such company are one real application, and students forget which role they picked. The board lets each student
// mark it, and counts applications the effective way by default.

/** A company however ERP and CDC spell it: "ETERNAL" and "Eternal Limited" are one. */
export function companyKeyOf(company: string): string {
  return companyNameKey(company) || company.trim().toLowerCase();
}

/** Companies whose notices carried a preference form. */
export function preferenceCompanies(actions: Pick<NoticeAction, "company" | "preference">[]): string[] {
  return [...new Set(actions.filter((a) => a.preference).map((a) => companyKeyOf(a.company)))];
}

export type PreferenceCounting = { preferenceCompanies: Set<string>; preferences: Record<string, string> };

/**
 * Applications as they really count: a company where CDC asked for a preference form, or where the student marked
 * their preference, counts once however many of its roles they applied to; elsewhere each role counts.
 */
export function effectiveApplied(applied: { jobKey: string; company: string }[], counting: PreferenceCounting): number {
  const byCompany = new Map<string, number>();
  for (const j of applied) {
    const key = companyKeyOf(j.company);
    byCompany.set(key, (byCompany.get(key) ?? 0) + 1);
  }
  let total = 0;
  for (const [key, roles] of byCompany) {
    total += counting.preferenceCompanies.has(key) || counting.preferences[key] ? 1 : roles;
  }
  return total;
}

/** The student's preferred role at each company where they marked one: company key → job key. */
export async function listPreferences(db: Db, userId: string): Promise<Record<string, string>> {
  const rows = await db
    .select({ companyKey: jobPreferences.companyKey, jobKey: jobPreferences.jobKey })
    .from(jobPreferences)
    .where(eq(jobPreferences.userId, userId));
  return Object.fromEntries(rows.map((r) => [r.companyKey, r.jobKey]));
}

/** Marks (or with null clears) the student's preferred role at a company. False when the role isn't that company's. */
export async function setPreference(db: Db, userId: string, companyKey: string, jobKey: string | null): Promise<boolean> {
  if (jobKey === null) {
    await db.delete(jobPreferences).where(and(eq(jobPreferences.userId, userId), eq(jobPreferences.companyKey, companyKey)));
    return true;
  }
  const [job] = await db.select({ company: jobs.company }).from(jobs).where(eq(jobs.jobKey, jobKey));
  if (!job || companyKeyOf(job.company) !== companyKey) return false;
  const now = new Date();
  await db
    .insert(jobPreferences)
    .values({ userId, companyKey, jobKey, setAt: now })
    .onConflictDoUpdate({ target: [jobPreferences.userId, jobPreferences.companyKey], set: { jobKey, setAt: now } });
  return true;
}
