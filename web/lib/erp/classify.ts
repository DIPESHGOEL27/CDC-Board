import { isJobListingPage } from "./listing";

export type ErpResponseKind =
  | "notices_grid"
  | "jobs_grid"
  | "job_detail"
  | "job_listing"
  | "notice_detail"
  | "no_session"
  | "unknown";

/** Tells which ERP response a body is, so login pages are never mistaken for data. */
export function classifyErpResponse(body: string): ErpResponseKind {
  const text = body ?? "";
  if (/<rows\b/.test(text) && /<row\b/.test(text)) {
    if (/TPJNFView\(/.test(text)) return "jobs_grid";
    if (/ViewNotice\s*\(/.test(text)) return "notices_grid";
    return "unknown";
  }
  if (/<h4>\s*Job Profile\s*<\/h4>/i.test(text)) return "job_detail";
  if (isJobListingPage(text)) return "job_listing";
  if (/id=["']?printableArea/i.test(text) && /<b>\s*Type\s*<\/b>\s*:/i.test(text)) return "notice_detail";
  if (/<form\b/i.test(text) && /login/i.test(text)) return "no_session";
  return "unknown";
}
