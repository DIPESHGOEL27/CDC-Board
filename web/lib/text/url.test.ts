import { describe, expect, it } from "vitest";
import { cleanUrl } from "./url";

describe("cleanUrl", () => {
  // Real links from the board: ERP's grid drops the line break after a link, gluing the next line's first word on.
  it("drops the heading word ERP glued to the end of a link", () => {
    expect(cleanUrl("https://forms.gle/77zGVjBWqamMuMfS8Deadline:")).toBe("https://forms.gle/77zGVjBWqamMuMfS8");
    expect(cleanUrl("https://forms.gle/4E6ryrdSr9umQsnn6Please")).toBe("https://forms.gle/4E6ryrdSr9umQsnn6");
    expect(cleanUrl("https://careers.icici.bank.in/CareerApplicant/Career/job-details/2271594Deadline:")).toBe(
      "https://careers.icici.bank.in/CareerApplicant/Career/job-details/2271594",
    );
    expect(cleanUrl("https://mastercard.wd1.myworkdayjobs.com/CampusApplyOnly/job/Pune-India/SE_R-287778NOTE:")).toBe(
      "https://mastercard.wd1.myworkdayjobs.com/CampusApplyOnly/job/Pune-India/SE_R-287778",
    );
    expect(cleanUrl("https://app.joinsuperset.com/join/#/signup/student?jp=1f4f633e-5ae5-4dca-81d7-572ca65ea7f7Note:")).toBe(
      "https://app.joinsuperset.com/join/#/signup/student?jp=1f4f633e-5ae5-4dca-81d7-572ca65ea7f7",
    );
  });

  it("drops what follows the glued word's colon too", () => {
    expect(cleanUrl("https://forms.gle/MtjLwmEL5Z7eKmYN9Deadline:4:00")).toBe("https://forms.gle/MtjLwmEL5Z7eKmYN9");
  });

  it("drops closing punctuation and leaves whole links alone", () => {
    expect(cleanUrl("https://forms.gle/AbC1.")).toBe("https://forms.gle/AbC1");
    expect(cleanUrl("https://zoom.us/j/992?pwd=abc")).toBe("https://zoom.us/j/992?pwd=abc");
    // A word inside the address, not at its end, stays.
    expect(cleanUrl("https://example.com/Deadline-calendar/2026")).toBe("https://example.com/Deadline-calendar/2026");
    expect(cleanUrl("https://example.com/notes")).toBe("https://example.com/notes");
  });
});
