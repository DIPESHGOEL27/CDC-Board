import { describe, expect, it } from "vitest";
import { jobDocuments, noticeAttachmentUrl } from "./documents";

const PDF = "https://erp.iitkgp.ac.in/TrainingPlacementSSO/AdmFilePDF.htm";

describe("noticeAttachmentUrl", () => {
  it("points at ERP's own attachment address for the notice", () => {
    expect(noticeAttachmentUrl({ year: "2025-2026", noticeId: "2569", hasAttachments: true })).toBe(
      `${PDF}?type=NOTICE&year=2025-2026&id=2569`,
    );
  });

  it("is null when the notice has no attachment", () => {
    expect(noticeAttachmentUrl({ year: "2025-2026", noticeId: "2569", hasAttachments: false })).toBeNull();
  });

  it("is null for ids that aren't ERP's, so stored text can never become a link elsewhere", () => {
    expect(noticeAttachmentUrl({ year: "2025-2026", noticeId: "1&type=CV", hasAttachments: true })).toBeNull();
    expect(noticeAttachmentUrl({ year: "", noticeId: "2569", hasAttachments: true })).toBeNull();
  });
});

describe("jobDocuments", () => {
  const job = { year: "2026-2027", comId: "171", jnfId: "3", hasJD: true, hasPPT: true, hasCompanyDetails: true };

  it("lists the files ERP has for the job, in ERP's column order", () => {
    expect(jobDocuments(job)).toEqual([
      { kind: "company", label: "Company details", url: `${PDF}?type=COM&year=2026-2027&com_id=171` },
      { kind: "ppt", label: "Pre-placement talk", url: `${PDF}?type=PPT&year=2026-2027&com_id=171` },
      { kind: "jd", label: "Job description", url: `${PDF}?type=JNF&year=2026-2027&jnf_id=3&com_id=171` },
    ]);
  });

  it("leaves out files ERP doesn't have", () => {
    expect(jobDocuments({ ...job, hasPPT: false, hasCompanyDetails: false }).map((d) => d.kind)).toEqual(["jd"]);
    expect(jobDocuments({ ...job, hasJD: false, hasPPT: false, hasCompanyDetails: false })).toEqual([]);
  });

  it("returns nothing for malformed ids", () => {
    expect(jobDocuments({ ...job, comId: "171&x=1" })).toEqual([]);
    expect(jobDocuments({ ...job, year: "2026" })).toEqual([]);
  });
});
