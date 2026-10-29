// CDC Job Board Content Script
// Handles job extraction and communication with background script

class JobBoardMonitor {
  constructor() {
    this.isInitialized = false;
    this.jobs = [];
    this.rollNo = "";
    this.init();
  }

  init() {
    console.log("🏢 Job Board Monitor initializing...");

    // Try to extract roll number from page
    this.extractRollNo();

    // Set up message listener
    this.setupMessageListener();

    // Wait for grid to load, then extract jobs
    this.waitForGrid();

    this.isInitialized = true;
    console.log("🏢 Job Board Monitor initialized");
  }

  extractRollNo() {
    try {
      // Try to find roll number from various sources
      // 1. From the where hidden input
      const whereInput = document.getElementById("where");
      if (whereInput) {
        const match = whereInput.value.match(/\d{2}[A-Z]{2}\d{5}/);
        if (match) {
          this.rollNo = match[0];
          console.log(`🎓 Found roll number: ${this.rollNo}`);
          return;
        }
      }

      // 2. From page content
      const pageText = document.body.textContent;
      const rollMatch = pageText.match(/\d{2}[A-Z]{2}\d{5}/);
      if (rollMatch) {
        this.rollNo = rollMatch[0];
        console.log(`🎓 Found roll number from page: ${this.rollNo}`);
      }
    } catch (error) {
      console.error("Error extracting roll number:", error);
    }
  }

  waitForGrid() {
    const checkGrid = () => {
      const grid = document.querySelector("#grid37");
      if (grid && grid.querySelectorAll("tr.jqgrow").length > 0) {
        console.log("🏢 Job Board grid found and loaded");
        this.extractAndStore();
      } else {
        // Retry after a short delay
        setTimeout(checkGrid, 1000);
      }
    };

    // Check if we're in an iframe (Job Board is often in iframe)
    if (window.self !== window.top) {
      console.log("🏢 Running in iframe, waiting for grid...");
    }

    checkGrid();
  }

  async extractAndStore() {
    try {
      // Try to get all jobs using pagination (for all 165+ jobs)
      if (typeof getAllJobsWithPagination === "function") {
        console.log("🏢 Attempting to extract ALL jobs with pagination...");
        this.jobs = await getAllJobsWithPagination();
        console.log(`🏢 Extracted ${this.jobs.length} jobs (with pagination)`);
      } else if (typeof extractJobsFromTable === "function") {
        // Fallback to visible rows only
        this.jobs = extractJobsFromTable();
        console.log(`🏢 Extracted ${this.jobs.length} jobs (visible only)`);
      } else {
        console.error("Job extraction functions not found");
        return;
      }

      // Store in chrome.storage
      await this.storeJobs();

      // Notify background script
      this.notifyBackground();
    } catch (error) {
      console.error("Error extracting and storing jobs:", error);
    }
  }

  async storeJobs() {
    try {
      // Get existing jobs
      const storage = await chrome.storage.local.get(["jobs", "jobsCache"]);
      const existingJobs = storage.jobs || {};
      const jobsCache = storage.jobsCache || {};

      // Merge new jobs
      this.jobs.forEach((job) => {
        const key = job.uniqueKey || `${job.jnfId}-${job.comId}`;

        // Only update if new or has more details
        if (
          !existingJobs[key] ||
          (job.fullDetailsFetched && !existingJobs[key].fullDetailsFetched)
        ) {
          existingJobs[key] = job;
          jobsCache[key] = job;
        }
      });

      // Store updated jobs
      await chrome.storage.local.set({
        jobs: existingJobs,
        jobsCache: jobsCache,
        lastJobUpdate: Date.now(),
        rollNo: this.rollNo,
      });

      console.log(`🏢 Stored ${Object.keys(existingJobs).length} total jobs`);
    } catch (error) {
      console.error("Error storing jobs:", error);
    }
  }

  notifyBackground() {
    try {
      chrome.runtime.sendMessage({
        action: "jobsUpdated",
        jobCount: this.jobs.length,
        rollNo: this.rollNo,
      });
    } catch (error) {
      console.error("Error notifying background:", error);
    }
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      console.log("🏢 Job Board received message:", request.action);

      switch (request.action) {
        case "getJobs":
        case "extractJobs":
          (async () => {
            try {
              if (typeof getAllJobsWithPagination === "function") {
                const jobs = await getAllJobsWithPagination();
                sendResponse({ jobs, rollNo: this.rollNo, total: jobs.length });
              } else if (typeof extractJobsFromTable === "function") {
                const jobs = extractJobsFromTable();
                sendResponse({ jobs, rollNo: this.rollNo, total: jobs.length });
              } else {
                sendResponse({
                  jobs: [],
                  error: "Extraction function not available",
                });
              }
            } catch (error) {
              sendResponse({ jobs: [], error: error.message });
            }
          })();
          return true;

        case "extractAllJobs":
          // Force extraction of ALL jobs using pagination
          (async () => {
            try {
              if (typeof getAllJobsWithPagination === "function") {
                const jobs = await getAllJobsWithPagination();
                this.jobs = jobs;
                await this.storeJobs();
                this.notifyBackground();
                sendResponse({
                  success: true,
                  jobs,
                  total: jobs.length,
                  rollNo: this.rollNo,
                });
              } else {
                sendResponse({
                  success: false,
                  error: "Pagination function not available",
                });
              }
            } catch (error) {
              sendResponse({ success: false, error: error.message });
            }
          })();
          return true;

        case "fetchJobDetails":
          this.fetchJobDetailsHandler(request.job)
            .then((result) => sendResponse(result))
            .catch((error) => sendResponse({ error: error.message }));
          return true;

        case "fetchAllJobDetails":
          this.fetchAllJobDetails()
            .then((result) => sendResponse(result))
            .catch((error) => sendResponse({ error: error.message }));
          return true;

        case "refreshJobs":
          this.extractAndStore()
            .then(() =>
              sendResponse({ success: true, count: this.jobs.length }),
            )
            .catch((error) => sendResponse({ error: error.message }));
          return true;
      }
    });
  }

  async fetchJobDetailsHandler(job) {
    if (typeof fetchJobDetails === "function") {
      const enrichedJob = await fetchJobDetails(job);

      // Store the enriched job
      const storage = await chrome.storage.local.get(["jobs", "jobsCache"]);
      const jobs = storage.jobs || {};
      const jobsCache = storage.jobsCache || {};

      const key =
        enrichedJob.uniqueKey || `${enrichedJob.jnfId}-${enrichedJob.comId}`;
      jobs[key] = enrichedJob;
      jobsCache[key] = enrichedJob;

      await chrome.storage.local.set({ jobs, jobsCache });

      return { success: true, job: enrichedJob };
    }
    return { error: "Fetch function not available" };
  }

  async fetchAllJobDetails() {
    const results = [];

    for (const job of this.jobs) {
      if (!job.fullDetailsFetched && job.jnfId && job.comId && job.year) {
        try {
          const enrichedJob = await this.fetchJobDetailsHandler(job);
          results.push(enrichedJob);

          // Add small delay to avoid rate limiting
          await new Promise((resolve) => setTimeout(resolve, 500));
        } catch (error) {
          console.error(
            `Error fetching details for ${job.companyName}:`,
            error,
          );
        }
      }
    }

    // Re-extract to get updated jobs
    await this.extractAndStore();

    return { success: true, fetchedCount: results.length };
  }
}

// Debug function to inspect Job Board table structure
function debugJobBoardStructure() {
  console.group("🏢 Job Board Table Debug");

  const grid = document.querySelector("#grid37");
  if (!grid) {
    console.error("Grid #grid37 not found");
    console.groupEnd();
    return;
  }

  console.log("Grid found:", grid);

  const rows = grid.querySelectorAll("tr.jqgrow");
  console.log(`Found ${rows.length} job rows`);

  if (rows.length > 0) {
    const firstRow = rows[0];
    const cells = firstRow.querySelectorAll("td");
    console.log(`First row has ${cells.length} cells:`);

    cells.forEach((cell, index) => {
      console.log(`  Cell ${index}:`, {
        text: cell.textContent?.substring(0, 50),
        title: cell.getAttribute("title")?.substring(0, 50),
        onclick:
          cell.getAttribute("onclick") ||
          cell.querySelector("a")?.getAttribute("onclick"),
      });
    });
  }

  console.groupEnd();
}

// Expose debug function
window.debugJobBoardStructure = debugJobBoardStructure;

// Global monitor instance
let jobMonitor = null;

// Initialize when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    jobMonitor = new JobBoardMonitor();
  });
} else {
  jobMonitor = new JobBoardMonitor();
}

// Also initialize when in iframe and page loads
window.addEventListener("load", () => {
  if (!jobMonitor) {
    jobMonitor = new JobBoardMonitor();
  }
});
