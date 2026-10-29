## Plan: Latest‑20 with full details + export full details

TL;DR: Show the latest 20 jobs on the dashboard and ensure each of those 20 has full details fetched before rendering. For export, fetch full details for all jobs first, then generate the XLSX with every detail field.

### Steps 3–6 steps

1. Add state for “latest‑20 view” and detail‑fetch mode in `constructor` in notices-view.js.
2. Sort by Resume Upload End and slice to 20 in `filterJobs()` in notices-view.js.
3. After job load, trigger a targeted detail fetch for just the latest 20 in `renderJobs()` or right after `loadJobData()` in notices-view.js.
4. Ensure `createJobCard()` renders all available details (stipend, profile, description) in notices-view.js.
5. For export, trigger full‑details fetch for all jobs in the export handler, then build XLSX in notices-view.js.

### Further Considerations

1. Do you want a “Loading details…” placeholder on the latest‑20 cards while fetches complete? Option A: yes; Option B: no.
