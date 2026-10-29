// =============================================================================
// auth.js — Fully automated ERP SSO login with IMAP OTP reader
// =============================================================================
//
// ERP Login Flow (automated — single-page form, NOT multi-page):
//   All fields are on ONE page: /SSOAdministration/login.htm
//
//   1. GET /IIT_ERP3/ → 302 → /SSOAdministration/login.htm?sessionToken=...
//   2. Type roll number in #user_id → triggers AJAX → security question appears
//   3. Wait for #answer_div to become visible, read #question label text
//   4. Match question against saved Q/A pairs, type answer in #answer
//   5. Type password in #password
//   6. Click #getotp button ("Send OTP") → OTP sent to email
//   7. Fetch OTP from Gmail via IMAP (OTP is in the subject line)
//   8. Type OTP in #email_otp1
//   9. Wait for #loginFormSubmitButton to become visible, click it
//  10. Wait for redirect → ssoToken → dashboard
//  11. Navigate to CDC Notice.jsp to capture SSO tokens for that app too
//  12. Save all cookies to disk
//
//  Form details (from login.htm MHTML):
//   • Form action: /SSOAdministration/auth.htm (POST)
//   • #user_id — type="password" (yes, it's hidden by default)
//   • #password — type="password"
//   • #answer_div — initially has class "hidden", revealed by AJAX after #user_id entry
//   • #question — <label> populated by AJAX with question text like "Favourite sport"
//   • #answer — type="password" for security answer
//   • #getotp — type="button", text "Send OTP" / "Resend OTP"
//   • #email_otp1 — name="email_otp", type="password" for OTP entry
//   • #loginFormSubmitButton — type="button", initially class "hidden", value "Sign In"
//
// Cookie Lifecycle:
//   • Cookies reused until they expire
//   • When expired, monitor detects and triggers automated re-login
//   • No manual intervention needed
// =============================================================================

const puppeteer = require("puppeteer");
const Imap = require("imap");
const fs = require("fs");
const path = require("path");
const config = require("./config");
const logger = require("./logger");
const { parseCookieHeader } = require("./cookie-header");

class AuthManager {
  constructor() {
    this.browser = null;
    this.page = null;
    this.cookies = [];
    this._loginInProgress = false;
    this._loadCookies();
  }

  // ===========================================================================
  // Cookie persistence
  // ===========================================================================

  _loadCookies() {
    try {
      if (fs.existsSync(config.paths.cookieFile)) {
        this.cookies = JSON.parse(
          fs.readFileSync(config.paths.cookieFile, "utf-8"),
        );
        logger.info(`Loaded ${this.cookies.length} cookies from disk`);
      }
    } catch (err) {
      logger.warn("Could not load cookies:", err.message);
      this.cookies = [];
    }
  }

  _saveCookies() {
    try {
      const dir = path.dirname(config.paths.cookieFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        config.paths.cookieFile,
        JSON.stringify(this.cookies, null, 2),
      );
      logger.info(`Saved ${this.cookies.length} cookies to disk`);
    } catch (err) {
      logger.error("Could not save cookies:", err.message);
    }
  }

  // ===========================================================================
  // IMAP OTP Reader — fetches OTP from Gmail inbox
  // ===========================================================================

  /**
   * Connect to IMAP, wait for the newest email from the ERP OTP sender,
   * extract the 6-digit OTP from the subject line.
   *
   * Subject format: "OTP for Sign In in ERP Portal of IIT Kharagpur is 306070"
   *
   * @param {number} timeoutMs - Max time to wait for OTP email (default 120s)
   * @returns {Promise<string>} The 6-digit OTP
   */
  async fetchOTPFromEmail(timeoutMs = 120000) {
    if (!config.imap.user || !config.imap.pass) {
      throw new Error("IMAP credentials not configured — cannot fetch OTP");
    }

    logger.info("📧 Connecting to IMAP to fetch OTP...");

    const startTime = Date.now();
    // Record the time we started looking — only consider emails after this
    const lookAfter = new Date(startTime - 30000); // 30s grace for clock skew

    return new Promise((resolve, reject) => {
      const imapConfig = {
        user: config.imap.user,
        password: config.imap.pass,
        host: config.imap.host,
        port: config.imap.port,
        tls: true,
        tlsOptions: { rejectUnauthorized: false },
        authTimeout: 15000,
      };

      const imap = new Imap(imapConfig);
      let resolved = false;
      let pollInterval = null;

      const cleanup = () => {
        resolved = true;
        if (pollInterval) clearInterval(pollInterval);
        try {
          imap.end();
        } catch {}
      };

      const timeout = setTimeout(() => {
        if (!resolved) {
          cleanup();
          reject(new Error("OTP email not received within timeout"));
        }
      }, timeoutMs);

      imap.once("error", (err) => {
        if (!resolved) {
          cleanup();
          clearTimeout(timeout);
          reject(new Error(`IMAP error: ${err.message}`));
        }
      });

      imap.once("ready", () => {
        logger.info("📧 IMAP connected, searching for OTP email...");

        const searchForOTP = () => {
          if (resolved) return;

          imap.openBox("INBOX", true, (err) => {
            if (err) {
              if (!resolved) {
                cleanup();
                clearTimeout(timeout);
                reject(new Error(`Cannot open INBOX: ${err.message}`));
              }
              return;
            }

            // Search for recent emails from the ERP OTP sender
            const sinceDate = lookAfter.toISOString().split("T")[0]; // YYYY-MM-DD
            const searchCriteria = [
              ["FROM", config.imap.otpSender],
              ["SINCE", sinceDate],
              ["SUBJECT", "OTP for Sign In"],
            ];

            imap.search(searchCriteria, (err, results) => {
              if (err || !results || results.length === 0) {
                // No email yet — will retry on next poll
                return;
              }

              // Get the latest email
              const latestUID = results[results.length - 1];
              const f = imap.fetch([latestUID], {
                bodies: ["HEADER.FIELDS (SUBJECT DATE)"],
                struct: false,
              });

              f.on("message", (msg) => {
                msg.on("body", (stream) => {
                  let data = "";
                  stream.on("data", (chunk) => {
                    data += chunk.toString("utf8");
                  });
                  stream.on("end", () => {
                    if (resolved) return;

                    // Extract subject
                    const subjectMatch = data.match(/Subject:\s*(.+)/i);
                    if (!subjectMatch) return;

                    const subject = subjectMatch[1].trim();
                    logger.info(`📧 Found email with subject: ${subject}`);

                    // Extract 6-digit OTP from subject
                    // "OTP for Sign In in ERP Portal of IIT Kharagpur is 306070"
                    const otpMatch = subject.match(/\b(\d{6})\b/);
                    if (otpMatch) {
                      const otp = otpMatch[1];
                      logger.info(`📧 Extracted OTP: ${otp}`);
                      clearTimeout(timeout);
                      cleanup();
                      resolve(otp);
                    }
                  });
                });
              });

              f.once("error", () => {});
            });
          });
        };

        // Poll every 3 seconds for the OTP email
        searchForOTP();
        pollInterval = setInterval(searchForOTP, 3000);
      });

      imap.connect();
    });
  }

  // ===========================================================================
  // Fully Automated Login
  // ===========================================================================

  async automatedLogin() {
    if (this._loginInProgress) {
      logger.warn("Login already in progress — skipping duplicate attempt");
      return false;
    }

    this._loginInProgress = true;
    logger.info("🔐 === Automated Login Started ===");

    try {
      // Validate we have all required credentials
      if (!config.erp.rollno || !config.erp.password) {
        throw new Error("ERP_ROLLNO and ERP_PASSWORD must be set in .env");
      }
      if (!config.erp.securityQA.length) {
        throw new Error(
          "ERP_SECURITY_QA must be set in .env (Q1|A1,Q2|A2,Q3|A3)",
        );
      }
      if (!config.imap.user || !config.imap.pass) {
        throw new Error(
          "IMAP credentials must be set in .env for OTP fetching",
        );
      }

      // Launch browser
      const headless = config.browser.headless ? "new" : false;
      this.browser = await puppeteer.launch({
        headless,
        defaultViewport: { width: 1280, height: 900 },
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
        ],
      });

      this.page = (await this.browser.pages())[0];
      this.page.setDefaultTimeout(30000);

      // ----- Step 1: Navigate to ERP → SSO login page -----
      logger.info("Step 1/5: Navigating to ERP login page...");
      await this.page.goto("https://erp.iitkgp.ac.in/IIT_ERP3/", {
        waitUntil: "networkidle2",
        timeout: 60000,
      });

      // Wait for the login form
      await this.page.waitForSelector("#user_id", { timeout: 15000 });
      logger.info("  ✓ Login page loaded");

      // ----- Step 2: Enter roll number → triggers security question AJAX -----
      logger.info("Step 2/7: Entering roll number...");
      await this.page.type("#user_id", config.erp.rollno, { delay: 50 });

      // Trigger blur/change on #user_id to fetch the security question via AJAX
      await this.page.$eval("#user_id", (el) => {
        el.dispatchEvent(new Event("blur", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      });
      logger.info("  ✓ Roll number entered, waiting for security question...");

      // ----- Step 3: Wait for security question to appear -----
      logger.info("Step 3/7: Answering security question...");
      await this._handleSecurityQuestion();
      logger.info("  ✓ Security question answered");

      // ----- Step 4: Enter password -----
      logger.info("Step 4/7: Entering password...");
      await this.page.type("#password", config.erp.password, { delay: 50 });
      logger.info("  ✓ Password entered");

      // ----- Step 5: Click "Send OTP" button -----
      logger.info("Step 5/7: Sending OTP...");
      await this._handleOTP();
      logger.info("  ✓ OTP submitted");

      // ----- Step 6: Click "Sign In" button -----
      logger.info("Step 6/7: Clicking Sign In...");
      // Wait for #loginFormSubmitButton to become visible (loses 'hidden' class)
      await this.page.waitForFunction(
        () => {
          const btn = document.querySelector("#loginFormSubmitButton");
          return btn && !btn.classList.contains("hidden");
        },
        { timeout: 15000 },
      );
      await Promise.all([
        this.page
          .waitForNavigation({ waitUntil: "networkidle2", timeout: 60000 })
          .catch(() => {}),
        this.page.click("#loginFormSubmitButton"),
      ]);
      await this._sleep(3000);
      logger.info("  ✓ Sign In clicked");

      // ----- Step 7: Verify login success -----
      logger.info("Step 7/7: Verifying login...");
      await this.page.waitForFunction(
        () => {
          return (
            window.location.href.includes("ssoToken") ||
            window.location.href.includes("home.htm?") ||
            document.querySelector("#leftMenu") !== null ||
            document.querySelector("#mainMenu") !== null ||
            window.location.href.includes("TrainingPlacementSSO")
          );
        },
        { timeout: 30000 },
      );

      // Save initial cookies
      this.cookies = await this.page.cookies();
      this._saveCookies();
      logger.info("  ✓ Login successful — base cookies saved");

      // ----- Navigate to CDC Notice page for SSO cookies -----
      logger.info("  Navigating to CDC Notice page for SSO cookies...");
      try {
        await this.page.goto(config.erp.noticePageUrl, {
          waitUntil: "networkidle2",
          timeout: 30000,
        });
        this.cookies = await this.page.cookies();
        this._saveCookies();
        logger.info("  ✓ CDC Notice page cookies captured");
      } catch (err) {
        logger.warn("  Could not navigate to CDC page:", err.message);
      }

      logger.info("🔐 === Login Complete ===");
      return true;
    } catch (err) {
      logger.error(`Login failed: ${err.message}`);
      // Take a screenshot for debugging
      try {
        const screenshotPath = path.join(
          config.paths.dataDir,
          "login-error.png",
        );
        if (this.page) {
          await this.page.screenshot({ path: screenshotPath, fullPage: true });
          logger.info(`  Debug screenshot saved: ${screenshotPath}`);
        }
      } catch {}
      throw err;
    } finally {
      if (this.browser) {
        await this.browser.close().catch(() => {});
        this.browser = null;
        this.page = null;
      }
      this._loginInProgress = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Step 3 helper: Security Question
  // ---------------------------------------------------------------------------

  async _handleSecurityQuestion() {
    // Wait for #answer_div to lose its 'hidden' class (AJAX response received)
    // The AJAX is triggered by blur/change on #user_id
    logger.info("  Waiting for security question to appear...");
    await this.page.waitForFunction(
      () => {
        const div = document.querySelector("#answer_div");
        const label = document.querySelector("#question");
        return (
          div &&
          !div.classList.contains("hidden") &&
          label &&
          label.textContent.trim().length > 3
        );
      },
      { timeout: 15000 },
    );

    // Read the security question text from #question label
    const questionText = await this.page.$eval("#question", (el) =>
      el.textContent.trim(),
    );

    logger.info(`  Security question: "${questionText}"`);

    // Match against our saved Q/A pairs (case-insensitive substring match)
    let answer = null;
    for (const qa of config.erp.securityQA) {
      if (!qa.question || !qa.answer) continue;
      const qLower = qa.question.toLowerCase();
      const pageLower = questionText.toLowerCase();
      // "Favourite sport" matches against stored "Favourite sport"
      if (pageLower.includes(qLower) || qLower.includes(pageLower)) {
        answer = qa.answer;
        logger.info(`  Matched Q: "${qa.question}" → A: "${qa.answer}"`);
        break;
      }
    }

    if (!answer) {
      // Fuzzy match — check if keyword overlap is sufficient
      for (const qa of config.erp.securityQA) {
        const keywords = qa.question.toLowerCase().split(/\s+/);
        const pageLower = questionText.toLowerCase();
        const matchCount = keywords.filter(
          (kw) => kw.length > 3 && pageLower.includes(kw),
        ).length;
        if (matchCount >= 1) {
          answer = qa.answer;
          logger.info(
            `  Fuzzy matched Q: "${qa.question}" → A: "${qa.answer}"`,
          );
          break;
        }
      }
    }

    if (!answer) {
      throw new Error(
        `Could not match security question: "${questionText}". ` +
          `Configured Q/A: ${config.erp.securityQA.map((q) => q.question).join(", ")}`,
      );
    }

    // Type the answer into #answer field (no form submit — it's all one page)
    await this.page.waitForSelector("#answer", {
      visible: true,
      timeout: 5000,
    });
    await this.page.type("#answer", answer, { delay: 50 });
    logger.info("  Answer typed into #answer field");
  }

  // ---------------------------------------------------------------------------
  // Step 4 helper: OTP via IMAP
  // ---------------------------------------------------------------------------

  async _handleOTP() {
    // Set up a dialog handler BEFORE clicking "Send OTP".
    // The ERP page shows an alert() like "OTP has been sent to your email"
    // which blocks the page if not dismissed. Puppeteer must accept it.
    this.page.on("dialog", async (dialog) => {
      logger.info(`  Dialog appeared: "${dialog.message()}" — accepting`);
      await dialog.accept();
    });

    // Click the #getotp button ("Send OTP") — it's on the same page
    logger.info("  Clicking 'Send OTP' (#getotp) button...");
    await this.page.waitForSelector("#getotp", {
      visible: true,
      timeout: 10000,
    });
    await this.page.click("#getotp");
    logger.info("  ✓ 'Send OTP' clicked, waiting for OTP email...");

    // Give the server a moment to send the email + dismiss any alert
    await this._sleep(3000);

    // Fetch OTP from email via IMAP
    const otp = await this.fetchOTPFromEmail(120000); // 2 min timeout

    // Type the OTP into #email_otp1 (id="email_otp1", name="email_otp")
    // Use a relaxed wait — the element exists in the DOM from page load,
    // but may sometimes be temporarily obscured after the dialog.
    try {
      await this.page.waitForSelector("#email_otp1", { timeout: 10000 });
    } catch {
      logger.warn(
        "  #email_otp1 not found by waitForSelector, trying direct eval...",
      );
    }
    await this.page.$eval(
      "#email_otp1",
      (el, val) => {
        el.value = val;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      otp,
    );

    logger.info(`  Entered OTP: ${otp} into #email_otp1`);
    // Don't submit — the caller will wait for #loginFormSubmitButton and click it
  }

  // ===========================================================================
  // Interactive login (fallback if automated fails)
  // ===========================================================================

  async interactiveLogin() {
    logger.info("=== Interactive Login Mode (manual fallback) ===");
    logger.info("A browser window will open. Please log in to ERP manually.\n");

    this.browser = await puppeteer.launch({
      headless: false,
      defaultViewport: null,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--window-size=1280,900",
      ],
    });

    this.page = (await this.browser.pages())[0];

    await this.page.goto("https://erp.iitkgp.ac.in/IIT_ERP3/", {
      waitUntil: "networkidle2",
      timeout: 60000,
    });

    if (config.erp.rollno) {
      try {
        await this.page.waitForSelector("#user_id", { timeout: 5000 });
        await this.page.type("#user_id", config.erp.rollno);
      } catch {}
    }

    logger.info("Waiting for manual login completion (5 minute timeout)...\n");

    try {
      await this.page.waitForFunction(
        () =>
          window.location.href.includes("ssoToken") ||
          window.location.href.includes("home.htm?") ||
          document.querySelector("#leftMenu") !== null ||
          window.location.href.includes("TrainingPlacementSSO"),
        { timeout: 300000 },
      );
    } catch {
      await this.browser.close();
      throw new Error("Login timed out");
    }

    this.cookies = await this.page.cookies();
    this._saveCookies();

    try {
      await this.page.goto(config.erp.noticePageUrl, {
        waitUntil: "networkidle2",
        timeout: 30000,
      });
      this.cookies = await this.page.cookies();
      this._saveCookies();
    } catch {}

    await this.browser.close();
    this.browser = null;
    this.page = null;
    logger.info("✅ Interactive login complete — cookies saved");
    return true;
  }

  // ===========================================================================
  // Smart login — tries automated first, falls back to interactive if needed
  // ===========================================================================

  async login() {
    try {
      logger.info("Attempting automated login...");
      return await this.automatedLogin();
    } catch (err) {
      logger.warn(`Automated login failed: ${err.message}`);

      if (!config.browser.headless) {
        logger.info("Falling back to interactive login...");
        return await this.interactiveLogin();
      }

      throw new Error(
        `Automated login failed and no display available: ${err.message}`,
      );
    }
  }

  // ===========================================================================
  // Session verification (uses native fetch instead of Puppeteer)
  // ===========================================================================

  async verifySession() {
    if (!this.cookies.length) {
      logger.warn("No cookies available — session not established");
      return false;
    }

    try {
      const timestamp = Date.now();
      const apiUrl = `${config.erp.noticeApiUrl}?action=fetchData&jqqueryid=54&_search=false&nd=${timestamp}&rows=5&page=1&sidx=&sord=asc&totalrows=5`;

      const response = await this.authenticatedFetch(apiUrl);
      if (!response.ok) {
        logger.warn(`Session check: HTTP ${response.status}`);
        return false;
      }

      const body = await response.text();
      const valid = body.includes("<row");

      if (valid) {
        logger.info("✅ Session is valid");
      } else {
        logger.warn("❌ Session expired (no XML rows in response)");
      }
      return valid;
    } catch (err) {
      logger.error("Session verification failed:", err.message);
      return false;
    }
  }

  // ===========================================================================
  // Authenticated fetch using saved cookies
  // ===========================================================================

  async authenticatedFetch(url, options = {}) {
    const cookieHeader = this.cookies
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");

    const headers = {
      Accept: "application/xml, text/xml, */*; q=0.01",
      "Accept-Language": "en-US,en;q=0.9",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      Cookie: cookieHeader,
      Referer: config.erp.noticePageUrl,
      "X-Requested-With": "XMLHttpRequest",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
      ...options.headers,
    };

    return fetch(url, { ...options, headers, redirect: "follow" });
  }

  // ===========================================================================
  // Cookie helpers
  // ===========================================================================

  /** Replace the saved session with cookies copied from a browser header. */
  setCookiesFromHeader(rawHeader) {
    const parsed = parseCookieHeader(rawHeader);
    if (!parsed.length) throw new Error("No cookies found in the pasted text");
    this.cookies = parsed;
    this._saveCookies();
    return parsed.length;
  }

  getCookies() {
    return this.cookies;
  }
  hasCookies() {
    return this.cookies.length > 0;
  }
  isLoginInProgress() {
    return this._loginInProgress;
  }

  clearCookies() {
    this.cookies = [];
    try {
      if (fs.existsSync(config.paths.cookieFile)) {
        fs.unlinkSync(config.paths.cookieFile);
      }
    } catch {}
    logger.info("Cookies cleared");
  }

  _sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
}

// =============================================================================
// CLI entry point
// =============================================================================
if (require.main === module) {
  const auth = new AuthManager();
  const args = process.argv.slice(2);

  if (args.includes("--login") || args.includes("--auto")) {
    auth
      .login()
      .then(() => {
        console.log("✅ Login successful");
        process.exit(0);
      })
      .catch((err) => {
        console.error("❌ Login failed:", err.message);
        process.exit(1);
      });
  } else if (args.includes("--interactive")) {
    auth
      .interactiveLogin()
      .then(() => process.exit(0))
      .catch((err) => {
        console.error("Login failed:", err.message);
        process.exit(1);
      });
  } else if (args.includes("--verify")) {
    auth
      .verifySession()
      .then((valid) => {
        console.log(valid ? "✅ Session is valid" : "❌ Session is expired");
        process.exit(valid ? 0 : 1);
      })
      .catch((err) => {
        console.error("Verification failed:", err.message);
        process.exit(1);
      });
  } else if (args.includes("--test-imap")) {
    auth
      .fetchOTPFromEmail(30000)
      .then((otp) => {
        console.log(`OTP found: ${otp}`);
        process.exit(0);
      })
      .catch((err) => {
        console.error("IMAP test failed:", err.message);
        process.exit(1);
      });
  } else {
    console.log("Usage:");
    console.log(
      "  node auth.js --login        Automated login (auto → interactive fallback)",
    );
    console.log("  node auth.js --auto         Same as --login");
    console.log(
      "  node auth.js --interactive  Manual login in visible browser",
    );
    console.log(
      "  node auth.js --verify       Check if saved session is still valid",
    );
    console.log(
      "  node auth.js --test-imap    Test IMAP OTP reader (reads latest OTP email)",
    );
  }
}

module.exports = AuthManager;
