// Links to the files ERP serves for notices and jobs. The board stores no files: a link opens ERP's own copy,
// which works in any browser that is signed in to ERP.

const PDF = "https://erp.iitkgp.ac.in/TrainingPlacementSSO/AdmFilePDF.htm";
const YEAR = /^\d{4}-\d{4}$/;
const ID = /^\d{1,10}$/;

const pdfUrl = (params: Record<string, string>) => `${PDF}?${new URLSearchParams(params)}`;

export function noticeAttachmentUrl(n: { year: string; noticeId: string; hasAttachments: boolean }): string | null {
  if (!n.hasAttachments || !YEAR.test(n.year) || !ID.test(n.noticeId)) return null;
  return pdfUrl({ type: "NOTICE", year: n.year, id: n.noticeId });
}

export type JobDocument = { kind: "company" | "ppt" | "jd"; label: string; url: string };

type JobFiles = { year: string; comId: string; jnfId: string; hasJD: boolean; hasPPT: boolean; hasCompanyDetails: boolean };

/** The job grid's Company details, PPT and JD files (ERP's TPComDescription / TPPPTDescription / TPJNFDescription). */
export function jobDocuments(job: JobFiles): JobDocument[] {
  if (!YEAR.test(job.year) || !ID.test(job.comId) || !ID.test(job.jnfId)) return [];
  const company = { year: job.year, com_id: job.comId };
  const docs: (JobDocument | null)[] = [
    job.hasCompanyDetails ? { kind: "company", label: "Company details", url: pdfUrl({ type: "COM", ...company }) } : null,
    job.hasPPT ? { kind: "ppt", label: "Pre-placement talk", url: pdfUrl({ type: "PPT", ...company }) } : null,
    job.hasJD
      ? { kind: "jd", label: "Job description", url: pdfUrl({ type: "JNF", year: job.year, jnf_id: job.jnfId, com_id: job.comId }) }
      : null,
  ];
  return docs.filter((d): d is JobDocument => d !== null);
}
