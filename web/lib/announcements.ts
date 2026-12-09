// What's new on CDC Board. Each item is pushed once to every student with app alerts (twice-daily system pushes,
// lib/alerts/broadcasts.ts) and listed on the Board for everyone, alerts or not. Newest last; ids never change.

export type Announcement = {
  id: string;
  /** "extension": only students who connected the extension get the push (everyone sees it on the Board). */
  audience: "all" | "extension";
  title: string;
  body: string;
  url: string;
};

export const ANNOUNCEMENTS: Announcement[] = [
  {
    id: "erp-job-list",
    audience: "extension",
    title: "Your extension now sorts ERP's job list",
    body: "Open the job list on ERP: open jobs you haven't applied to come first, closing soonest at the top, and red ones close within 24 hours. \"Show ERP's order\" switches back.",
    url: "/extension",
  },
  {
    id: "preference-forms",
    audience: "all",
    title: "Preference forms now count once",
    body: "When a company asks which role you prefer, mark it on that job on CDC Board. Your applied count then counts the company once, and you won't forget which role you picked.",
    url: "/jobs",
  },
  {
    id: "my-hub-intraday",
    audience: "all",
    title: "New My hub, Intraday rooms & Day 0–2 labels",
    body: "Open My for your interview shortlists, reporting rooms, forms and tests. Schedule shows overall Intraday rooms and tests; Alerts is in the menu.",
    url: "/my",
  },
];
