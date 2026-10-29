// =============================================================================
// job-service.js — Fetch the CDC job board with the saved ERP session
//   list    : ERPMonitoring.htm?jqqueryid=37 (jqGrid XML, all rows at once)
//   details : JnfMoreDet.jsp per (company, JNF) — description + eligibility
// =============================================================================
const config = require("./config");
const logger = require("./logger");
const db = require("./db");
const { parseJobListXML, parseJobDetailHTML } = require("./job-parser");

const DETAIL_CONCURRENCY = 3;
const DETAIL_DELAY_MS = 150;
const LIST_ROW_LIMIT = 1000;

class SessionExpiredError extends Error {
  constructor(message = "ERP session expired — import fresh cookies") {
    super(message);
    this.name = "SessionExpiredError";
    this.code = "SESSION_EXPIRED";
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class JobService {
  /** @param {import('./auth')} auth */
  constructor(auth) {
    this.auth = auth;
    this.state = {
      listRunning: false,
      detailsRunning: false,
      detailsTotal: 0,
      detailsDone: 0,
      detailsFailed: 0,
      lastRefreshAt: null,
      lastError: null,
    };
    this._detailsPromise = null;
  }

  getState() {
    return { ...this.state };
  }

  async _get(url, { referer, accept }) {
    const response = await this.auth.authenticatedFetch(url, {
      headers: { Referer: referer, ...(accept ? { Accept: accept } : {}) },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return response.text();
  }

  /** Fetch the job grid and upsert every row. Returns the parsed jobs. */
  async refreshList() {
    if (this.state.listRunning) throw new Error("Job list refresh already running");
    this.state.listRunning = true;
    try {
      const url =
        `${config.erp.noticeApiUrl}?action=fetchData&jqqueryid=37&_search=false` +
        `&nd=${Date.now()}&rows=${LIST_ROW_LIMIT}&page=1&sidx=&sord=asc&totalrows=${LIST_ROW_LIMIT}`;
      const xml = await this._get(url, { referer: config.erp.jobPageUrl });

      if (!xml.includes("<rows")) throw new SessionExpiredError();

      const jobs = parseJobListXML(xml);
      db.upsertJobListings(jobs);
      this.state.lastRefreshAt = new Date().toISOString();
      this.state.lastError = null;
      logger.info(`Job list refreshed: ${jobs.length} listings`);
      return jobs;
    } catch (err) {
      this.state.lastError = err.message;
      throw err;
    } finally {
      this.state.listRunning = false;
    }
  }

  async _fetchOneDetail(job) {
    const url =
      `${config.erp.baseUrl}/TrainingPlacementSSO/JnfMoreDet.jsp?mode=jnfMoreDet` +
      `&rollno=${encodeURIComponent(config.erp.rollno)}&year=${job.year}` +
      `&com_id=${job.comId}&jnf_id=${job.jnfId}`;
    const html = await this._get(url, {
      referer: config.erp.jobPageUrl,
      accept: "text/html,application/xhtml+xml,*/*;q=0.8",
    });

    const detail = parseJobDetailHTML(html);
    if (!detail) throw new SessionExpiredError("Unexpected detail page (session expired?)");
    db.setJobListingDetails(job.jobKey, detail);
  }

  /**
   * Fetch details for every listing that has none yet. Concurrent callers
   * share the same in-flight run.
   */
  ensureDetails() {
    if (this._detailsPromise) return this._detailsPromise;

    const pending = db.getJobListingsMissingDetails();
    Object.assign(this.state, {
      detailsRunning: pending.length > 0,
      detailsTotal: pending.length,
      detailsDone: 0,
      detailsFailed: 0,
    });
    if (!pending.length) return Promise.resolve();

    const queue = [...pending];
    const worker = async () => {
      while (queue.length) {
        const job = queue.shift();
        try {
          await this._fetchOneDetail(job);
          this.state.detailsDone += 1;
        } catch (err) {
          this.state.detailsFailed += 1;
          this.state.lastError = err.message;
          logger.warn(`Detail fetch failed for ${job.jobKey}: ${err.message}`);
          if (err.code === "SESSION_EXPIRED") queue.length = 0;
        }
        await sleep(DETAIL_DELAY_MS);
      }
    };

    this._detailsPromise = Promise.all(
      Array.from({ length: DETAIL_CONCURRENCY }, worker),
    ).finally(() => {
      this.state.detailsRunning = false;
      this._detailsPromise = null;
      logger.info(
        `Job details: ${this.state.detailsDone}/${this.state.detailsTotal} fetched, ` +
          `${this.state.detailsFailed} failed`,
      );
    });
    return this._detailsPromise;
  }

  /** Refresh the list, then fetch missing details in the background. */
  async refresh() {
    const jobs = await this.refreshList();
    this.ensureDetails().catch((err) => logger.error("Detail fetch crashed:", err.message));
    return jobs;
  }
}

module.exports = { JobService, SessionExpiredError };
