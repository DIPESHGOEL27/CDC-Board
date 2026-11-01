// CDC Job Board Extraction Module
// Extracts job listings from the CDC Job Board (TPStudent.jsp in showmenu.htm iframe)

const ERP_ORIGIN = "https://erp.iitkgp.ac.in";

// ERP's job grid (jqqueryid=37) in the page's jqGrid column order; its XML rows carry these 13 cells.
const JOB_GRID_COLUMNS = [
  "companyname",
  "view2",
  "view3",
  "designation",
  "description",
  "ctc",
  "Currency",
  "view1",
  "apply",
  "resumedeadline_st",
  "resumedeadline",
  "interview_date_confirmed",
  "contract",
];

/** Index of the next "<row" tag (not "<rows") at or after `from`, or -1. */
function nextRowTag(text, from) {
  for (let i = text.indexOf("<row", from); i >= 0; i = text.indexOf("<row", i + 4)) {
    if (/[\s>]/.test(text[i + 4] || "")) return i;
  }
  return -1;
}

/**
 * ERP's job grid XML as row objects keyed by column name, like jqGrid's getGridParam("data").
 * Scans with indexOf, so a truncated reply can't make it slow. [] for ERP's empty grid or any other page.
 */
function parseJobGridXml(xml) {
  const text = xml || "";
  const rows = [];
  for (let at = nextRowTag(text, 0); at >= 0; ) {
    const open = text.indexOf(">", at);
    const close = open < 0 ? -1 : text.indexOf("</row>", open);
    if (close < 0) break;
    const id = (/id=['"]([^'"]*)['"]/.exec(text.slice(at, open)) || [])[1] || String(rows.length);
    const body = text.slice(open + 1, close);
    const cells = [];
    for (let c = body.indexOf("<cell>"); c >= 0; ) {
      const end = body.indexOf("</cell>", c);
      if (end < 0) break;
      cells.push(body.slice(c + "<cell>".length, end).replace(/^\s*<!\[CDATA\[/, "").replace(/\]\]>\s*$/, ""));
      c = body.indexOf("<cell>", end);
    }
    const row = { id };
    JOB_GRID_COLUMNS.forEach((name, i) => {
      row[name] = cells[i] ?? "";
    });
    rows.push(row);
    at = nextRowTag(text, close);
  }
  return rows;
}

/**
 * Every job in ERP's grid, fetched the way the page's own jqGrid loads it (ERP sends all rows in one reply,
 * whatever `rows=` says), so no script is ever injected into the page: MV3 blocks those (the CSP errors).
 * Never follows a redirect: a lapsed ERP app session redirects to logout.htm, and following that would end the
 * whole ERP sign-in. null when ERP sends no rows (job page not opened in this session, or no session).
 */
async function fetchGridData() {
  try {
    const url =
      `${ERP_ORIGIN}/TrainingPlacementSSO/ERPMonitoring.htm?action=fetchData&jqqueryid=37&_search=false` +
      `&nd=${Date.now()}&rows=500&page=1&sidx=&sord=asc&totalrows=500`;
    const res = await fetch(url, { credentials: "include", redirect: "manual" });
    if (res.type === "opaqueredirect" || !res.ok) return null;
    const rows = parseJobGridXml(await res.text());
    return rows.length ? rows : null;
  } catch (e) {
    console.warn("🏢 Couldn't fetch ERP's job grid:", e);
    return null;
  }
}

/**
 * Extract jobs from the Job Board grid table (#grid37), synchronously: jqGrid data if this world can see it,
 * else the visible rows. getAllJobsWithPagination() fetches every row from ERP instead.
 * @returns {Array} Array of job objects
 */
function extractJobsFromTable() {
  const jobs = [];

  try {
    // Method 1: content script's window.jQuery (usually missing: content scripts run in an isolated world)
    const grid = window.jQuery && window.jQuery("#grid37");
    if (grid && grid.jqGrid) {
      const allData = grid.jqGrid("getGridParam", "data");
      if (allData && allData.length > 0) {
        console.log(`🏢 Using jqGrid API - found ${allData.length} total jobs`);
        return extractJobsFromGridData(allData);
      }
    }

    // Method 2: Fallback - extract from visible DOM rows only
    console.log("🏢 Falling back to DOM extraction (visible rows only)");
    const gridTable = document.querySelector("#grid37");
    if (!gridTable) {
      console.log("🏢 Job Board grid table (#grid37) not found");
      return jobs;
    }

    const jobRows = gridTable.querySelectorAll("tr.jqgrow");
    console.log(`🏢 Found ${jobRows.length} visible job rows in grid37`);

    jobRows.forEach((row, index) => {
      try {
        const job = extractJobFromRow(row, index);
        if (job) jobs.push(job);
      } catch (error) {
        console.error("Error parsing job row:", error, row);
      }
    });

    console.log(`🏢 Extracted ${jobs.length} jobs from Job Board`);
    return jobs;
  } catch (error) {
    console.error("Error extracting jobs from table:", error);
    return jobs;
  }
}

function getPageRollNo() {
  let pageRollNo = "";
  try {
    const whereInput = document.getElementById("where");
    if (whereInput) {
      const match = whereInput.value.match(/\d{2}[A-Z]{2}\d{5}/);
      if (match) pageRollNo = match[0];
    }
    if (!pageRollNo) {
      const pageText = document.body?.textContent || "";
      const rollMatch = pageText.match(/\d{2}[A-Z]{2}\d{5}/);
      if (rollMatch) pageRollNo = rollMatch[0];
    }
  } catch (e) {}
  return pageRollNo;
}

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeHtmlEntities(value) {
  if (!value || typeof value !== "string") return value || "";
  // The extension's background has no page to decode with: handle the entities ERP's grid uses.
  if (typeof document === "undefined") {
    return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
      if (code[0] !== "#") return NAMED_ENTITIES[code.toLowerCase()] ?? m;
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : m;
    });
  }
  const textarea = document.createElement("textarea");
  textarea.innerHTML = value;
  return textarea.value;
}

/**
 * Extract jobs from jqGrid data array (gets ALL jobs, not just visible)
 */
function extractJobsFromGridData(gridData, rollNo = "") {
  const jobs = [];

  // Try to get rollno from page hidden input or URL
  const pageRollNo = rollNo || getPageRollNo(); // no page in the background: the caller passes it

  console.log("🏢 Extracting jobs from grid data, rollNo:", pageRollNo);

  gridData.forEach((rowData, index) => {
    try {
      // jqGrid stores the row id and data
      const rowId = rowData.id || rowData._id_ || (index + 1).toString();

      // Initialize IDs
      let jnfId = "";
      let comId = "";
      let year = "2025-2026";

      // The TPJNFView onclick is typically in the companyname cell
      // Pattern: TPJNFView("jnf_id","com_id","year")
      const companyCell = decodeHtmlEntities(rowData.companyname || "");

      // First, try to extract from TPJNFView onclick in companyname
      if (typeof companyCell === "string") {
        const tpMatch = companyCell.match(
          /TPJNFView\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
        );
        if (tpMatch) {
          jnfId = tpMatch[1];
          comId = tpMatch[2];
          year = tpMatch[3] || year;
          console.log(
            `🔍 Found TPJNFView: jnf_id=${jnfId}, com_id=${comId}, year=${year}`,
          );
        }
      }

      // If not found, check other fields that might contain onclick
      if (!jnfId || !comId) {
        const fieldsToCheck = [
          "view",
          "view1",
          "view2",
          "description",
          "apply",
          "designation",
        ];
        for (const field of fieldsToCheck) {
          const cellContent = decodeHtmlEntities(rowData[field] || "");
          if (typeof cellContent === "string") {
            // Check TPJNFView pattern
            const tpMatch = cellContent.match(
              /TPJNFView\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
            );
            if (tpMatch) {
              jnfId = tpMatch[1] || jnfId;
              comId = tpMatch[2] || comId;
              year = tpMatch[3] || year;
              break;
            }
            // Also check JnfMoreDet pattern
            const jnfMatch = cellContent.match(
              /JnfMoreDet\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
            );
            if (jnfMatch) {
              year = jnfMatch[1] || year;
              // jnfMatch[2] is rollno
              comId = jnfMatch[3] || comId;
              jnfId = jnfMatch[4] || jnfId;
              break;
            }
          }
        }
      }

      // Also check direct properties as fallback
      if (!jnfId) jnfId = rowData.jnf_id || rowData.jnfid || rowData.jnf || "";
      if (!comId)
        comId = rowData.com_id || rowData.comid || rowData.company_id || "";
      if (!year || year === "2025-2026")
        year = rowData.year || rowData.yop || "2025-2026";

      const job = {
        id: jnfId || rowId,
        rowId: rowId,
        jnfId: jnfId,
        comId: comId,
        year: year,
        rollNo: pageRollNo,
        serialNo: (index + 1).toString(),
        companyName: decodeHtmlEntities(stripHtml(rowData.companyname)) || "",
        company: decodeHtmlEntities(stripHtml(rowData.companyname)) || "",
        title: decodeHtmlEntities(stripHtml(rowData.companyname)) || "",
        designation: decodeHtmlEntities(stripHtml(rowData.designation)) || "",
        // NOTE: rowData.description is "Apply/Acceptance" column, NOT job description
        // Actual job description comes from JnfMoreDet.jsp (fullJobDescription)
        description: "",
        summary: "",
        applyAction: stripHtml(rowData.description) || "",
        ctc: rowData.ctc || "",
        currency: rowData.Currency || rowData.currency || "",
        applicationStatus: stripHtml(rowData.apply) || "",
        hasApplied:
          (rowData.apply || "").includes("Y") ||
          (rowData.apply || "").includes("Applied"),
        resumeStartDate: rowData.resumedeadline_st || "",
        resumeEndDate: rowData.resumedeadline || "",
        interviewDate: rowData.interview_date_confirmed || "",
        contract: rowData.contract || "",

        // Generate links using actual data
        moreDetailsLink:
          jnfId && comId
            ? `https://erp.iitkgp.ac.in/TrainingPlacementSSO/TPJNFView.jsp?jnf_id=${jnfId}&com_id=${comId}&yop=${year}&user_type=SU${
                pageRollNo ? `&rollno=${pageRollNo}` : ""
              }`
            : "",

        // Unique key for deduplication
        uniqueKey: `job-${jnfId || index}-${comId}-${year}`,

        // Deadline tracking
        hasDeadline: !!rowData.resumedeadline,
        deadlineTimestamp: parseJobDeadline(rowData.resumedeadline),

        // Debug - include raw companyname to inspect
        _rawCompanyname: companyCell?.substring?.(0, 200) || companyCell,
      };

      jobs.push(job);
    } catch (error) {
      console.error("Error parsing grid data row:", error, rowData);
    }
  });

  console.log(`🏢 Extracted ${jobs.length} jobs from jqGrid data`);
  if (jobs.length > 0) {
    console.log("🏢 Sample job:", {
      company: jobs[0].companyName,
      jnfId: jobs[0].jnfId,
      comId: jobs[0].comId,
      year: jobs[0].year,
    });
  }
  return jobs;
}

/**
 * Strip HTML tags from a string
 */
function stripHtml(html) {
  if (!html) return "";
  if (typeof html !== "string") return String(html);
  return html.replace(/<[^>]*>/g, "").trim();
}

/**
 * Extract job from a visible DOM row (fallback method)
 */
function extractJobFromRow(row, index) {
  const rowId = row.getAttribute("id");
  const cells = row.querySelectorAll("td");

  if (cells.length < 10) return null;

  // CDC Job Board visible columns (some columns are hidden via jqGrid config):
  // Cell 0: Row number (rownumbers: true)
  // Cell 1: companyname (Company Name - clickable)
  // Cell 2: view2 (Additional Details link)
  // Cell 3: view3 (PPT Download link)
  // Cell 4: Apply/Acceptance (has onclick with JnfMoreDet)
  // Cell 5: Currency
  // Cell 6: view1 (Additional link)
  // Cell 7: Application Status (Y/N or Apply link)
  // Cell 8: Resume Upload Start date
  // Cell 9: Resume Upload End date
  // Cell 10: Interview/Selection Date
  // Cell 11: view (Action)

  const companyName =
    cells[1]?.getAttribute("title") || cells[1]?.textContent?.trim() || "";
  const currency = cells[5]?.textContent?.trim() || "";
  const resumeStartDate = cells[8]?.textContent?.trim() || "";
  const resumeEndDate = cells[9]?.textContent?.trim() || "";
  const interviewDate = cells[10]?.textContent?.trim() || "";

  // Extract JnfMoreDet parameters from Apply column (cell 4 or cell 7)
  // Format: onclick="JnfMoreDet('2025-2026', '22NA30011', '848', '3')"
  // Parameters: (year, rollno, com_id, jnf_id)
  let jnfId = "",
    comId = "",
    year = "",
    rollNo = "";

  // Search all relevant cells for TPJNFView or JnfMoreDet onclick
  // Cell 1 = companyname (has TPJNFView), Cell 4 = description, etc.
  for (const cellIndex of [1, 4, 7, 2, 6, 3]) {
    const cell = cells[cellIndex];
    if (!cell) continue;

    const anchors = cell.querySelectorAll("a");
    for (const anchor of anchors) {
      const onclickAttr = anchor.getAttribute("onclick") || "";

      // Match TPJNFView('jnf_id', 'com_id', 'yop')
      const tpMatch = onclickAttr.match(
        /TPJNFView\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
      );
      if (tpMatch) {
        jnfId = tpMatch[1];
        comId = tpMatch[2];
        year = tpMatch[3] || year;
        break;
      }

      // Match JnfMoreDet('year', 'rollno', 'com_id', 'jnf_id')
      const jnfMatch = onclickAttr.match(
        /JnfMoreDet\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
      );
      if (jnfMatch) {
        year = jnfMatch[1];
        rollNo = jnfMatch[2];
        comId = jnfMatch[3];
        jnfId = jnfMatch[4];
        break;
      }
    }
    if (jnfId) break;
  }

  // Check application status
  const applyCell = cells[7];
  const applicationStatus = applyCell?.textContent?.trim() || "";
  const hasApplied =
    applicationStatus === "Y" || applicationStatus.includes("Applied");

  const jobId = jnfId || rowId || index.toString();
  const pageRollNo = getPageRollNo();

  return {
    id: jobId,
    rowId: rowId,
    jnfId: jnfId,
    comId: comId,
    year: year || "2025-2026",
    rollNo: rollNo || pageRollNo,
    serialNo: cells[0]?.textContent?.trim() || "",
    companyName: companyName,
    company: companyName,
    title: companyName,
    currency: currency,
    applicationStatus: applicationStatus,
    hasApplied: hasApplied,
    resumeStartDate: resumeStartDate,
    resumeEndDate: resumeEndDate,
    interviewDate: interviewDate,

    moreDetailsLink:
      jnfId && comId && (year || "2025-2026")
        ? `https://erp.iitkgp.ac.in/TrainingPlacementSSO/TPJNFView.jsp?jnf_id=${jnfId}&com_id=${comId}&yop=${year || "2025-2026"}&user_type=SU${
            rollNo || pageRollNo ? `&rollno=${rollNo || pageRollNo}` : ""
          }`
        : "",

    uniqueKey: `job-${jobId}-${comId}-${year}`,
    hasDeadline: !!resumeEndDate,
    deadlineTimestamp: parseJobDeadline(resumeEndDate),

    _debug: {
      cellCount: cells.length,
      extractedJnfId: jnfId,
      extractedComId: comId,
      extractedYear: year,
      extractedRollNo: rollNo,
    },
  };
}

/**
 * Get all jobs: ERP's whole job grid fetched directly, else jqGrid pagination, else the visible rows
 * This gets ALL jobs, not just the visible rows
 */
async function getAllJobsWithPagination() {
  // Method 1: fetch every row from ERP's job grid (no script injected into the page)
  const gridRows = await fetchGridData();
  if (gridRows) {
    console.log(`🏢 Got ALL ${gridRows.length} jobs from ERP's job grid`);
    return extractJobsFromGridData(gridRows);
  }

  // Method 2: Try jqGrid API directly (fails in isolated world, but try anyway)
  const grid = window.jQuery && window.jQuery("#grid37");
  if (!grid || !grid.jqGrid) {
    console.log("🏢 jqGrid not available, using DOM extraction");
    return extractJobsFromTable();
  }

  try {
    // Get total records count
    const totalRecords = grid.jqGrid("getGridParam", "records");
    const rowsPerPage = grid.jqGrid("getGridParam", "rowNum");
    const totalPages = Math.ceil(totalRecords / rowsPerPage);

    console.log(
      `🏢 Grid has ${totalRecords} total records across ${totalPages} pages`,
    );

    // If data is already loaded in memory, use it
    const gridData = grid.jqGrid("getGridParam", "data");
    if (gridData && gridData.length === totalRecords) {
      return extractJobsFromGridData(gridData);
    }

    // Otherwise, collect jobs from all pages
    const allJobs = [];
    const currentPage = grid.jqGrid("getGridParam", "page");

    for (let page = 1; page <= totalPages; page++) {
      // Navigate to page
      grid.jqGrid("setGridParam", { page: page }).trigger("reloadGrid");

      // Wait for grid to reload
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Extract visible jobs
      const pageJobs = extractJobsFromTable();
      allJobs.push(...pageJobs);

      console.log(
        `🏢 Page ${page}/${totalPages}: extracted ${pageJobs.length} jobs`,
      );
    }

    // Restore original page
    grid.jqGrid("setGridParam", { page: currentPage }).trigger("reloadGrid");

    // Deduplicate
    const uniqueJobs = deduplicateJobs(allJobs);
    console.log(`🏢 Total unique jobs after pagination: ${uniqueJobs.length}`);

    return uniqueJobs;
  } catch (error) {
    console.error("Error getting all jobs with pagination:", error);
    return extractJobsFromTable();
  }
}

/**
 * Deduplicate jobs by uniqueKey
 */
function deduplicateJobs(jobs) {
  const seen = new Map();
  jobs.forEach((job) => {
    const key = job.uniqueKey || `${job.jnfId}-${job.comId}`;
    if (
      !seen.has(key) ||
      (job.fullDetailsFetched && !seen.get(key).fullDetailsFetched)
    ) {
      seen.set(key, job);
    }
  });
  return Array.from(seen.values());
}

/**
 * The saved jobs updated from a fresh read of the grid, as a new object: the grid's own fields (applied status,
 * resume window, CTC) take the new values, so applying on ERP shows up; details fetched earlier (description,
 * eligibility, ...) and a known roll number are kept. Jobs missing from the fresh read stay saved.
 */
function mergeJobs(saved, fresh) {
  const merged = { ...(saved || {}) };
  for (const job of fresh || []) {
    const key = job.uniqueKey || `${job.jnfId}-${job.comId}`;
    const old = merged[key];
    if (!old) {
      merged[key] = job;
      continue;
    }
    const keptDetails =
      old.fullDetailsFetched && !job.fullDetailsFetched
        ? { description: old.description, summary: old.summary, fullDetailsFetched: true }
        : {};
    merged[key] = { ...old, ...job, rollNo: job.rollNo || old.rollNo || "", ...keptDetails };
  }
  return merged;
}

/**
 * Parse job deadline date string
 * @param {string} dateString - Date in format "YYYY-MM-DD HH:MM" or "DD-MM-YYYY HH:MM"
 * @returns {number|null} Timestamp or null
 */
function parseJobDeadline(dateString) {
  if (!dateString) return null;

  try {
    const parts = dateString.split(" ");
    const datePart = parts[0];
    const timePart = parts[1] || "23:59";

    // Try YYYY-MM-DD format first (as seen in screenshot)
    let dateComponents = datePart.split("-");
    if (dateComponents.length === 3) {
      let day, month, year;

      // Check if first part is 4 digits (YYYY-MM-DD)
      if (dateComponents[0].length === 4) {
        year = parseInt(dateComponents[0]);
        month = parseInt(dateComponents[1]);
        day = parseInt(dateComponents[2]);
      } else {
        // DD-MM-YYYY format
        day = parseInt(dateComponents[0]);
        month = parseInt(dateComponents[1]);
        year = parseInt(dateComponents[2]);
      }

      const timeComponents = timePart.split(":");
      const hour = parseInt(timeComponents[0]) || 23;
      const minute = parseInt(timeComponents[1]) || 59;

      const date = new Date(year, month - 1, day, hour, minute);
      return date.getTime();
    }
  } catch (e) {
    console.warn("Failed to parse job deadline:", dateString, e);
  }

  return null;
}

/**
 * Fetch full job details from JnfMoreDet.jsp
 * @param {Object} job - Job object with jnfId, comId, year
 * @returns {Promise<Object>} Job with full details
 */
async function fetchJobDetails(job) {
  if (!job.jnfId || !job.comId || !job.year) {
    console.warn("Missing job identifiers for fetching details:", job);
    return job;
  }

  try {
    const url = `https://erp.iitkgp.ac.in/TrainingPlacementSSO/JnfMoreDet.jsp?mode=jnfMoreDet&year=${job.year}&com_id=${job.comId}&jnf_id=${job.jnfId}`;

    const response = await fetch(url, {
      credentials: "include",
      redirect: "manual", // never follow ERP redirects: a lapsed session redirects to logout.htm, which signs the user out of all of ERP
      headers: {
        Accept: "text/html",
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const html = await response.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    // Extract job details from the page
    const details = extractJobDetailsFromHTML(doc);

    return {
      ...job,
      ...details,
      fullDetailsFetched: true,
      fetchedAt: Date.now(),
    };
  } catch (error) {
    console.error(`Failed to fetch job details for ${job.companyName}:`, error);
    return job;
  }
}

/**
 * Extract job details from JnfMoreDet.jsp HTML
 * @param {Document} doc - Parsed HTML document
 * @returns {Object} Extracted details
 */
function extractJobDetailsFromHTML(doc) {
  const details = {};

  try {
    // Extract Job Profile table
    const tables = doc.querySelectorAll("table.table-bordered");
    if (tables.length > 0) {
      const profileTable = tables[0];
      const rows = profileTable.querySelectorAll("tbody tr");
      if (rows.length > 0) {
        const cells = rows[0].querySelectorAll("td");
        details.formType = cells[0]?.textContent?.trim() || "";
        details.stipend = cells[1]?.textContent?.trim() || "";
      }
    }

    // Extract Job Description - it's in a div after "Job Description" h4
    const headers = doc.querySelectorAll("h4");
    headers.forEach((h4) => {
      const headerText = h4.textContent.trim();

      if (headerText === "Job Description") {
        const nextSibling = h4.nextElementSibling;
        if (nextSibling && nextSibling.tagName === "DIV") {
          details.fullJobDescription = nextSibling.textContent.trim();
        }
      }
    });

    // Extract Other Details from row divs
    const rowDivs = doc.querySelectorAll(".row");
    rowDivs.forEach((row) => {
      const cols = row.querySelectorAll(".col-xs-3");
      for (let i = 0; i < cols.length; i += 2) {
        const label = cols[i]?.textContent?.trim()?.replace(":", "") || "";
        const value =
          cols[i + 1]?.querySelector("b")?.textContent?.trim() || "";

        if (label && value) {
          // Map common labels to fields
          if (label.includes("PPO provision")) details.ppoProvision = value;
          if (label.includes("Preferred period"))
            details.preferredPeriod = value;
          if (label.includes("Required Skill")) details.requiredSkills = value;
          if (label.includes("CGPA")) details.cgpaCriteria = value;
          if (label.includes("minimum CGPA")) details.minimumCGPA = value;
          if (label.includes("Shortlist from resumes"))
            details.shortlistFromResumes = value;
          if (label.includes("Written Test")) details.writtenTest = value;
          if (label.includes("Mode")) details.testMode = value;
        }
      }
    });
  } catch (error) {
    console.error("Error extracting job details from HTML:", error);
  }

  return details;
}

/**
 * Calculate job urgency based on deadline
 * @param {Object} job - Job object
 * @returns {Object} Urgency info
 */
function calculateJobUrgency(job) {
  if (!job.deadlineTimestamp) {
    return { level: "none", hoursUntil: null };
  }

  const now = Date.now();
  const hoursUntil = (job.deadlineTimestamp - now) / (1000 * 60 * 60);

  if (hoursUntil < 0) {
    return { level: "expired", hoursUntil };
  } else if (hoursUntil < 6) {
    return { level: "critical", hoursUntil };
  } else if (hoursUntil < 24) {
    return { level: "high", hoursUntil };
  } else if (hoursUntil < 72) {
    return { level: "medium", hoursUntil };
  }

  return { level: "none", hoursUntil };
}

// Export functions for use in other modules
if (typeof window !== "undefined") {
  window.extractJobsFromTable = extractJobsFromTable;
  window.extractJobsFromGridData = extractJobsFromGridData;
  window.parseJobGridXml = parseJobGridXml;
  window.fetchGridData = fetchGridData;
  window.getAllJobsWithPagination = getAllJobsWithPagination;
  window.fetchJobDetails = fetchJobDetails;
  window.calculateJobUrgency = calculateJobUrgency;
  window.parseJobDeadline = parseJobDeadline;
  window.deduplicateJobs = deduplicateJobs;
  window.mergeJobs = mergeJobs;
}

// Export for module systems
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    extractJobsFromTable,
    extractJobsFromGridData,
    parseJobGridXml,
    fetchGridData,
    getAllJobsWithPagination,
    fetchJobDetails,
    calculateJobUrgency,
    parseJobDeadline,
    deduplicateJobs,
    mergeJobs,
  };
}
