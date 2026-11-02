// Background service worker for CDC Notice Monitor
// job-board.js reads ERP's job grid (also a content script); deadline-alerts.js plans desktop deadline alerts.
importScripts("sync-config.js", "sync-core.js", "job-board.js", "deadline-alerts.js", "sync.js");

class CDCNoticeMonitor {
  constructor() {
    this.monitoringInterval = null;
    this.refreshInterval = 5 * 60 * 1000; // 5 minutes default
    this.isMonitoring = false;
    this.browserAlertsEnabled = true;
    this.lastNotices = new Map();
    this.isFirstRun = true; // Track if this is the first run
    this._stateLoaded = false; // Guard: block checks until state is loaded
    this.apiEndpoint =
      "https://erp.iitkgp.ac.in/TrainingPlacementSSO/ERPMonitoring.htm";
    this.setupAlarm();
    this._ready = this.loadStoredState(); // getStatus waits on this so a cold-started worker reports real state
  }

  getApiEndpoints() {
    // ERPMonitoring.htm is the actual endpoint used by the jqGrid on Notice.jsp
    const endpoints = [
      "https://erp.iitkgp.ac.in/TrainingPlacementSSO/ERPMonitoring.htm",
    ];

    return endpoints;
  }

  async loadStoredState() {
    try {
      const result = await chrome.storage.local.get([
        "lastNotices",
        "refreshInterval",
        "isMonitoring",
        "browserAlertsEnabled",
        "isFirstRun",
      ]);
      if (result.lastNotices) {
        this.lastNotices = new Map(Object.entries(result.lastNotices));
        // If we have stored notices, this is not the first run
        this.isFirstRun = false;
      }
      if (result.refreshInterval) {
        this.refreshInterval = result.refreshInterval;
      }
      if (result.isMonitoring) {
        this.isMonitoring = result.isMonitoring;
        if (this.isMonitoring) {
          this.resumeMonitoring();
        }
      }
      if (result.browserAlertsEnabled !== undefined) {
        this.browserAlertsEnabled = result.browserAlertsEnabled;
      }
      if (result.isFirstRun !== undefined) {
        this.isFirstRun = result.isFirstRun;
      }

      console.log(
        `Loaded state: isFirstRun=${this.isFirstRun}, stored notices=${this.lastNotices.size}`,
      );
    } catch (error) {
      console.error("Error loading stored state:", error);
    } finally {
      this._stateLoaded = true;
    }
  }

  async saveState() {
    try {
      await chrome.storage.local.set({
        lastNotices: Object.fromEntries(this.lastNotices),
        refreshInterval: this.refreshInterval,
        isMonitoring: this.isMonitoring,
        browserAlertsEnabled: this.browserAlertsEnabled,
        isFirstRun: this.isFirstRun,
      });
    } catch (error) {
      console.error("Error saving state:", error);
    }
  }

  setupAlarm() {
    if (typeof chrome !== "undefined" && chrome.alarms) {
      chrome.alarms.onAlarm.addListener((alarm) => {
        if (alarm.name === "checkNotices") {
          // Connected to the CDC Board: the board is the source, skip local ERP polling.
          self.CDCSync.shouldSkipLocalPolling().then((skip) => {
            if (!skip) this.runCheck();
          });
        }
      });
    } else {
      console.error("Chrome alarms API not available");
    }
  }

  async startMonitoring() {
    this.isMonitoring = true;

    if (typeof chrome !== "undefined" && chrome.alarms) {
      await chrome.alarms.create("checkNotices", {
        delayInMinutes: 0.1, // Start almost immediately
        periodInMinutes: this.refreshInterval / (60 * 1000),
      });
    } else {
      console.error("Chrome alarms API not available for startMonitoring");
    }

    await this.saveState();
    await this.notifyStatusChange();
    console.log("CDC Notice monitoring started");
  }

  /** After the worker wakes: keep the running alarm's schedule; recreate it only if Chrome dropped or changed it. */
  async resumeMonitoring() {
    const alarm = await chrome.alarms.get("checkNotices");
    if (alarm && alarm.periodInMinutes === this.refreshInterval / (60 * 1000)) return;
    await this.startMonitoring();
  }

  async stopMonitoring() {
    this.isMonitoring = false;

    if (typeof chrome !== "undefined" && chrome.alarms) {
      await chrome.alarms.clear("checkNotices");
    } else {
      console.error("Chrome alarms API not available for stopMonitoring");
    }

    await this.saveState();
    await this.notifyStatusChange();
    console.log("CDC Notice monitoring stopped");
  }

  async setRefreshInterval(minutes) {
    this.refreshInterval = minutes * 60 * 1000;
    await this.saveState();

    if (this.isMonitoring) {
      await this.stopMonitoring();
      await this.startMonitoring();
    }
  }

  /**
   * Runs one check and records when it ran and how it went ("ok", "no_session", "no_tab", "error") for the popup.
   * force: run even while watching is off (the popup's refresh button).
   */
  async runCheck({ force = false } = {}) {
    if (!this.isMonitoring && !force) return null;
    this._checkOutcome = "error";
    await this.checkForUpdates({ force });
    const lastCheck = { at: Date.now(), result: this._checkOutcome };
    await chrome.storage.local.set({ lastCheck });
    return lastCheck;
  }

  async checkForUpdates({ force = false } = {}) {
    if (!this.isMonitoring && !force) return;

    // Wait for stored state to load before running any checks.
    // This prevents the notification bombing bug where all notices
    // appear "new" because lastNotices hasn't been loaded from storage yet.
    if (!this._stateLoaded) {
      console.log("⏳ Waiting for stored state to load before checking...");
      for (let i = 0; i < 50; i++) {
        // wait up to 5 seconds
        await new Promise((r) => setTimeout(r, 100));
        if (this._stateLoaded) break;
      }
      if (!this._stateLoaded) {
        console.warn(
          "State loading timed out — skipping this check to prevent notification bombing",
        );
        return;
      }
      console.log(
        `State loaded: ${this.lastNotices.size} stored notices, isFirstRun=${this.isFirstRun}`,
      );
    }

    try {
      console.log("Checking for CDC notice updates...");

      // Log refresh start to browser console
      await this.logRefreshToBrowser("🔄 CDC Notice Board Refresh Started", {
        timestamp: new Date().toLocaleString(),
        interval: `${this.refreshInterval / (60 * 1000)} minutes`,
      });

      // Show refresh notification if enabled (optional feature)
      const result = await chrome.storage.local.get([
        "showRefreshNotifications",
      ]);
      if (result.showRefreshNotifications && chrome.notifications) {
        chrome.notifications.create(`refresh-${Date.now()}`, {
          type: "basic",
          iconUrl: "icons/icon48.png",
          title: "CDC Monitor: Checking for Updates",
          message: `Refreshing notices at ${new Date().toLocaleTimeString()}`,
          priority: 0,
          requireInteraction: false,
          silent: true,
        });

        // Auto-clear the notification after 3 seconds
        setTimeout(() => {
          chrome.notifications.clear(`refresh-${Date.now() - 3000}`);
        }, 3000);
      }

      // Update badge to show refresh status
      if (chrome.action) {
        chrome.action.setBadgeText({ text: "↻" });
        chrome.action.setBadgeBackgroundColor({ color: "#4CAF50" });

        // Clear badge after 2 seconds
        setTimeout(() => {
          chrome.action.setBadgeText({ text: "" });
        }, 2000);
      }

      // Build API URL with current timestamp - using jqGrid format
      const timestamp = Date.now();
      const endpoints = this.getApiEndpoints();

      let responseText = "";
      let response = null;
      let apiUrl = "";

      for (const endpoint of endpoints) {
        apiUrl = `${endpoint}?action=fetchData&jqqueryid=54&_search=false&nd=${timestamp}&rows=500&page=1&sidx=&sord=asc&totalrows=500`;

        // Log API request to browser console
        await this.logRefreshToBrowser("📡 Fetching data from API", {
          url: apiUrl,
          method: "GET",
        });

        // Fetch notices from API with headers more similar to AJAX requests
        response = await fetch(apiUrl, {
          method: "GET",
          credentials: "include", // Include cookies for authentication
          redirect: "manual", // never follow ERP redirects: a lapsed session redirects to logout.htm, which signs the user out of all of ERP
          headers: {
            Accept: "application/xml, text/xml, */*; q=0.01",
            "Accept-Encoding": "gzip, deflate, br, zstd",
            "Accept-Language": "en-US,en;q=0.9,pa;q=0.8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
            Referer: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp",
            "Sec-Fetch-Dest": "empty",
            "Sec-Fetch-Mode": "cors",
            "Sec-Fetch-Site": "same-origin",
            "X-Requested-With": "XMLHttpRequest",
            "User-Agent":
              "Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36",
            "sec-ch-ua":
              '"Google Chrome";v="137", "Chromium";v="137", "Not/A)Brand";v="24"',
            "sec-ch-ua-mobile": "?1",
            "sec-ch-ua-platform": '"Android"',
          },
        });

        if (!response.ok) {
          // A blocked redirect means ERP no longer has a session for this app.
          if (response.type === "opaqueredirect") this._checkOutcome = "no_session";
          console.warn(`API endpoint failed (${response.status}):`, apiUrl);
          continue;
        }

        responseText = await response.text();

        // After a new ERP sign-in the notice grid stays empty until ERP's notice page has been opened.
        if (SyncCore.classifyErpResponse(responseText) === "empty_grid") {
          await self.CDCSync.openNoticeBoard();
          const again = await fetch(apiUrl, SyncCore.ERP_FETCH_INIT);
          if (again.ok) responseText = await again.text(); // a redirect here keeps the first, empty answer
        }

        if (responseText && responseText.length > 0) {
          break;
        }
      }

      if (!response || !response.ok) {
        throw new Error(
          `HTTP error! status: ${response ? response.status : "unknown"}`,
        );
      }

      console.log(
        "API Response received:",
        responseText.substring(0, 200) + "...",
      );
      console.log(
        "Response Content-Type:",
        response.headers.get("content-type"),
      );

      // Check if response is XML or HTML
      if (responseText.length === 0) {
        console.log(
          "Empty response received - falling back to page-based checking",
        );

        // Log fallback to browser console
        await this.logRefreshToBrowser(
          "🔄 Falling Back to Page-Based Checking",
          {
            reason: "Empty API response received",
          },
        );

        // Fallback to page-based checking
        await this.checkForUpdatesFromPage();
      } else if (
        responseText.includes("<?xml") &&
        responseText.includes("<rows>")
      ) {
        // Parse XML response
        const notices = this.parseXMLNotices(responseText);
        this._checkOutcome = "ok";
        console.log(`Parsed ${notices.length} notices from XML API`);

        // Log parsing results to browser console
        await this.logRefreshToBrowser("✅ API Response Parsed Successfully", {
          totalNotices: notices.length,
          responseType: "XML",
          responseSize: `${Math.round(responseText.length / 1024)}KB`,
        });

        // Check for new notices
        const newNotices = this.findNewNotices(notices);

        if (newNotices.length > 0) {
          if (this.isFirstRun) {
            console.log(
              `First run: Found ${newNotices.length} existing notices, storing without alerts`,
            );

            // Log first run to browser console
            await this.logRefreshToBrowser(
              "🆕 First Run - Storing Initial Notices",
              {
                totalNotices: newNotices.length,
                action: "stored_without_alerts",
              },
            );

            // On first run, store all notices without alerting
            notices.forEach((notice) => {
              this.lastNotices.set(notice.uniqueKey, notice);
            });
            this.isFirstRun = false;
            await this.saveState();

            // Show a single notification about monitoring starting
            if (chrome.notifications) {
              chrome.notifications.create({
                type: "basic",
                iconUrl: "icons/icon48.png",
                title: "CDC Notice Monitor Started",
                message: `Monitoring ${notices.length} notices. You'll be alerted about new notices from now on.`,
                priority: 1,
              });
            }
          } else {
            console.log(`Found ${newNotices.length} new notices`);

            // Log new notices to browser console
            await this.logRefreshToBrowser("🚨 New Notices Detected!", {
              newNoticesCount: newNotices.length,
              newNotices: newNotices.map((n) => ({
                id: n.id,
                title: n.title,
                type: n.type,
                dateTime: n.dateTime,
              })),
            });

            await this.alertNewNotices(newNotices);

            // Update stored notices
            notices.forEach((notice) => {
              this.lastNotices.set(notice.uniqueKey, notice);
            });
            await this.saveState();
          }
        } else {
          console.log("No new notices found");

          // Log no new notices to browser console
          await this.logRefreshToBrowser(
            "✅ Refresh Complete - No New Notices",
            {
              totalNotices: notices.length,
              storedNotices: this.lastNotices.size,
            },
          );
        }
      } else {
        // Response is HTML, likely authentication issue or different response format
        console.log(
          "Received HTML response instead of XML. Checking for login redirect or errors...",
        );

        // Log HTML response to browser console
        await this.logRefreshToBrowser(
          "⚠️ Received HTML Response Instead of XML",
          {
            responseType: "HTML",
            responseSize: `${Math.round(responseText.length / 1024)}KB`,
            possibleIssue: "Authentication required or API format changed",
          },
        );

        if (
          responseText.includes("login") ||
          responseText.includes("Login") ||
          responseText.includes("authentication")
        ) {
          this._checkOutcome = "no_session";
          console.error(
            "Authentication required - user may need to login to ERP",
          );

          // Log authentication issue to browser console
          await this.logRefreshToBrowser("🔐 Authentication Required", {
            action: "Please login to ERP and refresh the CDC Notice Board page",
          });

          // Show notification about login requirement
          if (chrome.notifications) {
            chrome.notifications.create({
              type: "basic",
              iconUrl: "icons/icon48.png",
              title: "CDC Monitor: Login Required",
              message:
                "Please login to ERP and refresh the CDC Notice Board page to continue monitoring.",
              priority: 2,
            });
          }
        } else {
          console.log(
            "HTML response received - falling back to page-based checking",
          );

          // Log fallback to browser console
          await this.logRefreshToBrowser(
            "🔄 Falling Back to Page-Based Checking",
            {
              reason: "HTML response received instead of XML",
            },
          );
        }

        // Fallback to page-based checking
        await this.checkForUpdatesFromPage();
      }
    } catch (error) {
      console.error("Error checking for updates:", error);

      // Log error to browser console
      await this.logRefreshToBrowser("❌ Error During Refresh", {
        error: error.message,
        stack: error.stack,
      });

      // Fallback to page-based checking if API fails
      console.log("Falling back to page-based notice checking...");
      await this.logRefreshToBrowser("🔄 Fallback: Using Page-Based Checking", {
        reason: "API request failed",
      });

      await this.checkForUpdatesFromPage();
    }
  }

  parseXMLNotices(xmlText) {
    const notices = [];

    try {
      // Since DOMParser is not available in service workers, we'll parse XML manually
      console.log(
        "Parsing XML notices manually (DOMParser not available in service worker)",
      );

      // Find all <row> elements using regex
      const rowMatches = xmlText.match(/<row[^>]*>[\s\S]*?<\/row>/g);

      if (!rowMatches) {
        console.log("No row elements found in XML response");
        return notices;
      }

      console.log(`Found ${rowMatches.length} notice rows in XML response`);

      rowMatches.forEach((rowXml, i) => {
        try {
          // Extract cell contents using regex
          const cellMatches = rowXml.match(/<cell[^>]*>([\s\S]*?)<\/cell>/g);

          if (cellMatches && cellMatches.length >= 7) {
            // Extract text content from each cell - corrected mapping
            const cells = cellMatches.map((cellXml) => {
              // Remove CDATA sections and extract content
              const content = cellXml
                .replace(/<cell[^>]*>/, "")
                .replace(/<\/cell>/, "")
                .replace(/<!\[CDATA\[/, "")
                .replace(/\]\]>/, "")
                .trim();
              return content;
            });

            // XML cell mapping (from ERPMonitoring.htm response):
            // Cell 0: id (notice ID, e.g. 2569)
            // Cell 1: type (PLACEMENT/INTERNSHIP)
            // Cell 2: category/subject (Shortlist, CV Submission, Urgent, Result, etc.)
            // Cell 3: company (company name)
            // Cell 4: notice content (HTML anchor with title + onclick ViewNotice)
            // Cell 5: noticeBy (user ID, e.g. 22CE3FP26)
            // Cell 6: dateTime (e.g. 08-02-2026 20:40)
            // Cell 7: download link
            // Cell 8: upload link
            // Cell 9: deactivate link
            const noticeId = this.extractTextFromHTML(cells[0]);
            const type = this.extractTextFromHTML(cells[1]); // INTERNSHIP/PLACEMENT
            const category = this.extractTextFromHTML(cells[2]); // Shortlist, CV Submission etc
            const company = this.extractTextFromHTML(cells[3]); // Company name
            const contentCell = cells[4]; // HTML content with full notice
            const userId = this.extractTextFromHTML(cells[5]); // User/noticeBy ID
            const dateTime = this.extractTextFromHTML(cells[6]); // Date and time

            // Extract the full content from the HTML anchor tag in contentCell
            const fullContent = this.extractContentFromHTML(contentCell);

            // Extract ViewNotice year and noticeId from onclick
            const viewMatch = contentCell.match(
              /ViewNotice\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
            );
            const noticeYear = viewMatch ? viewMatch[1] : "";
            const viewNoticeId = viewMatch ? viewMatch[2] : noticeId;

            // Extract download link from cell 7
            const downloadCell = cells[7] || "";
            const hasAttachments =
              downloadCell.includes("Download") &&
              downloadCell.includes("TPNotice");

            const notice = {
              id: viewNoticeId || noticeId,
              type: type,
              category: category,
              title: company, // Company name serves as title
              company: company,
              content: fullContent, // Full notice content
              noticeBy: userId,
              dateTime: dateTime,
              year: noticeYear,
              hasAttachments: hasAttachments,
              uniqueKey: `${viewNoticeId || noticeId}-${dateTime}`, // Unique identifier
              rowIndex: i,
            };

            notices.push(notice);
            console.log(
              `Parsed notice ${i + 1}: ID=${noticeId}, Title="${
                notice.title
              }", DateTime="${dateTime}"`,
            );
          }
        } catch (error) {
          console.error(`Error parsing notice row ${i + 1}:`, error);
        }
      });
    } catch (error) {
      console.error("Error parsing XML notices:", error);
    }

    return notices;
  }

  extractTextFromHTML(htmlContent) {
    if (!htmlContent) return "";

    try {
      // PRESERVE <br> tags and basic formatting while removing dangerous HTML
      return (
        htmlContent
          .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "") // Remove scripts
          .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "") // Remove styles
          .replace(/<iframe[^>]*>[\s\S]*?<\/iframe>/gi, "") // Remove iframes
          // Convert <br> tags to newlines BEFORE removing other tags
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<(?!\/?(b|strong|i|em)\b)[^>]+>/gi, "") // Keep only safe formatting tags, but NOT <br> since we converted them
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&nbsp;/g, " ")
          .trim()
      );
    } catch (error) {
      console.error("Error extracting text from HTML:", error);
      return htmlContent;
    }
  }

  getTextContent(textContent) {
    // This method is now used for simple text extraction
    return textContent ? textContent.trim() : "";
  }

  extractContentFromHTML(htmlContent) {
    if (!htmlContent) return "";

    try {
      // The content cell contains an anchor tag with title attribute containing the full notice
      // Pattern: <a title='FULL_CONTENT_HERE' href='...' onclick='...'>DISPLAY_TEXT</a>

      // First try to extract from title attribute
      const titleMatch = htmlContent.match(/title='([^']*(?:''[^']*)*)'/);
      if (titleMatch) {
        // Replace double quotes with single quotes and clean up
        return titleMatch[1].replace(/''/g, "'").trim();
      }

      // Fallback: try to extract from onclick ViewNotice function
      const onclickMatch = htmlContent.match(
        /onclick='ViewNotice\([^)]+\)'>([^<]+)</,
      );
      if (onclickMatch) {
        return onclickMatch[1].trim();
      }

      // Last resort: extract any text content
      const textMatch = htmlContent.match(/>([^<]+)</);
      if (textMatch) {
        return textMatch[1].trim();
      }
    } catch (error) {
      console.error("Error extracting content from HTML:", error);
    }

    return htmlContent;
  }

  findNewNotices(currentNotices) {
    const newNotices = [];

    console.log(
      `Checking ${currentNotices.length} current notices against ${this.lastNotices.size} stored notices`,
    );

    for (const notice of currentNotices) {
      // Check if this notice (row) is new by unique key
      if (!this.lastNotices.has(notice.uniqueKey)) {
        newNotices.push(notice);
        console.log(
          `NEW NOTICE DETECTED: ID=${notice.id}, Title="${notice.title}", DateTime="${notice.dateTime}"`,
        );
      } else {
        console.log(
          `Existing notice: ID=${notice.id}, Title="${notice.title}"`,
        );
      }
    }

    console.log(
      `Found ${newNotices.length} new notices out of ${currentNotices.length} total`,
    );
    return newNotices;
  }

  async checkForUpdatesFromPage() {
    // Fallback method using page content (existing implementation)
    try {
      // Log fallback start to browser console
      await this.logRefreshToBrowser("🔄 Using Page-Based Fallback Method", {
        method: "content_script_communication",
      });

      const tabs = await chrome.tabs.query({
        url: ["https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp*"],
      });

      if (tabs.length === 0) {
        if (this._checkOutcome !== "no_session") this._checkOutcome = "no_tab";
        console.log("No CDC notice board tabs found");
        await this.logRefreshToBrowser("⚠️ No CDC Notice Board Tabs Found", {
          action:
            "Please open the CDC Notice Board page to continue monitoring",
        });
        return;
      }

      // Log found tabs to browser console
      await this.logRefreshToBrowser("📑 Found CDC Notice Board Tabs", {
        tabsCount: tabs.length,
        tabIds: tabs.map((t) => t.id),
      });

      for (const tab of tabs) {
        try {
          // Try to inject content script programmatically first (in case it wasn't loaded)
          try {
            await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              files: ["utils.js", "content.js"],
            });
            console.log(`Injected content scripts into tab ${tab.id}`);
            // Give it a moment to initialize
            await new Promise((resolve) => setTimeout(resolve, 500));
          } catch (injectError) {
            // Script may already be injected or tab may not support injection
            console.log(
              `Content script injection skipped for tab ${tab.id}:`,
              injectError.message,
            );
          }

          const response = await chrome.tabs.sendMessage(tab.id, {
            action: "getNotices",
          });

          if (response && response.notices) {
            this._checkOutcome = "ok";
            // Log successful page parsing
            await this.logRefreshToBrowser(
              "✅ Page Content Parsed Successfully",
              {
                tabId: tab.id,
                totalNotices: response.notices.length,
                method: "page_content_extraction",
              },
            );
            console.log(
              `Content script extracted ${response.notices.length} notices from page.`,
            );
            if (response.notices.length === 0) {
              console.warn(
                `Content script returned 0 notices. Check if the table structure or selector has changed.`,
              );
              await this.logRefreshToBrowser(
                "⚠️ Content Script Returned 0 Notices",
                { tabId: tab.id },
              );
              if (chrome.notifications) {
                chrome.notifications.create({
                  type: "basic",
                  iconUrl: "icons/icon48.png",
                  title: "CDC Monitor: No Notices Extracted",
                  message:
                    "No notices were found on the CDC Notice Board page. Please check if you are logged in and the table is visible.",
                  priority: 2,
                });
              }
            }
            const newNotices = this.findNewNotices(response.notices);
            if (newNotices.length > 0) {
              if (this.isFirstRun) {
                console.log(
                  `First run: Found ${newNotices.length} existing notices from page, storing without alerts`,
                );

                // Log first run from page
                await this.logRefreshToBrowser(
                  "🆕 First Run - Storing Initial Notices (Page Method)",
                  {
                    totalNotices: newNotices.length,
                    method: "page_content_extraction",
                  },
                );

                // On first run, store all notices without alerting
                response.notices.forEach((notice) => {
                  this.lastNotices.set(notice.uniqueKey, notice);
                });
                this.isFirstRun = false;
                await this.saveState();

                // Show a single notification about monitoring starting
                if (chrome.notifications) {
                  chrome.notifications.create({
                    type: "basic",
                    iconUrl: "icons/icon48.png",
                    title: "CDC Notice Monitor Started (Page)",
                    message: `Monitoring ${response.notices.length} notices from page. You'll be alerted about new notices from now on.`,
                    priority: 1,
                  });
                }
              } else {
                // Log new notices from page
                await this.logRefreshToBrowser(
                  "🚨 New Notices Detected! (Page Method)",
                  {
                    newNoticesCount: newNotices.length,
                    method: "page_content_extraction",
                    newNotices: newNotices.map((n) => ({
                      id: n.id || "unknown",
                      title: n.title || "untitled",
                      type: n.type || "general",
                    })),
                  },
                );
                await this.alertNewNotices(newNotices);
                response.notices.forEach((notice) => {
                  this.lastNotices.set(notice.uniqueKey, notice);
                });
                await this.saveState();
              }
            } else {
              // Log no new notices from page
              await this.logRefreshToBrowser(
                "✅ Page-Based Refresh Complete - No New Notices",
                {
                  tabId: tab.id,
                  totalNotices: response.notices.length,
                  method: "page_content_extraction",
                },
              );
            }
          } else {
            // Log unsuccessful page parsing
            await this.logRefreshToBrowser("⚠️ Failed to Parse Page Content", {
              tabId: tab.id,
              response: response,
            });
            console.warn(
              `Content script did not return notices array. Response:`,
              response,
            );
            if (chrome.notifications) {
              chrome.notifications.create({
                type: "basic",
                iconUrl: "icons/icon48.png",
                title: "CDC Monitor: Content Script Error",
                message:
                  "Could not extract notices from the CDC Notice Board page. Please check if the extension has access to the page.",
                priority: 2,
              });
            }
          }
        } catch (error) {
          console.error(`Error checking tab ${tab.id}:`, error);
          await this.logRefreshToBrowser("❌ Error Checking Tab", {
            tabId: tab.id,
            error: error.message,
          });
        }
      }
    } catch (error) {
      console.error("Error in fallback page checking:", error);
      await this.logRefreshToBrowser("❌ Error in Page-Based Fallback", {
        error: error.message,
        stack: error.stack,
      });
    }
  }

  async alertNewNotices(newNotices) {
    console.log(`Alerting ${newNotices.length} new notices`);

    for (const notice of newNotices) {
      const title = `🚨 New CDC Notice: ${notice.type || "Notice"}`;
      const shortContent =
        notice.content.length > 100
          ? notice.content.substring(0, 100) + "..."
          : notice.content;

      // Event processing has been removed

      // Desktop notification
      if (chrome.notifications) {
        chrome.notifications.create({
          type: "basic",
          iconUrl: "icons/icon48.png",
          title: title,
          message: `${notice.title}\n\nCategory: ${
            notice.category || "General"
          }\nTime: ${notice.dateTime || "Just now"}\n\n${shortContent}`,
          priority: 2,
        });
      }

      // Browser alert (if enabled)
      if (this.browserAlertsEnabled) {
        await this.showBrowserAlert(notice);
      }

      console.log(`Alert sent for notice: ${notice.title}`);
    }
  }

  async showBrowserAlert(notice) {
    try {
      const tabs = await chrome.tabs.query({
        url: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp*",
      });

      let targetTab = tabs[0];

      if (!targetTab) {
        targetTab = await chrome.tabs.create({
          url: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp",
          active: false,
        });
      }

      const alertMessage = `🚨 NEW CDC NOTICE ALERT! 🚨

Title: ${notice.title}
Type: ${notice.type || "Notice"}
Category: ${notice.category || "General"}
Time: ${notice.dateTime || "Just now"}

Content: ${notice.content.substring(0, 300)}${
        notice.content.length > 300 ? "..." : ""
      }

Click OK to dismiss this alert.`;

      await chrome.scripting.executeScript({
        target: { tabId: targetTab.id },
        func: (message) => {
          // Show only browser alert, no screen overlay
          alert(message);
        },
        args: [alertMessage],
      });
    } catch (error) {
      console.error("Error showing browser alert:", error);
    }
  }

  async notifyStatusChange() {
    try {
      const tabs = await chrome.tabs.query({
        url: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp*",
      });

      for (const tab of tabs) {
        try {
          await chrome.tabs.sendMessage(tab.id, {
            action: "statusChanged",
            isMonitoring: this.isMonitoring,
            refreshInterval: this.refreshInterval,
          });
        } catch (error) {
          console.error(`Error notifying tab ${tab.id}:`, error);
        }
      }
    } catch (error) {
      console.error("Error notifying status change:", error);
    }
  }

  async logRefreshToBrowser(message, data = null) {
    try {
      const tabs = await chrome.tabs.query({
        url: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp*",
      });

      for (const tab of tabs) {
        try {
          await chrome.tabs.sendMessage(tab.id, {
            action: "logRefresh",
            message: message,
            data: data,
            timestamp: new Date().toLocaleString(),
          });
        } catch (error) {
          // Silently ignore errors for logging to avoid spam
        }
      }
    } catch (error) {
      // Silently ignore errors for logging
    }
  }

  getStatus() {
    return {
      isMonitoring: this.isMonitoring,
      refreshInterval: this.refreshInterval,
      refreshIntervalMinutes: this.refreshInterval / (60 * 1000),
      browserAlertsEnabled: this.browserAlertsEnabled,
      lastCheckTime: new Date().toLocaleString(),
      totalNotices: this.getUniqueNoticeCount(),
    };
  }

  getUniqueNoticeCount() {
    // Get unique notices by creating a Set of unique identifiers
    const uniqueNotices = new Set();

    for (const notice of this.lastNotices.values()) {
      // Create a unique identifier based on ID and dateTime (same logic as notices view)
      const uniqueId = `${notice.id || notice.title || "unknown"}-${
        notice.dateTime || Date.now()
      }`;
      uniqueNotices.add(uniqueId);
    }

    return uniqueNotices.size;
  }

  setBrowserAlerts(enabled) {
    this.browserAlertsEnabled = enabled;
    this.saveState();
  }

  setRefreshNotifications(enabled) {
    chrome.storage.local.set({ showRefreshNotifications: enabled });
  }

  async fetchFullNoticesContent() {
    try {
      console.log("Starting to fetch full notice content...");
      const notices = Array.from(this.lastNotices.values());
      const fullNoticesCache = {};

      for (const notice of notices) {
        try {
          const fullContent = await this.fetchNoticeDetailContent(notice.id);
          if (fullContent) {
            fullNoticesCache[notice.id] = {
              ...notice,
              fullContent: fullContent,
              contentFetched: new Date().toISOString(),
            };
          }
        } catch (error) {
          console.error(
            `Error fetching content for notice ${notice.id}:`,
            error,
          );
        }
      }

      // Save the enhanced notices cache
      await chrome.storage.local.set({ fullNoticesCache });
      console.log(
        `Fetched full content for ${
          Object.keys(fullNoticesCache).length
        } notices`,
      );

      return fullNoticesCache;
    } catch (error) {
      console.error("Error fetching full notices content:", error);
      throw error;
    }
  }

  async fetchSingleNoticeContent(noticeId) {
    try {
      console.log(`Fetching full content for notice ${noticeId}...`);
      const fullContent = await this.fetchNoticeDetailContent(noticeId);

      if (fullContent) {
        // Get existing cache
        const result = await chrome.storage.local.get(["fullNoticesCache"]);
        const fullNoticesCache = result.fullNoticesCache || {};

        // Find notice in lastNotices by ID (since lastNotices uses uniqueKey but we need to find by ID)
        let notice = null;
        for (const [key, value] of this.lastNotices) {
          if (value.id === noticeId) {
            notice = value;
            break;
          }
        }

        if (notice) {
          fullNoticesCache[noticeId] = {
            ...notice,
            fullContent: fullContent,
            contentFetched: new Date().toISOString(),
          };

          // Save updated cache
          await chrome.storage.local.set({ fullNoticesCache });
          console.log(`Updated full content for notice ${noticeId}`);
        } else {
          console.warn(`Notice with ID ${noticeId} not found in lastNotices`);
        }

        return fullContent;
      }

      throw new Error("Failed to fetch notice content");
    } catch (error) {
      console.error(
        `Error fetching single notice content for ${noticeId}:`,
        error,
      );
      throw error;
    }
  }

  async fetchNoticeDetailContent(noticeId) {
    try {
      // Generate the notice detail URL
      const currentYear = new Date().getFullYear();
      const academicYear = `${currentYear}-${currentYear + 1}`;
      const detailUrl = `https://erp.iitkgp.ac.in/TrainingPlacementSSO/ShowContent.jsp?year=${academicYear}&id=${noticeId}`;

      console.log(`Fetching content from: ${detailUrl}`);

      const response = await fetch(detailUrl, {
        method: "GET",
        credentials: "include", // Include cookies for authentication
        redirect: "manual", // never follow ERP redirects: a lapsed session redirects to logout.htm, which signs the user out of all of ERP
        headers: {
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
          "Accept-Encoding": "gzip, deflate",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const html = await response.text();

      // Parse the HTML to extract the notice content
      const fullContent = this.parseNoticeDetailPage(html);

      return fullContent;
    } catch (error) {
      console.error(
        `Error fetching notice detail content for ${noticeId}:`,
        error,
      );
      return null;
    }
  }

  parseNoticeDetailPage(html) {
    try {
      // Since DOMParser is not available in service workers, parse HTML manually
      console.log(
        "Parsing notice detail page manually (DOMParser not available in service worker)",
      );

      let content = "";

      // First try to extract from the specific printableArea div (as seen in the attachment)
      const printableAreaPattern =
        /<div[^>]*id[^>]*=["']?printableArea["']?[^>]*>([\s\S]*?)<\/div>/i;
      const printableMatch = html.match(printableAreaPattern);

      if (printableMatch) {
        content = printableMatch[1];
        console.log("Found content in printableArea div");
      } else {
        // Fallback to other patterns
        const contentPatterns = [
          /<div[^>]*class[^>]*content[^>]*>([\s\S]*?)<\/div>/i,
          /<div[^>]*class[^>]*notice[^>]*>([\s\S]*?)<\/div>/i,
          /<body[^>]*>([\s\S]*?)<\/body>/i,
        ];

        for (const pattern of contentPatterns) {
          const matches = html.match(pattern);
          if (matches) {
            const extractedContent = matches[1] || matches[0];
            if (extractedContent.length > content.length) {
              content = extractedContent;
            }
          }
        }
      }

      // If no specific content found, try to extract from the entire HTML
      if (content.length < 100) {
        // Remove script and style tags first
        const cleanHtml = html
          .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
          .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
          .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, "");

        content = this.extractTextFromHTML(cleanHtml);
      } else {
        // Process the found content while preserving HTML formatting
        content = this.extractTextFromHTML(content);
      }

      // Clean up the content - PRESERVE line breaks and spacing
      content = content
        .replace(/\n\s*\n\s*\n/g, "\n\n") // Limit to max 2 consecutive newlines
        .trim();

      // Remove common navigation and header text
      const cleanupPatterns = [
        /^.*?(?:Home|Login|ERP|Training.*?Placement).*?\n/i,
        /^.*?(?:Dashboard|Menu|Navigation).*?\n/i,
        /\n.*?(?:Copyright|All Rights Reserved).*?$/i,
      ];

      cleanupPatterns.forEach((pattern) => {
        content = content.replace(pattern, "");
      });

      return content.trim();
    } catch (error) {
      console.error("Error parsing notice detail page:", error);
      return "";
    }
  }

  async cleanupDuplicateNotices() {
    try {
      console.log("Starting cleanup of duplicate notices...");

      // Get current storage data
      const storageData = await chrome.storage.local.get([
        "lastNotices",
        "fullNoticesCache",
      ]);

      if (storageData.lastNotices) {
        const lastNotices = storageData.lastNotices;
        const lastNoticesArray = Object.values(lastNotices);

        console.log(`Found ${lastNoticesArray.length} notices in lastNotices`);

        // Remove duplicates based on ID and dateTime
        const uniqueNoticesMap = new Map();
        const duplicateKeys = [];

        Object.entries(lastNotices).forEach(([key, notice]) => {
          const uniqueId = `${notice.id}-${notice.dateTime}`;

          if (uniqueNoticesMap.has(uniqueId)) {
            // This is a duplicate
            duplicateKeys.push(key);
            console.log(
              `Duplicate notice found: ${notice.title} (key: ${key})`,
            );
          } else {
            uniqueNoticesMap.set(uniqueId, { key, notice });
          }
        });

        // Remove duplicate keys from lastNotices
        if (duplicateKeys.length > 0) {
          console.log(
            `Removing ${duplicateKeys.length} duplicate notices from lastNotices`,
          );
          const cleanedLastNotices = { ...lastNotices };
          duplicateKeys.forEach((key) => {
            delete cleanedLastNotices[key];
          });

          await chrome.storage.local.set({ lastNotices: cleanedLastNotices });
          console.log(
            `Cleaned lastNotices, now has ${
              Object.keys(cleanedLastNotices).length
            } notices`,
          );
        }
      }

      if (storageData.fullNoticesCache) {
        const fullNoticesCache = storageData.fullNoticesCache;
        const fullNoticesArray = Object.values(fullNoticesCache);

        console.log(
          `Found ${fullNoticesArray.length} notices in fullNoticesCache`,
        );

        // Remove duplicates based on ID
        const uniqueNoticesMap = new Map();
        const duplicateKeys = [];

        Object.entries(fullNoticesCache).forEach(([key, notice]) => {
          const uniqueId = notice.id;

          if (uniqueNoticesMap.has(uniqueId)) {
            // This is a duplicate
            duplicateKeys.push(key);
            console.log(
              `Duplicate notice found in cache: ${notice.title} (key: ${key})`,
            );
          } else {
            uniqueNoticesMap.set(uniqueId, { key, notice });
          }
        });

        // Remove duplicate keys from fullNoticesCache
        if (duplicateKeys.length > 0) {
          console.log(
            `Removing ${duplicateKeys.length} duplicate notices from fullNoticesCache`,
          );
          const cleanedFullNoticesCache = { ...fullNoticesCache };
          duplicateKeys.forEach((key) => {
            delete cleanedFullNoticesCache[key];
          });

          await chrome.storage.local.set({
            fullNoticesCache: cleanedFullNoticesCache,
          });
          console.log(
            `Cleaned fullNoticesCache, now has ${
              Object.keys(cleanedFullNoticesCache).length
            } notices`,
          );
        }
      }

      console.log("Cleanup completed successfully");
    } catch (error) {
      console.error("Error during cleanup:", error);
    }
  }

  async syncNoticeCount() {
    try {
      // Get both storage sources
      const data = await chrome.storage.local.get([
        "lastNotices",
        "fullNoticesCache",
      ]);

      // Count unique notices using the same logic as notices view
      const uniqueNotices = new Set();

      // Process lastNotices
      if (data.lastNotices) {
        Object.values(data.lastNotices).forEach((notice) => {
          const uniqueId = `${notice.id || notice.title || "unknown"}-${
            notice.dateTime || Date.now()
          }`;
          uniqueNotices.add(uniqueId);
        });
      }

      // Process fullNoticesCache (in case there are notices only in cache)
      if (data.fullNoticesCache) {
        Object.values(data.fullNoticesCache).forEach((notice) => {
          const uniqueId = `${notice.id || notice.title || "unknown"}-${
            notice.dateTime || Date.now()
          }`;
          uniqueNotices.add(uniqueId);
        });
      }

      console.log(
        `📊 Synced notice count: Map size=${this.lastNotices.size}, Unique notices=${uniqueNotices.size}`,
      );

      return uniqueNotices.size;
    } catch (error) {
      console.error("Error syncing notice count:", error);
      return this.lastNotices.size; // Fallback to map size
    }
  }

  async debugNoticeCounts() {
    try {
      const backgroundCount = this.getUniqueNoticeCount();
      const syncCount = await this.syncNoticeCount();
      const mapSize = this.lastNotices.size;

      console.log("🔍 NOTICE COUNT DEBUG:");
      console.log(`  Map size: ${mapSize}`);
      console.log(`  Background unique count: ${backgroundCount}`);
      console.log(`  Sync count: ${syncCount}`);

      if (backgroundCount !== syncCount) {
        console.warn("⚠️ Count mismatch detected!");
      } else {
        console.log("✅ Counts are consistent");
      }

      return { mapSize, backgroundCount, syncCount };
    } catch (error) {
      console.error("Error debugging notice counts:", error);
      return null;
    }
  }

  // Comprehensive debug function to test the complete flow
  async debugCompleteFlow() {
    console.group("🔧 COMPLETE FLOW DEBUG");

    try {
      // 1. Test API Endpoint
      console.log("1️⃣ Testing API endpoint...");
      const timestamp = Date.now();
      const apiUrl = `${this.apiEndpoint}?action=fetchData&jqqueryid=54&_search=false&nd=${timestamp}&rows=500&page=1&sidx=&sord=asc&totalrows=500`;
      console.log("API URL:", apiUrl);

      const response = await fetch(apiUrl, {
        method: "GET",
        credentials: "include",
        redirect: "manual", // never follow ERP redirects: a lapsed session redirects to logout.htm, which signs the user out of all of ERP
        headers: {
          Accept: "application/xml, text/xml, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest",
          Referer: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp",
        },
      });

      console.log("API Response Status:", response.status);
      console.log(
        "API Response Headers:",
        Object.fromEntries(response.headers.entries()),
      );

      if (response.ok) {
        const responseText = await response.text();
        console.log("API Response Length:", responseText.length);
        console.log(
          "API Response Preview (first 500 chars):",
          responseText.substring(0, 500),
        );

        // 2. Test XML Parsing
        console.log("2️⃣ Testing XML parsing...");
        const notices = this.parseXMLNotices(responseText);
        console.log(`Parsed ${notices.length} notices from XML`);

        if (notices.length > 0) {
          console.log("Sample notices:", notices.slice(0, 3));
        }

        // 3. Test Storage
        console.log("3️⃣ Testing storage...");
        await this.updateNoticesInStorage(notices);

        // 4. Verify Storage
        console.log("4️⃣ Verifying storage...");
        const storedData = await chrome.storage.local.get([
          "lastNotices",
          "fullNoticesCache",
        ]);
        console.log(
          "Stored lastNotices count:",
          Object.keys(storedData.lastNotices || {}).length,
        );
        console.log(
          "Stored fullNoticesCache count:",
          Object.keys(storedData.fullNoticesCache || {}).length,
        );

        console.log("✅ Complete flow test successful!");
        return {
          success: true,
          noticeCount: notices.length,
          apiResponse: responseText.length,
        };
      } else {
        console.error(
          "❌ API request failed:",
          response.status,
          response.statusText,
        );

        // 5. Test Fallback
        console.log("5️⃣ Testing fallback extraction...");
        await this.checkForUpdatesFromPage();

        // Check storage after fallback
        const fallbackStorage = await chrome.storage.local.get(["lastNotices"]);
        const fallbackCount = fallbackStorage.lastNotices
          ? Object.keys(fallbackStorage.lastNotices).length
          : 0;
        console.log(`Fallback resulted in ${fallbackCount} notices in storage`);

        return {
          success: false,
          fallbackCount: fallbackCount,
        };
      }
    } catch (error) {
      console.error("❌ Debug flow error:", error);
      return { success: false, error: error.message };
    } finally {
      console.groupEnd();
    }
  }

  // Enhanced debug function with page structure analysis
  async debugCompleteFlowWithPageAnalysis() {
    console.group("🔧 COMPLETE FLOW DEBUG WITH PAGE ANALYSIS");

    try {
      // 1. First check if we have any CDC tabs open
      console.log("1️⃣ Checking for CDC tabs...");
      const tabs = await chrome.tabs.query({
        url: "*://erp.iitkgp.ac.in/TrainingPlacement*",
      });

      console.log(`Found ${tabs.length} CDC-related tabs`);

      if (tabs.length > 0) {
        for (const tab of tabs) {
          console.log(`\n📑 Analyzing tab: ${tab.url}`);

          try {
            // Test page structure analysis
            const pageResult = await chrome.tabs.sendMessage(tab.id, {
              action: "debugPageStructure",
            });

            console.log("Page structure analysis result:", pageResult);

            if (pageResult?.success && pageResult.result?.gridTableFound) {
              console.log("✅ Grid table found, testing extraction...");

              // Test notice extraction
              const noticeResult = await chrome.tabs.sendMessage(tab.id, {
                action: "getNotices",
              });

              console.log(
                `Extracted ${
                  noticeResult?.notices?.length || 0
                } notices from page`,
              );

              if (noticeResult?.notices?.length > 0) {
                console.log(
                  "Sample notices:",
                  noticeResult.notices.slice(0, 3),
                );
                return {
                  success: true,
                  method: "page_extraction",
                  noticeCount: noticeResult.notices.length,
                  sampleNotices: noticeResult.notices.slice(0, 3),
                };
              }
            }
          } catch (error) {
            console.log(`❌ Error analyzing tab ${tab.id}:`, error);
          }
        }
      }

      // 2. If no tabs or page extraction failed, test API
      console.log("\n2️⃣ Testing API as fallback...");
      return await this.debugCompleteFlow();
    } catch (error) {
      console.error("❌ Complete flow debug failed:", error);
      return { success: false, error: error.message };
    } finally {
      console.groupEnd();
    }
  }

  // Enhanced storage update with detailed logging
  async updateNoticesInStorage(notices) {
    console.group("💾 Storage Update Debug");

    try {
      console.log(`Updating storage with ${notices.length} notices`);

      // Convert to Map format for lastNotices
      const lastNoticesMap = {};
      const fullNoticesCache = {};

      notices.forEach((notice) => {
        const key =
          notice.uniqueKey ||
          notice.id ||
          `notice-${Date.now()}-${Math.random()}`;
        lastNoticesMap[key] = notice;
        fullNoticesCache[key] = notice; // Also store in cache
      });

      console.log(
        "lastNoticesMap keys:",
        Object.keys(lastNoticesMap).slice(0, 5),
      );
      console.log(
        "Sample notice structure:",
        lastNoticesMap[Object.keys(lastNoticesMap)[0]],
      );

      // Update storage
      await chrome.storage.local.set({
        lastNotices: lastNoticesMap,
        fullNoticesCache: fullNoticesCache,
        lastUpdate: Date.now(),
      });

      console.log("✅ Storage updated successfully");
    } catch (error) {
      console.error("❌ Storage update failed:", error);
      throw error;
    } finally {
      console.groupEnd();
    }
  }
}

// Initialize the monitor
const monitor = new CDCNoticeMonitor();

// An ERP page (not the sign-in page) finished loading: the student is signed in, so update now instead of waiting
// for the next scheduled check, which can be hours away after a stretch signed out. Host permission for ERP is what
// makes tab.url visible here; other sites' tabs have no url and are ignored.
chrome.tabs.onUpdated.addListener((_tabId, info, tab) => {
  if (info.status !== "complete" || !SyncCore.isErpSignedInPage(tab.url)) return;
  self.CDCSync.onErpPageLoaded()
    .then((path) => {
      if (path === "local" && monitor.isMonitoring) return monitor.runCheck();
    })
    .catch((err) => console.warn("Update after an ERP page load failed", err));
});

// Handle messages from popup and content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // Contributor-mode messages are answered by sync.js; don't reply "Unknown action" first.
  if (typeof request?.action === "string" && request.action.startsWith("cdcSync")) return false;
  switch (request.action) {
    case "startMonitoring":
      monitor.startMonitoring().then(() => {
        sendResponse({ success: true });
      });
      return true;

    case "stopMonitoring":
      monitor.stopMonitoring().then(() => {
        sendResponse({ success: true });
      });
      return true;

    case "getStatus":
      monitor._ready.then(() => {
        monitor.debugNoticeCounts();
        sendResponse(monitor.getStatus());
      });
      return true;

    case "setInterval":
      monitor.setRefreshInterval(request.minutes).then(() => {
        sendResponse({ success: true });
      });
      return true;

    case "setBrowserAlerts":
      monitor.setBrowserAlerts(request.enabled);
      sendResponse({ success: true });
      break;

    case "setRefreshNotifications":
      monitor.setRefreshNotifications(request.enabled);
      sendResponse({ success: true });
      break;

    case "checkNow":
      monitor._ready
        .then(() => monitor.runCheck({ force: true }))
        .then((lastCheck) => {
          const errors = {
            no_session: "Sign in to ERP first, then try again.",
            no_tab: "ERP didn't answer here. Open the CDC notice board in ERP and try again.",
            error: "ERP didn't answer. Try again in a minute.",
          };
          const result = lastCheck ? lastCheck.result : "error";
          sendResponse(result === "ok" ? { success: true, lastCheck } : { success: false, error: errors[result] || errors.error, lastCheck });
        })
        .catch((error) => sendResponse({ success: false, error: error.message }));
      return true;

    case "fetchFullNotices":
      monitor
        .fetchFullNoticesContent()
        .then((result) => {
          sendResponse({ success: true, data: result });
        })
        .catch((error) => {
          console.error("Error fetching full notices:", error);
          sendResponse({ success: false, error: error.message });
        });
      return true;

    case "fetchSingleNoticeContent":
      monitor
        .fetchSingleNoticeContent(request.noticeId)
        .then((result) => {
          sendResponse({ success: true, data: result });
        })
        .catch((error) => {
          console.error("Error fetching single notice content:", error);
          sendResponse({ success: false, error: error.message });
        });
      return true;

    case "cleanupDuplicates":
      monitor
        .cleanupDuplicateNotices()
        .then(() => {
          sendResponse({ success: true });
        })
        .catch((error) => {
          console.error("Error cleaning up duplicates:", error);
          sendResponse({ success: false, error: error.message });
        });
      return true;

    case "debugTable":
      // Debug table structure by sending message to content script
      chrome.tabs
        .query({
          url: "https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp*",
        })
        .then((tabs) => {
          if (tabs.length > 0) {
            chrome.tabs.sendMessage(
              tabs[0].id,
              { action: "debugTable" },
              (response) => {
                sendResponse(response || { success: true });
              },
            );
          } else {
            sendResponse({ error: "No CDC notice board tabs found" });
          }
        });
      return true;

    case "debugCompleteFlow":
      (async () => {
        try {
          const result = await monitor.debugCompleteFlow();
          sendResponse({ success: true, result });
        } catch (error) {
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;

    case "debugCompleteFlowWithPageAnalysis":
      (async () => {
        try {
          const result = await monitor.debugCompleteFlowWithPageAnalysis();
          sendResponse({ success: true, result });
        } catch (error) {
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;

    case "testCompleteFlow":
      (async () => {
        try {
          console.log("🧪 TESTING COMPLETE FLOW");

          // 1. Test API first
          console.log("1️⃣ Testing API...");
          const apiResult = await monitor.debugCompleteFlow();

          // 2. Test page extraction if API fails
          console.log("2️⃣ Testing page extraction...");
          const pageResult = await monitor.checkForUpdatesFromPage();

          // 3. Check storage
          console.log("3️⃣ Checking storage...");
          const storage = await chrome.storage.local.get([
            "lastNotices",
            "fullNoticesCache",
          ]);

          const result = {
            api: apiResult,
            pageExtraction: !!pageResult,
            storageCount: Object.keys(storage.lastNotices || {}).length,
            cacheCount: Object.keys(storage.fullNoticesCache || {}).length,
            timestamp: new Date().toISOString(),
          };

          console.log("🧪 COMPLETE FLOW RESULT:", result);
          sendResponse({ success: true, result });
        } catch (error) {
          console.error("🧪 FLOW TEST ERROR:", error);
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;

    // ============== JOB BOARD MESSAGE HANDLERS ==============
    case "jobsUpdated":
      console.log(
        `🏢 Jobs updated: ${request.jobCount} jobs from ${request.rollNo}`,
      );
      sendResponse({ success: true });
      break;

    case "getJobs":
      (async () => {
        try {
          const storage = await chrome.storage.local.get(["jobs", "jobsCache"]);
          const jobs = Object.values(storage.jobs || {});
          sendResponse({ success: true, jobs, count: jobs.length });
        } catch (error) {
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;

    case "fetchJobsFromPage":
      (async () => {
        try {
          // Find Job Board tab (could be in main page or iframe)
          const tabs = await chrome.tabs.query({
            url: [
              "https://erp.iitkgp.ac.in/TrainingPlacementSSO/TPStudent.jsp*",
              "https://erp.iitkgp.ac.in/IIT_ERP3/showmenu.htm*",
            ],
          });

          if (tabs.length > 0) {
            const tabId = tabs[0].id;

            // Step 1: Inject content scripts
            try {
              await chrome.scripting.executeScript({
                target: { tabId, allFrames: true },
                files: ["job-board.js", "job-content.js"],
              });
            } catch (e) {
              // Scripts might already be loaded
            }

            // Step 2: Try content script message first
            const sendMsg = (action) =>
              new Promise((resolve) => {
                chrome.tabs.sendMessage(tabId, { action }, (response) => {
                  if (chrome.runtime.lastError) {
                    resolve(null);
                  } else {
                    resolve(response);
                  }
                });
              });

            let response = await sendMsg("extractAllJobs");

            // Step 3: If content script returned 0 jobs, try MAIN world injection
            if (
              !response ||
              !response.success ||
              !response.jobs ||
              response.jobs.length === 0
            ) {
              console.log(
                "🏢 Content script returned 0 jobs, trying MAIN world injection...",
              );
              try {
                const results = await chrome.scripting.executeScript({
                  target: { tabId, allFrames: true },
                  world: "MAIN",
                  func: () => {
                    try {
                      if (typeof jQuery === "undefined") return null;
                      const grid = jQuery("#grid37");
                      if (!grid || !grid.jqGrid) return null;
                      const data = grid.jqGrid("getGridParam", "data");
                      return data && data.length > 0 ? data : null;
                    } catch (e) {
                      return null;
                    }
                  },
                });

                // Find the frame that returned data
                let rawGridData = null;
                for (const result of results) {
                  if (
                    result.result &&
                    Array.isArray(result.result) &&
                    result.result.length > 0
                  ) {
                    rawGridData = result.result;
                    break;
                  }
                }

                if (rawGridData) {
                  console.log(
                    `🏢 MAIN world got ${rawGridData.length} raw grid rows`,
                  );
                  // Process in content script world (has access to extractJobsFromGridData)
                  const processResults = await chrome.scripting.executeScript({
                    target: { tabId, allFrames: true },
                    func: (gridData) => {
                      if (typeof extractJobsFromGridData === "function") {
                        const jobs = extractJobsFromGridData(gridData);
                        // Store jobs
                        if (typeof chrome !== "undefined" && chrome.storage) {
                          const storage = {};
                          jobs.forEach((job) => {
                            const key =
                              job.uniqueKey || `${job.jnfId}-${job.comId}`;
                            storage[key] = job;
                          });
                          chrome.storage.local.set({
                            jobs: storage,
                            jobsCache: storage,
                            lastJobUpdate: Date.now(),
                          });
                        }
                        return {
                          success: true,
                          jobs,
                          total: jobs.length,
                        };
                      }
                      return {
                        success: false,
                        error: "extractJobsFromGridData not available",
                      };
                    },
                    args: [rawGridData],
                  });

                  for (const r of processResults) {
                    if (r.result && r.result.success) {
                      response = r.result;
                      break;
                    }
                  }
                }
              } catch (mainWorldErr) {
                console.warn("🏢 MAIN world injection failed:", mainWorldErr);
              }
            }

            sendResponse(
              response || { success: false, error: "No jobs extracted" },
            );
          } else {
            sendResponse({
              success: false,
              error:
                "No Job Board tabs found. Please open the CDC Job Board page.",
            });
          }
        } catch (error) {
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;

    case "extractAllJobsFromPage":
      // Same as fetchJobsFromPage but explicitly for ALL jobs
      (async () => {
        try {
          const tabs = await chrome.tabs.query({
            url: [
              "https://erp.iitkgp.ac.in/TrainingPlacementSSO/TPStudent.jsp*",
              "https://erp.iitkgp.ac.in/IIT_ERP3/showmenu.htm*",
            ],
          });

          if (tabs.length > 0) {
            const tabId = tabs[0].id;

            try {
              await chrome.scripting.executeScript({
                target: { tabId, allFrames: true },
                files: ["job-board.js", "job-content.js"],
              });
            } catch (e) {}

            chrome.tabs.sendMessage(
              tabId,
              { action: "extractAllJobs" },
              (response) => {
                if (chrome.runtime.lastError) {
                  sendResponse({
                    success: false,
                    error: chrome.runtime.lastError.message,
                  });
                } else if (response && response.success) {
                  console.log(`🏢 Extracted ${response.total} total jobs`);
                  sendResponse(response);
                } else {
                  sendResponse(
                    response || { success: false, error: "No response" },
                  );
                }
              },
            );
          } else {
            sendResponse({
              success: false,
              error:
                "No Job Board tabs found. Please open the CDC Job Board page.",
            });
          }
        } catch (error) {
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;

    case "fetchJobDetails":
      (async () => {
        try {
          const { job } = request;
          const year = job?.year || job?.yop;
          if (!job || !job.jnfId || !job.comId || !year) {
            console.log("❌ fetchJobDetails: Invalid job data", {
              jnfId: job?.jnfId,
              comId: job?.comId,
              year: year,
              rollNo: job?.rollNo,
            });
            sendResponse({
              success: false,
              error: "Invalid job data - missing jnfId, comId, or year",
            });
            return;
          }

          const rollNo = job.rollNo || job.rollno || "";

          // JnfMoreDet.jsp is the PRIMARY source - simpler HTML, has all details
          // URL format verified: mode=jnfMoreDet&rollno=X&year=Y&com_id=Z&jnf_id=W
          const jnfMoreDetUrl = `https://erp.iitkgp.ac.in/TrainingPlacementSSO/JnfMoreDet.jsp?mode=jnfMoreDet${
            rollNo ? `&rollno=${rollNo}` : ""
          }&year=${year}&com_id=${job.comId}&jnf_id=${job.jnfId}`;

          // TPJNFView.jsp is the FALLBACK source - complex page with dept listings
          const tpjnfUrl = `https://erp.iitkgp.ac.in/TrainingPlacementSSO/TPJNFView.jsp?jnf_id=${job.jnfId}&com_id=${job.comId}&yop=${year}&user_type=SU${
            rollNo ? `&rollno=${rollNo}` : ""
          }`;

          const tryFetch = async (url) => {
            console.log("🔗 Fetching job details from:", url);
            const response = await fetch(url, { credentials: "include", redirect: "manual" });
            if (!response.ok) {
              throw new Error(`HTTP ${response.status}`);
            }
            // Decode as Windows-1252 to handle smart quotes (', ", etc.)
            // JSP pages from ERP often use this encoding without declaring it
            const contentType = response.headers.get("content-type") || "";
            if (contentType.includes("utf-8")) {
              return response.text();
            }
            const buf = await response.arrayBuffer();
            try {
              return new TextDecoder("windows-1252").decode(buf);
            } catch (e) {
              return new TextDecoder("utf-8").decode(buf);
            }
          };

          let html = null;
          let details = {};

          // Try JnfMoreDet.jsp first (primary, cleaner HTML)
          try {
            html = await tryFetch(jnfMoreDetUrl);
            details = parseJobDetailsHTML(html);
            console.log(
              `📋 JnfMoreDet parsed: desc=${!!details.fullJobDescription}, stipend=${details.stipend || "N/A"}`,
            );
          } catch (error) {
            console.warn(
              "⚠️ JnfMoreDet fetch failed, trying TPJNFView...",
              error,
            );
          }

          // Fallback: try TPJNFView.jsp if JnfMoreDet didn't provide job description
          if (
            !details.fullJobDescription ||
            details.fullJobDescription.length < 10
          ) {
            try {
              html = await tryFetch(tpjnfUrl);
              const tpDetails = parseJobDetailsHTML(html);
              // Merge: prefer JnfMoreDet fields but fill gaps from TPJNFView
              details = { ...tpDetails, ...details };
              if (!details.fullJobDescription && tpDetails.fullJobDescription) {
                details.fullJobDescription = tpDetails.fullJobDescription;
              }
            } catch (error) {
              console.warn("⚠️ TPJNFView fetch also failed:", error);
            }
          }

          // Store enriched job
          const storage = await chrome.storage.local.get(["jobs", "jobsCache"]);
          const jobs = storage.jobs || {};
          const jobsCache = storage.jobsCache || {};

          const enrichedJob = { ...job, ...details, fullDetailsFetched: true };
          const key = job.uniqueKey || `${job.jnfId}-${job.comId}`;
          jobs[key] = enrichedJob;
          jobsCache[key] = enrichedJob;

          await chrome.storage.local.set({ jobs, jobsCache });

          sendResponse({ success: true, job: enrichedJob });
        } catch (error) {
          console.error("Error fetching job details:", error);
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;

    case "clearBadge":
      chrome.action.setBadgeText({ text: "" });
      sendResponse({ success: true });
      break;

    default:
      sendResponse({ error: "Unknown action" });
  }
});

// Comprehensive parser for JnfMoreDet.jsp and TPJNFView.jsp HTML
// JnfMoreDet.jsp structure:
//   <h4>Job Profile</h4>
//   <table class="table table-bordered">
//     <thead><tr><th>Form Type</th><th>Stipend per month</th></tr></thead>
//     <tbody><tr><td>INTERNSHIP</td><td>50000 INR</td></tr></tbody>
//   </table>
//   <h4>Job Description</h4>
//   <div>Full description text...</div>
//   <h4>Other Details</h4>
//   <div class="row">
//     <div class="col-xs-3 text-left"><div>Label :</div></div>
//     <div class="col-xs-3"><div><b>Value</b></div></div>
//     ... (may have 2 label-value pairs per row)
//   </div>
//   <h4>Selection Details</h4>
//   ... (same col-xs-3 pattern)
function parseJobDetailsHTML(html) {
  const details = {};

  try {
    const cleanText = (input) =>
      (input || "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/gi, " ")
        .replace(/&#8203;/g, "") // zero-width space
        .replace(/&#x200[bB];/g, "") // zero-width space hex
        .replace(/&#8204;/g, "") // zero-width non-joiner
        .replace(/&#8205;/g, "") // zero-width joiner
        .replace(/&#xFEFF;/g, "") // BOM / zero-width no-break
        .replace(/&#(\d+);/g, (_, code) => {
          const n = parseInt(code, 10);
          if (n === 0) return "";
          return String.fromCharCode(n);
        })
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
          const n = parseInt(hex, 16);
          if (n === 0) return "";
          return String.fromCharCode(n);
        })
        .replace(/\s+\n/g, "\n")
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s+/g, "\n")
        .replace(/[\u200B\u200C\u200D\uFEFF]/g, "") // strip decoded zero-width chars
        .replace(/\uFFFD/g, "'") // replace replacement character with apostrophe
        .replace(/[\u2018\u2019]/g, "'") // normalize smart single quotes
        .replace(/[\u201C\u201D]/g, '"') // normalize smart double quotes
        .replace(/\u2013/g, "–") // en dash
        .replace(/\u2014/g, "—") // em dash
        .replace(/\u2026/g, "...") // ellipsis
        .trim();

    // =============================================
    // 1. JOB PROFILE TABLE (Form Type + Stipend)
    // =============================================
    const formTypeMatch = html.match(
      /Form\s+Type<\/t[dh]>[\s\S]*?<t[dh][^>]*>\s*(INTERNSHIP|PLACEMENT|FTE)\s*<\/t[dh]>/i,
    );
    if (formTypeMatch) {
      details.formType = formTypeMatch[1].trim();
    }

    const stipendMatch = html.match(
      /Stipend\s*per\s*month<\/t[dh]>[\s\S]*?<t[dh][^>]*>([^<]+)<\/t[dh]>/i,
    );
    if (stipendMatch) {
      details.stipend = stipendMatch[1].trim();
    }

    // Also try CTC (for placement forms): <th>CTC</th>...<td>X LPA</td>
    if (!details.stipend) {
      const ctcMatch = html.match(
        />\s*CTC\s*<\/t[dh]>[\s\S]*?<t[dh][^>]*>([^<]+)<\/t[dh]>/i,
      );
      if (ctcMatch && ctcMatch[1].trim()) {
        details.stipend = ctcMatch[1].trim();
      }
    }

    // =============================================
    // 2. JOB DESCRIPTION
    // =============================================
    // Pattern A: <h4>Job Description</h4> <div>content</div>
    let jobDescMatch = html.match(
      /<h4>\s*Job\s+Description\s*<\/h4>\s*<div>([\s\S]*?)<\/div>/i,
    );
    if (jobDescMatch) {
      details.fullJobDescription = cleanText(jobDescMatch[1]);
    }

    // Pattern B: Table layout (TPJNFView.jsp)
    if (!details.fullJobDescription) {
      const tableMatch = html.match(
        /<t[dh][^>]*>\s*Job\s+Description\s*<\/t[dh]>\s*(?:<\/tr>\s*<tr[^>]*>\s*)?<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/i,
      );
      if (tableMatch) {
        details.fullJobDescription = cleanText(tableMatch[1]);
      }
    }

    // Pattern C: Loose text after "Job Description" header
    if (!details.fullJobDescription) {
      const descStart = html.indexOf("Job Description");
      if (descStart !== -1) {
        const afterDesc = html.substring(descStart);
        const divMatch = afterDesc.match(/<\/h4>\s*<div>([\s\S]*?)<\/div>/i);
        if (divMatch) {
          const text = cleanText(divMatch[1]);
          if (text.length > 10) {
            details.fullJobDescription = text;
          }
        }
      }
    }

    // =============================================
    // 3. OTHER DETAILS + SELECTION DETAILS
    //    Generic extraction of all col-xs-3 label/value pairs
    // =============================================
    // Each pair follows:
    //   <div class="col-xs-3 text-left"><div>Label :</div></div>
    //   <div class="col-xs-3"><div><b>Value</b></div></div>
    //
    // We extract ALL pairs generically, then map known labels to fields.

    const allPairs = {};
    const pairRegex =
      /<div>\s*([^<]+?)\s*<\/div>\s*<\/div>\s*<div[^>]*class="col-xs-3"[^>]*>\s*<div>\s*<b>([\s\S]*?)<\/b>/gi;
    let pairMatch;
    while ((pairMatch = pairRegex.exec(html)) !== null) {
      const label = pairMatch[1]
        .trim()
        .replace(/\s*:\s*$/, "")
        .trim();
      const value = cleanText(pairMatch[2]);
      if (label) {
        allPairs[label] = value;
      }
    }

    // Map labels to structured field names (case-insensitive partial match)
    const labelFieldMap = [
      ["Accommodation provided", "accommodation"],
      ["PPO provision on Performance", "ppoProvision"],
      ["Tentative CTC for PPO", "tentativeCTC"],
      ["Tentative date of confirming", "tentativePPODate"],
      ["Any other perks", "otherPerks"],
      ["IP & Copyright", "ipCopyright"],
      ["IP &amp; Copyright", "ipCopyright"],
      ["Preferred period of Internship", "preferredPeriod"],
      ["6 months internship", "sixMonthInterest"],
      ["Required Skill Set", "requiredSkills"],
      ["Is there a CGPA Criteria", "cgpaCriteria"],
      ["minimum CGPA required", "minimumCGPA"],
      ["Project details for Joint Master", "jointMasterThesis"],
      ["Medical Requirements", "medicalRequirements"],
      ["Additional Information", "additionalInfo"],
      ["Shortlist from resumes", "shortlistFromResumes"],
      ["Written Test", "writtenTest"],
      ["Mode", "testMode"],
    ];

    for (const [searchTerm, fieldName] of labelFieldMap) {
      if (details[fieldName]) continue; // Already set
      for (const [label, value] of Object.entries(allPairs)) {
        if (
          label.toLowerCase().includes(searchTerm.toLowerCase()) ||
          searchTerm.toLowerCase().includes(label.toLowerCase())
        ) {
          if (value) {
            details[fieldName] = value;
          }
          break;
        }
      }
    }

    // =============================================
    // 4. FALLBACK SPECIFIC REGEX (for TPJNFView.jsp table format)
    // =============================================
    // CGPA cutoff in TPJNFView table
    if (!details.cgpaCriteria) {
      const cgpaCutoffMatch = html.match(
        /CGPA\s*Cut-?off<\/t[dh]>[\s\S]*?<t[dh][^>]*>([^<]*)<\/t[dh]>/i,
      );
      if (cgpaCutoffMatch && cgpaCutoffMatch[1].trim()) {
        details.cgpaCriteria = cgpaCutoffMatch[1].trim();
      }
    }

    // Store all extracted pairs for XLSX export and debugging
    details._allParsedFields = allPairs;

    console.log("📋 Parsed job details:", {
      hasDescription: !!details.fullJobDescription,
      descLength: details.fullJobDescription?.length || 0,
      descPreview: details.fullJobDescription?.substring(0, 100),
      formType: details.formType,
      stipend: details.stipend,
      ppo: details.ppoProvision,
      period: details.preferredPeriod,
      skills: details.requiredSkills,
      cgpa: details.cgpaCriteria,
      writtenTest: details.writtenTest,
      fieldCount: Object.keys(allPairs).length,
    });
  } catch (error) {
    console.error("Error parsing job details HTML:", error);
  }

  return details;
}
