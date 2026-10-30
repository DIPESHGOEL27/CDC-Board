# What CDC notices and JDs look like (2025–26)

Analysis of last season's public scrapes, to decide what the popup and board should surface and how to parse it.
Sources: [AjithSaiP/Notices_Placement_2025_2026](https://github.com/AjithSaiP/Notices_Placement_2025_2026)
(2,839 notices, 19 Jun 2025 – 14 May 2026) and
[AjithSaiP/Placement_JD_2025_2026](https://github.com/AjithSaiP/Placement_JD_2025_2026) (713 JNF rows, 711 detail pages,
382 companies, all placement). Counts below are approximate where text classification was involved.

## Notices

**Fields.** Notice id (strictly increasing over time), type, subject (ERP's category), company, full text, date-time
`DD-MM-YYYY HH:MM` in IST with no zone marker, and a PDF flag (26% have one).

**Type.** Placement 1,815, internship 1,024.

**Category is unreliable.** Urgent 921 (32%), CV Submission 764, Date extension 330, Shortlist 322,
PPT/Workshop/Seminars 162, PPO 137, Schedule 84, Result 46, CV deadline/CGPA cut-off 36, then a long tail.
"Urgent" is a catch-all (room allocations, shortlists, form chases, schedule changes, CV deadlines), extensions are
filed under CV Submission and openings under Date extension. Classify by text, not by category.

**Company is messy.** 1,148 distinct strings collapse to far fewer companies: case and spelling variants, "Multiple /
Various Companies", and pseudo-companies such as "Open House". Normalise (case, Pvt/Ltd/Inc/India) before grouping.

**Volume.** Aug–Dec: 1,852 notices on 146 active days (median 9/day). Peak fortnight 24 Nov–8 Dec: 583 (≈39/day),
peak day 53 (7 Dec). 12% are posted between 22:00 and 06:00.

**What's actionable.**

| Kind | Share | Who it's for |
| --- | --- | --- |
| CV submission opened or extended | ~40% | everyone eligible |
| Shortlists | ~22% | only listed students |
| PPO / offers | ~7% | only listed students |
| Room allocation (mostly PDF-only) | ~9% | only listed students |
| PPT / talks | ~6% | everyone |
| Forms to fill | ~4% | everyone |
| Schedule, reschedule, postponed, cancelled | ~4% | applicants |
| Exact re-posts and repeated listings | ~4% | noise |

18% of notices embed roll-number lists: they matter only if the student's roll number appears (match locally; never
upload or display the list).

**Deadline wording.** "(opened|extended) till 11:59 PM, 20th November [2025]" dominates, with variants (`11.59 pm`,
`5:00PM`, `10 AM`, `11 th May`, `10 FEBRUARY`, `DD-MM-YYYY`, `July 23, 2025`, `Deadline : 28th Feb 2026, 11:59 PM`,
"Noon"). 57% of deadlines are 23:59. 17% omit the year. A two-pattern regex plus the structured form below parsed 97% of
CV notices.

```
KW   = (?:till|until|upto|by|before|deadline(?: to apply)?(?: is)?|extended to)
TIME = (\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)
DATE = (\d{1,2})\s*(?:st|nd|rd|th)?\s*(Jan\w*|…|Dec\w*)\.?,?\s*(\d{4})?
     | (Jan|…|Dec)\w*\s+(\d{1,2}),?\s*(\d{4})?
     | (\d{1,2})[-/.](\d{1,2})[-/.](\d{4})
deadline = KW\s*:?\s*TIME\s*(?:\([^)]*\))?\s*(?:,|on|of|-)?\s*DATE     time first
         | KW\s*:?\s*DATE\s*[,(\-]?\s*(?:\w+\)?\s*,?\s*)?TIME          date first
structured = Ending At \(yyyy-mm-dd\):\s*(\d{4}-\d\d-\d\d)   → 23:59 that day
cutoff     = CGPA Cut Off:\s*([\d.]+)
changed    = postpone|prepone|re-?schedul|cancel|revised|reopen
```

**Timing.** From posting to deadline: median 18.6 h (10th percentile 4.2 h, 90th 37.8 h). Open deadlines at once: median
2 over the season, median 4 and up to 38 between 15 Nov and 15 Dec. Half the companies got at least one extension.

**Links and venues.** 17% carry links (Google Forms, Teams, Zoom, Meet, MS Forms, Unstop). Venues are mostly Nalanda
Classroom Complex rooms (`NR|NC ###`), "Respective Location" or the CDC office. 24% contain contact phone numbers: never
surface them.

## Job descriptions (JNFs)

**Grid.** Company, role, CTC (`20.0 LPA`; foreign currencies raw), CV window start and end (`YYYY-MM-DD HH:MM`, always
present). The grid's end time follows extensions, so it is the authoritative current deadline. CV windows: median 42 h,
56% end at 23:59.

**Detail page.** Designation, cost to company (`3600000 INR`), free-text JD (median 1.3k characters), CTC breakup
(often one number or "-"), gross / base / first-year CTC (first-year equals headline in only 77%: stock inflates the
headline), joining, relocation and retention bonuses, bond (6% yes), CGPA criterion (58% yes, cut-offs mostly 7.0, 6.0,
8.0, 7.5, 6.5; some "yes" rows are blank and some "no" rows carry a value), backlog eligibility (free text), written test
(69% yes, mostly online), shortlist from resumes (65%).

**Not in the data.** Eligible departments, structured location, test/PPT/interview dates, number of openings, stipend.

**CTC.** Median 16.9 LPA (10th percentile 8.7, 90th 39.7).

**Encoding.** 64% of detail pages are cp1252, not UTF-8. Notices contain U+2060 word joiners.

## Pitfalls

- All times are IST (+05:30). When the year is missing, use the posting year and roll forward if that lands more than
  60 days in the past.
- A parsed deadline before the posting time, or more than 60 days after it, is ambiguous: flag it, don't mark it closed.
- Test windows like "12:00 AM to 1:00 AM" belong to the next day; "today"/"tomorrow" are relative to the posting time.
- Per company, the latest notice id wins (ids increase strictly).
- Dedupe on company plus normalised text; split "Multiple Companies" numbered lists.
- Shortlists, rooms and results keep the real data in PDFs; without fetching them, show only that there's an attachment.
- Show the raw text next to any parsed CGPA, backlog or CTC value.

## What this means for the product

Done in the popup (v3.2):

- "Closing soon" shows up to five open CV submissions with a "more open" link, and marks urgent only under 6 hours.
- `notice-insights.js` reads CV deadlines from notice text (97.8% of last season's CV notices that name one; the rest
  are typos it flags as ambiguous, or no date near the keyword). Companies missing from the saved job grid appear "From
  a CDC notice"; an extension notice later than the saved grid time replaces it and is tagged "Extended". A new round
  after the old deadline closed is not an extension.
- Latest notices carry change tags: Cancelled, Postponed, Rescheduled (maroon); Extended, Reopened, Revised (neutral).
  "Extended the offer" and "failing which your application stands cancelled" don't count.

Known gap: the same company spelled differently ("LARSEN & TOURBO" / "Larsen and Toubro", "EIL (Engineers India
Limited)") isn't merged, so it can appear twice; that needs an alias list.

Worth building next, roughly in order of value:

1. Notice classes (CV, Event, Shortlist, Form, Room) instead of ERP's category, with noise collapsed by default.
2. "For you": shortlists, PPOs, rooms and results whose text contains the student's roll number, matched in the
   extension only.
3. Next-24-hours events (PPT, test, interview) with time, venue and link.
4. Board job table: CTC, CGPA cut-off chip, written test, bond flag, with raw text on expand.
