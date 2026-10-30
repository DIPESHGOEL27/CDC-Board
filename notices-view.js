// CDC Notices View Manager
class NoticesViewManager {
  constructor() {
    this.notices = [];
    this.jobs = [];
    this.filters = {
      notices: {
        search: "",
        type: "all",
      },
      jobs: {
        search: "",
        type: "all",
      },
    };
    this.jobsView = {
      mode: "latest20",
      limit: 20,
      sort: "resumeEnd",
    };
    this.jobDetailsFetchInProgress = false;
    this.latestDetailsLastAttempt = 0;
    this.currentTab = "notices";
    this.setupAutoRefresh();
    this.init();
  }

  setupAutoRefresh() {
    // Auto-refresh every 30 seconds to stay in sync with background script
    this.autoRefreshInterval = setInterval(() => {
      this.checkForUpdates();
    }, 30000);

    // Also listen for storage changes (when background script updates data)
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, namespace) => {
        if (
          namespace === "local" &&
          (changes.lastNotices || changes.fullNoticesCache)
        ) {
          console.log("📡 Storage updated, refreshing notices view...");
          this.loadData().then(() => {
            this.updateStats();
            this.renderNotices();
          });
        }
        // Also listen for job updates
        if (namespace === "local" && (changes.jobs || changes.jobsCache)) {
          console.log("💼 Jobs storage updated, refreshing jobs view...");
          this.loadJobData().then(() => {
            this.updateStats();
            this.renderJobs();
          });
        }
      });
    }

    // Clean up interval on page unload
    window.addEventListener("beforeunload", () => {
      if (this.autoRefreshInterval) {
        clearInterval(this.autoRefreshInterval);
      }
    });
  }

  async checkForUpdates() {
    try {
      // Get current notice count
      const currentCount = this.notices.length;

      // Store current notice IDs to detect actual new notices
      const currentNoticeIds = new Set(
        this.notices.map(
          (n) => `${n.id || n.title || "unknown"}-${n.dateTime || Date.now()}`,
        ),
      );

      // Reload data silently
      await this.loadData();

      // Get new notice IDs after reload
      const newNoticeIds = new Set(
        this.notices.map(
          (n) => `${n.id || n.title || "unknown"}-${n.dateTime || Date.now()}`,
        ),
      );

      // Find truly new notices (not just count difference)
      const actuallyNewNotices = [...newNoticeIds].filter(
        (id) => !currentNoticeIds.has(id),
      );

      // Only update if there are actually new notices (not just a count mismatch)
      if (actuallyNewNotices.length > 0) {
        console.log(
          `🆕 ${actuallyNewNotices.length} truly new notices detected, updating view...`,
        );

        // Update the view
        this.updateStats();
        this.renderNotices();

        // Show notification for actual new notices
        this.showUpdateNotification(
          `${actuallyNewNotices.length} new notice${
            actuallyNewNotices.length > 1 ? "s" : ""
          } added`,
        );
      } else if (this.notices.length !== currentCount) {
        // Count changed but no new notices - likely a deduplication or data sync
        console.log(
          `📊 Notice count adjusted from ${currentCount} to ${this.notices.length} (deduplication/sync)`,
        );

        // Update stats silently without notification
        this.updateStats();
        this.renderNotices();
      }
    } catch (error) {
      console.error("Error checking for updates:", error);
    }
  }

  showUpdateNotification(message) {
    // Create a temporary notification element
    const notification = document.createElement("div");
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: #4CAF50;
      color: white;
      padding: 12px 20px;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 10000;
      font-size: 14px;
      font-weight: 500;
      opacity: 0;
      transition: opacity 0.3s ease;
    `;
    notification.textContent = `🔄 ${message}`;

    document.body.appendChild(notification);

    // Fade in
    setTimeout(() => (notification.style.opacity = "1"), 100);

    // Remove after 3 seconds
    setTimeout(() => {
      notification.style.opacity = "0";
      setTimeout(() => document.body.removeChild(notification), 300);
    }, 3000);
  }

  async init() {
    this.setupEventListeners();
    await this.loadData();
    await this.loadJobData();
    this.updateStats();
    this.renderNotices();
    this.renderJobs();
    this.loadSettings();

    // Background refresh: fetch full notice content without blocking UI
    // Only do this if we already have notices rendered
    if (this.notices.length > 0) {
      this.refreshData();
    }
  }

  setupEventListeners() {
    // Tab switching
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", (e) => {
        this.switchTab(e.target.dataset.tab);
      });
    });

    // Filters - with null checks
    const noticesSearch = document.getElementById("notices-search");
    if (noticesSearch) {
      noticesSearch.addEventListener("input", (e) => {
        this.filters.notices.search = e.target.value;
        this.renderNotices();
      });
    }

    const noticesTypeFilter = document.getElementById("notices-type-filter");
    if (noticesTypeFilter) {
      noticesTypeFilter.addEventListener("change", (e) => {
        this.filters.notices.type = e.target.value;
        this.renderNotices();
      });
    }

    // Refresh buttons
    const refreshNoticesBtn = document.getElementById("refresh-notices");
    if (refreshNoticesBtn) {
      refreshNoticesBtn.addEventListener("click", () => {
        this.refreshData();
      });
    }

    // Job filters
    const jobsSearch = document.getElementById("jobs-search");
    if (jobsSearch) {
      jobsSearch.addEventListener("input", (e) => {
        this.filters.jobs.search = e.target.value;
        this.renderJobs();
      });
    }

    const jobsTypeFilter = document.getElementById("jobs-type-filter");
    if (jobsTypeFilter) {
      jobsTypeFilter.addEventListener("change", (e) => {
        this.filters.jobs.type = e.target.value;
        this.renderJobs();
      });
    }

    const jobsViewMode = document.getElementById("jobs-view-mode");
    if (jobsViewMode) {
      jobsViewMode.addEventListener("change", (e) => {
        this.jobsView.mode = e.target.value;
        this.jobsView.limit = e.target.value === "latest20" ? 20 : 0;
        this.renderJobs();
      });
    }

    // Refresh jobs button
    const refreshJobsBtn = document.getElementById("refresh-jobs");
    if (refreshJobsBtn) {
      refreshJobsBtn.addEventListener("click", () => {
        this.refreshJobs();
      });
    }

    const exportJobsBtn = document.getElementById("export-jobs-xlsx");
    if (exportJobsBtn) {
      exportJobsBtn.addEventListener("click", () => {
        this.exportJobsXlsx();
      });
    }

    // Fetch all job details button
    const fetchAllDetailsBtn = document.getElementById("fetch-all-job-details");
    if (fetchAllDetailsBtn) {
      fetchAllDetailsBtn.addEventListener("click", () => {
        this.fetchAllJobDetails();
      });
    }

    // Debug button
    const debugPipelineBtn = document.getElementById("debug-pipeline");
    if (debugPipelineBtn) {
      debugPipelineBtn.addEventListener("click", () => {
        this.debugCompletePipeline();
      });
    }

    // Complete Test button (opens test page)
    const completeTestBtn = document.getElementById("complete-test-btn");
    if (completeTestBtn) {
      completeTestBtn.addEventListener("click", () => {
        window.open("complete-flow-test.html", "_blank");
      });
    }

    // Test complete flow button (optional - may not exist in all views)
    const testFlowBtn = document.getElementById("test-complete-flow");
    if (testFlowBtn) {
      testFlowBtn.addEventListener("click", async () => {
        const button = document.getElementById("test-complete-flow");
        const originalText = button.textContent;
        button.textContent = "🧪 Testing...";
        button.disabled = true;

        try {
          const response = await chrome.runtime.sendMessage({
            action: "testCompleteFlow",
          });
          console.log("🧪 Complete Flow Test Result:", response);

          if (response.success) {
            alert(
              `Flow Test Complete!\n\nAPI Notices: ${
                response.result.api?.result?.noticeCount || 0
              }\nPage Extraction: ${
                response.result.pageExtraction ? "Success" : "Failed"
              }\nStorage Count: ${response.result.storageCount}\nCache Count: ${
                response.result.cacheCount
              }`,
            );

            // Refresh the view to show any new data
            await this.loadData();
            this.updateStats();
            this.renderNotices();
          } else {
            alert(`Flow Test Failed: ${response.error}`);
          }
        } catch (error) {
          console.error("Flow test error:", error);
          alert(`Flow Test Error: ${error.message}`);
        } finally {
          button.textContent = originalText;
          button.disabled = false;
        }
      });
    }

    // Settings
    const saveMonitorSettingsBtn = document.getElementById(
      "save-monitor-settings",
    );
    if (saveMonitorSettingsBtn) {
      saveMonitorSettingsBtn.addEventListener("click", () => {
        this.saveMonitorSettings();
      });
    }

    // Data management
    const exportDataBtn = document.getElementById("export-data");
    if (exportDataBtn) {
      exportDataBtn.addEventListener("click", () => {
        this.exportData();
      });
    }

    const clearDuplicatesBtn = document.getElementById("clear-duplicates");
    if (clearDuplicatesBtn) {
      clearDuplicatesBtn.addEventListener("click", async () => {
        if (
          confirm(
            "Fix duplicate notices? This will clean up storage and may take a moment.",
          )
        ) {
          const button = document.getElementById("clear-duplicates");
          const originalText = button.textContent;
          button.textContent = "🔧 Fixing...";
          button.disabled = true;

          try {
            const result = await this.clearDuplicateNotices();
            if (result.success) {
              alert(
                `Successfully fixed duplicates!\n\nTotal unique notices: ${result.totalUnique}\nNotices with full content: ${result.withFullContent}`,
              );
            } else {
              alert(`Error fixing duplicates: ${result.error}`);
            }
          } catch (error) {
            alert(`Error fixing duplicates: ${error.message}`);
          } finally {
            button.textContent = originalText;
            button.disabled = false;
          }
        }
      });
    }

    const clearAllDataBtn = document.getElementById("clear-all-data");
    if (clearAllDataBtn) {
      clearAllDataBtn.addEventListener("click", () => {
        this.clearAllData();
      });
    }

    // Debug storage
    const debugStorageBtn = document.getElementById("debug-storage");
    if (debugStorageBtn) {
      debugStorageBtn.addEventListener("click", async () => {
        await this.debugStorage();
      });
    }

    // Force refresh
    const forceRefreshBtn = document.getElementById("force-refresh");
    if (forceRefreshBtn) {
      forceRefreshBtn.addEventListener("click", async () => {
        const button = document.getElementById("force-refresh");
        const originalText = button.textContent;
        button.textContent = "🔄 Refreshing...";
        button.disabled = true;

        await this.forceDataRefresh();

        setTimeout(() => {
          button.textContent = originalText;
          button.disabled = false;
        }, 5000);
      });
    }

    // Clear events button
    const clearEventsBtn = document.getElementById("clear-events");
    if (clearEventsBtn) {
      clearEventsBtn.addEventListener("click", () => {
        this.clearEvents();
      });
    }

    // Buttons rendered into innerHTML use data-action; extension pages can't run inline onclick handlers (CSP).
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-action]");
      if (!button) return;
      if (button.dataset.action === "open-notice-board") {
        window.open("https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp", "_blank");
      } else if (button.dataset.action === "force-refresh") {
        this.forceDataRefresh();
      }
    });

    // Add event listeners for inline buttons (in the no-data info panel)
    // These need to be added after the DOM is ready since the elements might not exist initially
    setTimeout(() => {
      const forceRefreshInline = document.getElementById(
        "force-refresh-inline",
      );
      const debugStorageInline = document.getElementById(
        "debug-storage-inline",
      );

      if (forceRefreshInline) {
        forceRefreshInline.addEventListener("click", async () => {
          const originalText = forceRefreshInline.textContent;
          forceRefreshInline.textContent = "🔄 Refreshing...";
          forceRefreshInline.disabled = true;

          await this.forceDataRefresh();

          setTimeout(() => {
            forceRefreshInline.textContent = originalText;
            forceRefreshInline.disabled = false;
          }, 5000);
        });
      }

      if (debugStorageInline) {
        debugStorageInline.addEventListener("click", async () => {
          await this.debugStorage();
        });
      }
    }, 100);
  }

  switchTab(tabName) {
    // Update tab buttons
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.classList.remove("active");
    });
    const activeTab = document.querySelector(`[data-tab="${tabName}"]`);
    if (activeTab) {
      activeTab.classList.add("active");
    }

    // Update sections
    document.querySelectorAll(".section").forEach((section) => {
      section.classList.remove("active");
    });
    const activeSection = document.getElementById(`${tabName}-section`);
    if (activeSection) {
      activeSection.classList.add("active");
    }
  }

  async loadData() {
    try {
      // Load notices from extension
      const noticesData = await chrome.storage.local.get([
        "lastNotices",
        "fullNoticesCache",
        "isMonitoring",
        "refreshInterval",
      ]);

      // Debug: Log what we found in storage
      console.group("🔍 Loading Notice Data");
      console.log("Raw storage data:", noticesData);
      console.log("lastNotices exists:", !!noticesData.lastNotices);
      console.log("fullNoticesCache exists:", !!noticesData.fullNoticesCache);
      console.log("isMonitoring:", noticesData.isMonitoring);
      console.log("refreshInterval:", noticesData.refreshInterval);

      // Check if monitoring is active - if not, show appropriate message
      if (!noticesData.isMonitoring) {
        console.warn(
          "⚠️ Monitoring is not active - no new notices will be fetched",
        );
      }

      if (noticesData.lastNotices) {
        const lastNoticesArray = Object.values(noticesData.lastNotices);
        console.log("lastNotices count:", lastNoticesArray.length);
        console.log("lastNotices keys:", Object.keys(noticesData.lastNotices));
        if (lastNoticesArray.length > 0) {
          console.log("Sample lastNotice:", lastNoticesArray[0]);
          console.log(
            "Sample notice uniqueKey:",
            lastNoticesArray[0].uniqueKey,
          );
          console.log("Sample notice id:", lastNoticesArray[0].id);
        }
      }

      if (noticesData.fullNoticesCache) {
        const fullCacheArray = Object.values(noticesData.fullNoticesCache);
        console.log("fullNoticesCache count:", fullCacheArray.length);
        console.log(
          "fullNoticesCache keys:",
          Object.keys(noticesData.fullNoticesCache),
        );
        if (fullCacheArray.length > 0) {
          console.log("Sample cached notice:", fullCacheArray[0]);
        }
      }

      // Initialize notices array
      this.notices = [];

      // Create a comprehensive map to track all notices and avoid duplicates
      const noticeMap = new Map();

      // First, load lastNotices (primary source)
      if (
        noticesData.lastNotices &&
        Object.keys(noticesData.lastNotices).length > 0
      ) {
        console.log("📋 Processing lastNotices...");
        const lastNotices = Object.values(noticesData.lastNotices);
        console.log(
          `Processing ${lastNotices.length} notices from lastNotices`,
        );

        lastNotices.forEach((notice, index) => {
          try {
            // Debug each notice
            if (index < 3) {
              console.log(`Notice ${index}:`, {
                id: notice.id,
                title: notice.title?.substring(0, 50),
                uniqueKey: notice.uniqueKey,
                dateTime: notice.dateTime,
              });
            }

            // Create a robust unique identifier
            const primaryKey =
              notice.uniqueKey ||
              notice.id ||
              `${notice.title}-${notice.dateTime}`;

            // Also create alternative keys to catch potential duplicates
            const alternativeKeys = [
              notice.id && `id-${notice.id}`,
              notice.title &&
                notice.dateTime &&
                `title-${notice.title}-${notice.dateTime}`,
              notice.uniqueKey && `uk-${notice.uniqueKey}`,
            ].filter(Boolean);

            // Check if this notice already exists under any key
            let existingNotice = null;
            for (const key of [primaryKey, ...alternativeKeys]) {
              if (noticeMap.has(key)) {
                existingNotice = noticeMap.get(key);
                break;
              }
            }

            if (!existingNotice) {
              // New notice - add it with all possible keys pointing to the same notice
              noticeMap.set(primaryKey, notice);
              alternativeKeys.forEach((key) => noticeMap.set(key, notice));
            } else {
              console.log(
                `Duplicate notice found: ${notice.title?.substring(0, 30)}...`,
              );
            }
          } catch (error) {
            console.error(`Error processing notice ${index}:`, error, notice);
          }
        });
        console.log(
          `Added ${noticeMap.size} entries to noticeMap from lastNotices`,
        );
      } else {
        console.warn(
          "⚠️ No lastNotices found in storage or lastNotices is empty",
        );
      }

      // Then, merge fullNoticesCache (secondary source with full content)
      if (noticesData.fullNoticesCache) {
        const fullNoticesCache = Object.values(noticesData.fullNoticesCache);
        fullNoticesCache.forEach((cachedNotice) => {
          const primaryKey =
            cachedNotice.uniqueKey ||
            cachedNotice.id ||
            `${cachedNotice.title}-${cachedNotice.dateTime}`;

          const alternativeKeys = [
            cachedNotice.id && `id-${cachedNotice.id}`,
            cachedNotice.title &&
              cachedNotice.dateTime &&
              `title-${cachedNotice.title}-${cachedNotice.dateTime}`,
            cachedNotice.uniqueKey && `uk-${cachedNotice.uniqueKey}`,
          ].filter(Boolean);

          // Check if this notice already exists
          let existingNotice = null;
          let existingKey = null;
          for (const key of [primaryKey, ...alternativeKeys]) {
            if (noticeMap.has(key)) {
              existingNotice = noticeMap.get(key);
              existingKey = key;
              break;
            }
          }

          if (existingNotice) {
            // Merge full content into existing notice
            if (cachedNotice.fullContent && !existingNotice.fullContent) {
              const mergedNotice = {
                ...existingNotice,
                fullContent: cachedNotice.fullContent,
                contentFetched: cachedNotice.contentFetched,
              };
              // Update all keys to point to the merged notice
              [primaryKey, ...alternativeKeys, existingKey].forEach((key) => {
                if (key) noticeMap.set(key, mergedNotice);
              });
            }
          } else {
            // New notice from cache only
            noticeMap.set(primaryKey, cachedNotice);
            alternativeKeys.forEach((key) => noticeMap.set(key, cachedNotice));
          }
        });
      }

      // Extract unique notices from the map
      const uniqueNoticesSet = new Set();
      const allMapEntries = Array.from(noticeMap.entries());
      console.log(`Total noticeMap entries: ${allMapEntries.length}`);

      noticeMap.forEach((notice, key) => {
        uniqueNoticesSet.add(notice);
      });

      // Convert to array
      let allNotices = Array.from(uniqueNoticesSet);

      // Filter to only show notices from the last 7 days
      const oneWeekAgo = new Date();
      oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

      const recentNotices = allNotices.filter((notice) => {
        if (!notice.dateTime) return true; // Keep notices without dates

        try {
          // Parse date format: "04-02-2026 09:57"
          const parts = notice.dateTime.split(" ")[0].split("-");
          if (parts.length === 3) {
            const noticeDate = new Date(parts[2], parts[1] - 1, parts[0]);
            return noticeDate >= oneWeekAgo;
          }
        } catch (e) {
          return true; // Keep on parse error
        }
        return true;
      });

      if (recentNotices.length === 0 && allNotices.length > 0) {
        console.warn(
          "⚠️ No notices in the last 7 days - showing all notices instead",
        );
        this.notices = allNotices;
      } else {
        this.notices = recentNotices;
      }

      console.log(
        `📅 Filtered to ${this.notices.length} notices from the last 7 days (from ${allNotices.length} total)`,
      );

      // Debug: Log final results
      console.log(
        `✅ Processing complete: ${this.notices.length} unique notices`,
      );

      if (this.notices.length > 0) {
        console.log("Sample notice structure:", this.notices[0]);
        console.log(
          "All notice IDs:",
          this.notices.slice(0, 5).map((n) => n.id || "no-id"),
        );
        console.log(
          "All notice titles (first 50 chars):",
          this.notices
            .slice(0, 3)
            .map((n) => n.title?.substring(0, 50) || "no-title"),
        );
      } else {
        console.error("❌ CRITICAL: No notices found in storage!");
        console.log("🔍 Storage keys available:", Object.keys(noticesData));

        // If no notices found but storage exists, there might be a data format issue
        if (noticesData.lastNotices) {
          console.log(
            "🔍 lastNotices structure:",
            typeof noticesData.lastNotices,
          );
          console.log(
            "🔍 lastNotices keys:",
            Object.keys(noticesData.lastNotices),
          );
          const firstKey = Object.keys(noticesData.lastNotices)[0];
          if (firstKey) {
            console.log(
              "🔍 Sample notice at first key:",
              noticesData.lastNotices[firstKey],
            );
          }
        }
      }
      console.groupEnd();

      console.log(`Final result: Loaded ${this.notices.length} unique notices`);

      // If no notices found, try to trigger a background refresh
      if (this.notices.length === 0) {
        console.warn(
          "🔄 No notices found - attempting to trigger background refresh...",
        );

        try {
          // Check background script status first
          const statusResponse = await chrome.runtime.sendMessage({
            action: "getStatus",
          });
          console.log("Background script status:", statusResponse);

          if (statusResponse) {
            if (!statusResponse.isMonitoring) {
              console.log("📡 Starting monitoring...");
              await chrome.runtime.sendMessage({ action: "startMonitoring" });
            }

            // Trigger immediate check
            console.log("🔍 Triggering immediate check...");
            await chrome.runtime.sendMessage({ action: "checkNow" });

            // Show user feedback
            this.showNoDataMessage(true);
          } else {
            console.error("❌ Could not communicate with background script");
            this.showNoDataMessage(false);
          }
        } catch (error) {
          console.error("Error triggering background refresh:", error);
          this.showNoDataMessage(false);
        }
      }

      // Debug: analyze notice data to identify any issues
      this.debugNoticeData();
    } catch (error) {
      console.error("Error loading data:", error);
      this.notices = [];
    }
  }

  // Debug helper to analyze notice data structure
  debugNoticeData() {
    if (this.notices.length === 0) {
      console.log("📊 No notices to debug");
      return;
    }

    console.group("📊 Notice Data Analysis");
    console.log(`Total notices: ${this.notices.length}`);

    // Sample the first few notices
    const sample = this.notices.slice(0, 3);
    sample.forEach((notice, i) => {
      console.log(`Notice ${i + 1}:`, {
        id: notice.id,
        title: notice.title?.substring(0, 50),
        type: notice.type,
        category: notice.category,
        dateTime: notice.dateTime,
        hasContent: !!notice.content,
        contentLength: notice.content?.length || 0,
        hasAttachments: notice.hasAttachments,
      });
    });

    console.groupEnd();
  }

  async refreshData() {
    try {
      const container = document.getElementById("notices-list");
      const loadingBannerId = "notices-loading-banner";
      let usedBanner = false;

      if (container) {
        const hasContent = container.innerHTML.trim().length > 0;
        if (hasContent && this.notices.length > 0) {
          if (!document.getElementById(loadingBannerId)) {
            const banner = document.createElement("div");
            banner.id = loadingBannerId;
            banner.className = "sort-indicator";
            banner.textContent =
              "🔄 Updating full notice content in background...";
            container.prepend(banner);
          }
          usedBanner = true;
        } else {
          // Show loading indicator when no data is rendered yet
          container.innerHTML = `
            <div class="empty-state">
              <h3>🔄 Loading Full Notice Content...</h3>
              <p>Fetching complete details for all notices. This may take a moment.</p>
            </div>
          `;
        }
      }

      let completed = false;
      const finalize = () => {
        if (usedBanner) {
          const banner = document.getElementById(loadingBannerId);
          if (banner) banner.remove();
        }
      };

      const handleResponse = async (response) => {
        if (completed) return;
        completed = true;
        try {
          if (response && response.success) {
            await this.loadData();
            this.updateStats();
            this.renderNotices();
          } else {
            await this.loadData();
            this.updateStats();
            this.renderNotices();
          }
        } finally {
          finalize();
        }
      };

      const timeoutId = setTimeout(() => {
        console.warn("⏱️ Full notice refresh timed out, rendering cached data");
        handleResponse(null);
      }, 20000);

      // Send message to background script to fetch full notices by default
      if (chrome.runtime) {
        chrome.runtime.sendMessage(
          { action: "fetchFullNotices" },
          async (response) => {
            clearTimeout(timeoutId);
            if (chrome.runtime.lastError) {
              console.warn(
                "Full notices fetch failed:",
                chrome.runtime.lastError.message,
              );
            }
            await handleResponse(response);
          },
        );
      } else {
        clearTimeout(timeoutId);
        await handleResponse(null);
      }
    } catch (error) {
      console.error("Error refreshing data:", error);
      await this.loadData();
      this.updateStats();
      this.renderNotices();
    }
  }

  updateStats() {
    const totalNoticesEl = document.getElementById("total-notices");
    if (totalNoticesEl) {
      totalNoticesEl.textContent = this.notices.length;
    }

    // Count urgent notices
    const urgentCount = this.notices.filter((notice) => {
      const urgency = this.calculateUrgency(notice);
      return urgency.level !== "none" && urgency.level !== "expired";
    }).length;

    const urgentNoticesEl = document.getElementById("urgent-notices");
    if (urgentNoticesEl) {
      urgentNoticesEl.textContent = urgentCount;
    }

    // Update job stats
    const totalJobsEl = document.getElementById("total-jobs");
    if (totalJobsEl) {
      totalJobsEl.textContent = this.jobs.length;
    }
  }

  // Show or hide the no-data message safely
  showNoDataMessage(isRefreshing) {
    const noDataInfo = document.getElementById("no-data-info");
    if (!noDataInfo) return;

    noDataInfo.style.display = "block";

    if (isRefreshing) {
      const heading = noDataInfo.querySelector("h3");
      const paragraph = noDataInfo.querySelector("p");
      if (heading) {
        heading.textContent = "🔄 Fetching Notice Data...";
      }
      if (paragraph) {
        paragraph.textContent =
          "The extension is refreshing data in the background. Please wait a moment and try Refresh.";
      }
    }
  }

  renderNotices() {
    const container = document.getElementById("notices-list");
    const filteredNotices = this.filterNotices();

    if (!container) {
      console.warn("Notices container not found");
      return;
    }

    // Show info panel if no data at all
    if (this.notices.length === 0) {
      container.innerHTML = `
        <div class="card" style="background: rgba(255, 193, 7, 0.1); border-left: 4px solid #ffc107;">
          <h3>📋 No Notice Data Found</h3>
          <p>The extension hasn't collected any notice data yet. Here's what to do:</p>
          <ol>
            <li><strong>Open the CDC Notice Board:</strong> Visit <a href="https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp" target="_blank" style="color:#64b5f6;">CDC Notice Board</a> and log in</li>
            <li><strong>Start Monitoring:</strong> Click the extension icon and click "Start Monitoring"</li>
            <li><strong>Force Refresh:</strong> Click the "🔄 Refresh" button above, or go to Settings → Force Refresh</li>
          </ol>
          <div style="margin-top: 15px; display:flex; gap:10px; flex-wrap:wrap;">
            <button class="btn btn-primary" data-action="open-notice-board">🌐 Open Notice Board</button>
            <button class="btn btn-secondary" data-action="force-refresh">🚀 Force Refresh</button>
          </div>
        </div>
      `;
      return;
    }

    if (filteredNotices.length === 0) {
      container.innerHTML = `
                <div class="empty-state">
                    <h3>📢 No Notices Found</h3>
                    <p>No notices match your current filters.</p>
                </div>
            `;
      return;
    }

    // Count urgent notices
    const urgentCount = filteredNotices.filter((notice) => {
      const urgency = this.calculateUrgency(notice);
      return urgency.level !== "none" && urgency.level !== "expired";
    }).length;

    const sortIndicator =
      urgentCount > 0
        ? `<div class="sort-indicator">
           📋 Showing ${filteredNotices.length} notices sorted by urgency & notice time (${urgentCount} urgent)
         </div>`
        : `<div class="sort-indicator">
           📋 Showing ${filteredNotices.length} notices sorted by notice time (newest first)
         </div>`;

    container.innerHTML =
      sortIndicator +
      filteredNotices.map((notice) => this.createNoticeCard(notice)).join("");
  }

  filterNotices() {
    return this.notices
      .filter((notice) => {
        const matchesSearch =
          !this.filters.notices.search ||
          (notice.title &&
            notice.title
              .toLowerCase()
              .includes(this.filters.notices.search.toLowerCase())) ||
          (notice.content &&
            notice.content
              .toLowerCase()
              .includes(this.filters.notices.search.toLowerCase()));

        let matchesType = true;
        // Only filter by type if it's set and not "all" or empty
        if (
          this.filters.notices.type &&
          this.filters.notices.type !== "all" &&
          this.filters.notices.type !== ""
        ) {
          if (this.filters.notices.type === "Event") {
            matchesType =
              notice.isEvent || this.isEventNotice(notice.content || "");
          } else {
            // Check if the notice contains the selected type
            const noticeTypes = this.detectNoticeType(notice);
            matchesType = noticeTypes.includes(this.filters.notices.type);
          }
        }

        return matchesSearch && matchesType;
      })
      .sort((a, b) => {
        // First sort by urgency (critical first, then high, medium, low, none)
        const urgencyA = this.calculateUrgency(a);
        const urgencyB = this.calculateUrgency(b);

        const urgencyOrder = {
          critical: 4,
          high: 3,
          medium: 2,
          low: 1,
          none: 0,
          expired: -1,
        };
        const urgencyDiff =
          urgencyOrder[urgencyB.level] - urgencyOrder[urgencyA.level];

        if (urgencyDiff !== 0) {
          return urgencyDiff;
        }

        // Then sort by notice time, newest first
        // Use the parsed timestamp property first, then fall back to parsing the raw string
        const timeA =
          a.timestamp ||
          this.parseNoticeTimeString(a.dateTime || a.DateTime || a.noticeTime);
        const timeB =
          b.timestamp ||
          this.parseNoticeTimeString(b.dateTime || b.DateTime || b.noticeTime);

        return timeB - timeA;
      });
  }

  createNoticeCard(notice) {
    // Format the notice time better for display
    let noticeTime = "Unknown";

    if (notice.timestamp) {
      noticeTime = this.formatDateDDMMYYYY(notice.timestamp);
    } else if (notice.dateTime) {
      const parsed = this.parseNoticeTimeString(notice.dateTime);
      noticeTime =
        parsed.getTime() !== 0
          ? this.formatDateDDMMYYYY(parsed)
          : notice.dateTime;
    } else if (notice.DateTime) {
      const parsed = this.parseNoticeTimeString(notice.DateTime);
      noticeTime =
        parsed.getTime() !== 0
          ? this.formatDateDDMMYYYY(parsed)
          : notice.DateTime;
    } else if (notice.noticeTime) {
      const parsed = this.parseNoticeTimeString(notice.noticeTime);
      noticeTime =
        parsed.getTime() !== 0
          ? this.formatDateDDMMYYYY(parsed)
          : notice.noticeTime;
    }

    const isEvent = notice.isEvent || this.isEventNotice(notice.content || "");

    // Calculate urgency based on deadlines in content
    const urgency = this.calculateUrgency(notice);
    const urgencyDisplay = this.getUrgencyDisplay(urgency);

    // Detect notice types
    const noticeTypes = this.detectNoticeType(notice);
    const primaryType = noticeTypes[0] || "General Notice";

    // Get full content if available, otherwise use truncated content
    const fullContent = notice.fullContent || notice.content || "";
    const hasFullContent =
      notice.fullContent &&
      notice.fullContent.length > (notice.content || "").length;

    // Always show full content without truncation
    const displayContent = fullContent;

    // Generate CSS class for card based on primary type
    const typeClass = primaryType.toLowerCase().replace(/[^a-z0-9]/g, "-");

    return `
            <div class="card notice-card ${
              urgency.level !== "none"
                ? "urgent-notice urgency-" + urgency.level
                : ""
            } type-${typeClass}" data-notice-id="${
              notice.id || notice.uniqueKey || Math.random()
            }">
                <div class="card-header">
                    <h3 class="card-title">${this.escapeHtml(
                      notice.title || notice.subject || "Untitled Notice",
                    )}</h3>
                    
                    <div class="notice-types-row">
                        ${this.generateNoticeTypeBadges(noticeTypes)}
                    </div>
                    
                    <div class="notice-status-row">
                        ${
                          urgencyDisplay
                            ? `<span class="urgency-badge urgency-${urgency.level}" style="background: ${urgencyDisplay.color}; color: white; padding: 4px 8px; font-size: 10px; border-radius: 12px; font-weight: 600; letter-spacing: 0.5px; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">
                                ${urgencyDisplay.icon} ${urgencyDisplay.text}
                               </span>`
                            : ""
                        }
                        ${
                          isEvent
                            ? '<span class="btn btn-primary" style="padding: 4px 8px; font-size: 11px;">📅 Event</span>'
                            : ""
                        }
                    </div>
                </div>
                
                <div class="card-meta">
                    <div class="meta-item date-time">
                        <span>⏰</span>
                        <span>${this.escapeHtml(noticeTime)}</span>
                    </div>
                    ${
                      notice.type
                        ? `<div class="meta-item type"><span>📋</span><span>${this.escapeHtml(
                            notice.type,
                          )}</span></div>`
                        : ""
                    }
                    ${
                      notice.company || notice.companyName
                        ? `<div class="meta-item company"><span>🏢</span><span>${this.escapeHtml(
                            notice.company || notice.companyName,
                          )}</span></div>`
                        : ""
                    }
                    ${
                      notice.category
                        ? `<div class="meta-item type"><span>🏷️</span><span>${this.escapeHtml(
                            notice.category,
                          )}</span></div>`
                        : ""
                    }
                    ${
                      notice.noticeBy
                        ? `<div class="meta-item"><span>👤</span><span>${this.escapeHtml(
                            notice.noticeBy,
                          )}</span></div>`
                        : ""
                    }
                </div>

                <div class="card-content full-content-display">
                    <div class="notice-content">
                        ${this.formatNoticeContentWithTypeHighlights(
                          displayContent,
                          noticeTypes,
                        )}
                    </div>
                </div>

                ${this.renderAttachmentsSection(notice)}

                <div class="card-actions">
                    ${
                      notice.link
                        ? `<a href="${notice.link}" target="_blank" class="btn btn-secondary">🔗 View Original</a>`
                        : ""
                    }
                </div>
            </div>
        `;
  }

  isEventNotice(content) {
    const eventKeywords = [
      "PPT",
      "Pre-Placement Talk",
      "Workshop",
      "Seminar",
      "Training",
      "Session",
      "scheduled",
      "zoom",
      "teams",
      "meet",
      "online",
      "Mode: Online",
      "Meeting ID",
      "Passcode",
      "Link:",
      "Time:",
      "Date:",
    ];

    return eventKeywords.some((keyword) =>
      content.toLowerCase().includes(keyword.toLowerCase()),
    );
  }

  // Calculate urgency based on notice content and deadlines
  calculateUrgency(notice) {
    const content = (notice.content || notice.fullContent || "").toLowerCase();
    const category = (notice.category || "").toLowerCase();
    const now = new Date();

    // Check for urgent keywords
    const urgentKeywords = [
      "urgent",
      "immediately",
      "asap",
      "deadline today",
      "last date today",
    ];
    const hasUrgentKeyword = urgentKeywords.some(
      (keyword) => content.includes(keyword) || category.includes(keyword),
    );

    // Check for deadline patterns (e.g., "deadline: 05-02-2026", "last date: 05 Feb")
    const deadlinePatterns = [
      /deadline[:\s]+(\d{1,2}[-\/]\d{1,2}[-\/]\d{4})/i,
      /last\s*date[:\s]+(\d{1,2}[-\/]\d{1,2}[-\/]\d{4})/i,
      /by\s+(\d{1,2}[-\/]\d{1,2}[-\/]\d{4})/i,
      /till\s+(\d{1,2}:\d{2}\s*[AP]M)/i,
      /before\s+(\d{1,2}:\d{2}\s*[AP]M)/i,
    ];

    let deadline = null;
    for (const pattern of deadlinePatterns) {
      const match = content.match(pattern);
      if (match) {
        try {
          const dateStr = match[1];
          const parts = dateStr.split(/[-\/]/);
          if (parts.length === 3) {
            deadline = new Date(parts[2], parts[1] - 1, parts[0]);
          }
        } catch (e) {
          // Ignore parse errors
        }
        break;
      }
    }

    // Parse notice date to check if it's recent
    let noticeDate = null;
    if (notice.dateTime) {
      const parts = notice.dateTime.split(" ")[0].split("-");
      if (parts.length === 3) {
        noticeDate = new Date(parts[2], parts[1] - 1, parts[0]);
      }
    }

    // Determine urgency level
    if (deadline) {
      const hoursUntilDeadline = (deadline - now) / (1000 * 60 * 60);
      if (hoursUntilDeadline < 0) {
        return { level: "expired", deadline, hoursUntil: hoursUntilDeadline };
      } else if (hoursUntilDeadline < 6) {
        return { level: "critical", deadline, hoursUntil: hoursUntilDeadline };
      } else if (hoursUntilDeadline < 24) {
        return { level: "high", deadline, hoursUntil: hoursUntilDeadline };
      } else if (hoursUntilDeadline < 72) {
        return { level: "medium", deadline, hoursUntil: hoursUntilDeadline };
      }
    }

    // Check if category indicates urgency
    if (category.includes("urgent") || hasUrgentKeyword) {
      return { level: "high", deadline: null, hoursUntil: null };
    }

    // Check if notice is very recent (within last 2 hours)
    if (noticeDate) {
      const hoursSincePosted = (now - noticeDate) / (1000 * 60 * 60);
      if (hoursSincePosted < 2) {
        return { level: "new", deadline: null, hoursUntil: null };
      }
    }

    return { level: "none", deadline: null, hoursUntil: null };
  }

  // Get display properties for urgency level
  getUrgencyDisplay(urgency) {
    const displays = {
      critical: { icon: "🔴", text: "CRITICAL", color: "#dc3545" },
      high: { icon: "🟠", text: "URGENT", color: "#fd7e14" },
      medium: { icon: "🟡", text: "SOON", color: "#ffc107" },
      new: { icon: "🆕", text: "NEW", color: "#17a2b8" },
      expired: { icon: "⚫", text: "EXPIRED", color: "#6c757d" },
      none: null,
    };

    return displays[urgency.level] || null;
  }

  // Render attachments section for a notice card
  renderAttachmentsSection(notice) {
    const attachments = notice.attachments || [];

    if (attachments.length === 0 && !notice.hasAttachments) {
      return "";
    }

    // If we have attachment metadata
    if (attachments.length > 0) {
      const attachmentItems = attachments
        .map((att) => {
          const icon = this.getAttachmentIcon(att.type);
          const fileName = att.name || "Download";

          return `
          <a href="${this.escapeHtml(att.url)}" target="_blank" class="attachment-item" title="Download ${fileName}">
            <span class="attachment-icon">${icon}</span>
            <span class="attachment-name">${this.escapeHtml(fileName)}</span>
            ${att.type ? `<span class="attachment-type">${att.type.toUpperCase()}</span>` : ""}
          </a>
        `;
        })
        .join("");

      return `
        <div class="attachments-section">
          <div class="attachments-header">
            <span class="attachments-icon">📎</span>
            <span class="attachments-title">Attachments (${attachments.length})</span>
          </div>
          <div class="attachments-list">
            ${attachmentItems}
          </div>
        </div>
      `;
    }

    // If we just know there are attachments but don't have details
    if (notice.hasAttachments) {
      return `
        <div class="attachments-section">
          <div class="attachments-header">
            <span class="attachments-icon">📎</span>
            <span class="attachments-title">Attachments Available</span>
          </div>
          <div class="attachments-list">
            <a href="${notice.link || "#"}" target="_blank" class="attachment-item">
              <span class="attachment-icon">📄</span>
              <span class="attachment-name">View Notice to Download</span>
            </a>
          </div>
        </div>
      `;
    }

    return "";
  }

  // Get icon for attachment type
  getAttachmentIcon(type) {
    const icons = {
      pdf: "📕",
      word: "📘",
      excel: "📗",
      powerpoint: "📙",
      image: "🖼️",
      archive: "📦",
      text: "📄",
      notice: "📋",
      file: "📁",
      unknown: "📎",
    };

    return icons[type] || icons.unknown;
  }

  async loadSettings() {
    try {
      const monitorConfig = await chrome.storage.local.get([
        "refreshInterval",
        "browserAlertsEnabled",
        "showRefreshNotifications",
      ]);
      document.getElementById("settings-interval").value =
        (monitorConfig.refreshInterval || 300000) / 60000;
      document.getElementById("settings-browser-alerts").checked =
        monitorConfig.browserAlertsEnabled !== false;
      document.getElementById("settings-refresh-notifications").checked =
        monitorConfig.showRefreshNotifications || false;
    } catch (error) {
      console.error("Error loading settings:", error);
    }
  }

  async saveMonitorSettings() {
    try {
      const interval =
        parseInt(document.getElementById("settings-interval").value) * 60000;
      const browserAlerts = document.getElementById(
        "settings-browser-alerts",
      ).checked;
      const refreshNotifications = document.getElementById(
        "settings-refresh-notifications",
      ).checked;

      // Send message to background script
      if (chrome.runtime) {
        chrome.runtime.sendMessage({
          action: "setInterval",
          minutes: interval / 60000,
        });

        chrome.runtime.sendMessage({
          action: "setBrowserAlerts",
          enabled: browserAlerts,
        });

        chrome.runtime.sendMessage({
          action: "setRefreshNotifications",
          enabled: refreshNotifications,
        });
      }

      alert("Monitor settings saved successfully!");
    } catch (error) {
      console.error("Error saving monitor settings:", error);
      alert("Error saving settings. Please try again.");
    }
  }

  exportData() {
    const data = {
      notices: this.notices,
      exportDate: new Date().toISOString(),
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cdc_notices_backup_${
      new Date().toISOString().split("T")[0]
    }.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async exportJobsXlsx() {
    const exportBtn = document.getElementById("export-jobs-xlsx");
    const originalText = exportBtn ? exportBtn.textContent : "";

    try {
      if (!window.XLSX) {
        alert("XLSX export library not loaded. Please reload the page.");
        return;
      }

      if (exportBtn) {
        exportBtn.textContent = "⏳ Preparing export...";
        exportBtn.disabled = true;
      }

      await this.fetchJobDetailsForList(this.jobs, {
        progressEl: exportBtn,
        label: "Exporting",
        silent: true,
      });

      await this.loadJobData();

      const rows = this.buildJobsExportRows(this.jobs);
      const worksheet = window.XLSX.utils.json_to_sheet(rows);
      const workbook = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(workbook, worksheet, "Jobs");

      const fileName = `cdc_jobs_export_${new Date().toISOString().split("T")[0]}.xlsx`;
      window.XLSX.writeFile(workbook, fileName);
    } catch (error) {
      console.error("Error exporting jobs:", error);
      alert("Error exporting jobs. Please try again.");
    } finally {
      if (exportBtn) {
        exportBtn.textContent = originalText;
        exportBtn.disabled = false;
      }
    }
  }

  buildJobsExportRows(jobs) {
    return (jobs || []).map((job) => {
      const row = {
        Company: job.companyName || job.company || job.title || "",
        Designation: job.designation || "",
        "Form Type": job.formType || job.jobType || "",
        "CTC / Stipend": job.stipend || job.ctc || "",
        Currency: job.currency || "",
        "Application Status": job.applicationStatus || "",
        "Resume Upload Start":
          job.resumeStartDate || job.resumedeadline_st || "",
        "Resume Upload End":
          job.resumeEndDate || job.resumedeadline || job.deadline || "",
        "Interview Date":
          job.interviewDate || job.interview_date_confirmed || "",
        "Required Skills": job.requiredSkills || "",
        "CGPA Criteria": job.cgpaCriteria || "",
        "Minimum CGPA": job.minimumCGPA || "",
        "Preferred Period": job.preferredPeriod || "",
        "PPO Provision": job.ppoProvision || "",
        "Tentative CTC for PPO": job.tentativeCTC || "",
        "Tentative PPO Date": job.tentativePPODate || "",
        Accommodation: job.accommodation || "",
        "Other Perks": job.otherPerks || "",
        "IP & Copyright": job.ipCopyright || "",
        "6 Month Interest": job.sixMonthInterest || "",
        "Joint Master Thesis": job.jointMasterThesis || "",
        "Medical Requirements": job.medicalRequirements || "",
        "Shortlist from Resumes": job.shortlistFromResumes || "",
        "Written Test": job.writtenTest || "",
        "Test Mode": job.testMode || "",
        "Additional Info": job.additionalInfo || "",
        Contract: job.contract || "",
        "Job Description":
          job.fullJobDescription || job.description || job.summary || "",
        "Details Link": job.moreDetailsLink || "",
      };

      // Append any extra parsed fields not already covered
      if (job._allParsedFields && typeof job._allParsedFields === "object") {
        const coveredLabels = new Set([
          "accommodation",
          "ppoProvision",
          "tentativeCTC",
          "tentativePPODate",
          "otherPerks",
          "ipCopyright",
          "preferredPeriod",
          "sixMonthInterest",
          "requiredSkills",
          "cgpaCriteria",
          "minimumCGPA",
          "jointMasterThesis",
          "medicalRequirements",
          "additionalInfo",
          "shortlistFromResumes",
          "writtenTest",
          "testMode",
        ]);
        for (const [label, value] of Object.entries(job._allParsedFields)) {
          if (value && !coveredLabels.has(label)) {
            const colName = label.length > 50 ? label.substring(0, 50) : label;
            if (!row[colName]) {
              row[colName] = value;
            }
          }
        }
      }

      return row;
    });
  }

  async clearAllData() {
    if (
      confirm("Are you sure you want to clear ALL data? This cannot be undone.")
    ) {
      this.notices = [];
      await chrome.storage.local.clear();
      await chrome.storage.sync.clear();
      this.updateStats();
      this.renderNotices();
      alert("All data has been cleared.");
    }
  }

  async clearEvents() {
    if (confirm("Are you sure you want to clear all events data?")) {
      try {
        // Remove event-related data from storage
        await chrome.storage.local.remove(["events", "savedEvents"]);
        alert("Events data has been cleared.");
        // Reload data
        await this.loadData();
        this.updateStats();
        this.renderNotices();
      } catch (error) {
        console.error("Error clearing events:", error);
        alert("Error clearing events: " + error.message);
      }
    }
  }

  // Method to clear duplicate notices and fix storage
  async clearDuplicateNotices() {
    try {
      console.log("Clearing duplicate notices...");

      // Get all storage data
      const data = await chrome.storage.local.get([
        "lastNotices",
        "fullNoticesCache",
      ]);

      // Create a comprehensive map to track unique notices
      const uniqueNoticesMap = new Map();

      // Process lastNotices
      if (data.lastNotices) {
        const lastNotices = Object.values(data.lastNotices);
        console.log(
          `Processing ${lastNotices.length} notices from lastNotices`,
        );

        lastNotices.forEach((notice) => {
          const uniqueId = this.generateUniqueId(notice);

          if (!uniqueNoticesMap.has(uniqueId)) {
            uniqueNoticesMap.set(uniqueId, {
              ...notice,
              sources: ["lastNotices"],
            });
          } else {
            const existing = uniqueNoticesMap.get(uniqueId);
            existing.sources.push("lastNotices");
            console.log(
              `Duplicate found in lastNotices: ${
                notice.title || notice.subject
              }`,
            );
          }
        });
      }

      // Process fullNoticesCache
      if (data.fullNoticesCache) {
        const fullNoticesCache = Object.values(data.fullNoticesCache);
        console.log(
          `Processing ${fullNoticesCache.length} notices from fullNoticesCache`,
        );

        fullNoticesCache.forEach((notice) => {
          const uniqueId = this.generateUniqueId(notice);

          if (!uniqueNoticesMap.has(uniqueId)) {
            uniqueNoticesMap.set(uniqueId, {
              ...notice,
              sources: ["fullNoticesCache"],
            });
          } else {
            const existing = uniqueNoticesMap.get(uniqueId);
            existing.sources.push("fullNoticesCache");

            // Merge full content if available
            if (notice.fullContent && !existing.fullContent) {
              existing.fullContent = notice.fullContent;
              existing.contentFetched = notice.contentFetched;
            }

            console.log(
              `Duplicate found in fullNoticesCache: ${
                notice.title || notice.subject
              }`,
            );
          }
        });
      }

      // Convert back to clean storage format
      const cleanLastNotices = {};
      const cleanFullNoticesCache = {};

      uniqueNoticesMap.forEach((notice) => {
        const storageKey = notice.uniqueKey || notice.id;

        // Store in lastNotices
        cleanLastNotices[storageKey] = {
          ...notice,
          sources: undefined, // Remove debug info
        };

        // Store in fullNoticesCache if it has full content
        if (notice.fullContent) {
          cleanFullNoticesCache[storageKey] = {
            ...notice,
            sources: undefined, // Remove debug info
          };
        }
      });

      // Save cleaned data
      await chrome.storage.local.set({
        lastNotices: cleanLastNotices,
        fullNoticesCache: cleanFullNoticesCache,
      });

      console.log(
        `Cleaned storage: ${
          Object.keys(cleanLastNotices).length
        } unique notices`,
      );
      console.log(
        `Full content cache: ${
          Object.keys(cleanFullNoticesCache).length
        } notices with full content`,
      );

      // Reload data
      await this.loadData();
      this.updateStats();
      this.renderNotices();

      return {
        success: true,
        totalUnique: Object.keys(cleanLastNotices).length,
        withFullContent: Object.keys(cleanFullNoticesCache).length,
      };
    } catch (error) {
      console.error("Error clearing duplicate notices:", error);
      return { success: false, error: error.message };
    }
  }

  // Helper method to generate a unique ID for a notice
  generateUniqueId(notice) {
    // Create a comprehensive unique identifier
    const id = notice.id || "no-id";
    const title = notice.title || notice.subject || "no-title";
    const dateTime = notice.dateTime || notice.DateTime || "no-datetime";
    const content = notice.content
      ? notice.content.substring(0, 100)
      : "no-content";

    // Create a hash-like string
    return `${id}-${title}-${dateTime}`
      .replace(/[^a-zA-Z0-9-]/g, "")
      .toLowerCase();
  }

  // Parse date strings like "04-02-2026 09:57" or "2026-02-04 09:57"
  parseNoticeTimeString(dateStr) {
    if (!dateStr) return new Date(0);
    try {
      // Try DD-MM-YYYY HH:MM format
      const match1 = dateStr.match(
        /(\d{1,2})-(\d{1,2})-(\d{4})\s+(\d{1,2}):(\d{2})/,
      );
      if (match1) {
        return new Date(
          parseInt(match1[3]),
          parseInt(match1[2]) - 1,
          parseInt(match1[1]),
          parseInt(match1[4]),
          parseInt(match1[5]),
        );
      }
      // Try YYYY-MM-DD HH:MM format
      const match2 = dateStr.match(
        /(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})/,
      );
      if (match2) {
        return new Date(
          parseInt(match2[1]),
          parseInt(match2[2]) - 1,
          parseInt(match2[3]),
          parseInt(match2[4]),
          parseInt(match2[5]),
        );
      }
      // Try DD-MM-YYYY (no time)
      const match3 = dateStr.match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
      if (match3) {
        return new Date(
          parseInt(match3[3]),
          parseInt(match3[2]) - 1,
          parseInt(match3[1]),
        );
      }
      // Try native Date.parse
      const d = new Date(dateStr);
      return isNaN(d.getTime()) ? new Date(0) : d;
    } catch (e) {
      return new Date(0);
    }
  }

  // Format a Date object or timestamp to "DD-MM-YYYY HH:MM"
  formatDateDDMMYYYY(dateOrTimestamp) {
    try {
      const d =
        dateOrTimestamp instanceof Date
          ? dateOrTimestamp
          : new Date(dateOrTimestamp);
      if (isNaN(d.getTime())) return String(dateOrTimestamp);
      const dd = String(d.getDate()).padStart(2, "0");
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const yyyy = d.getFullYear();
      const hh = String(d.getHours()).padStart(2, "0");
      const min = String(d.getMinutes()).padStart(2, "0");
      return `${dd}-${mm}-${yyyy} ${hh}:${min}`;
    } catch (e) {
      return String(dateOrTimestamp);
    }
  }

  escapeHtml(text) {
    if (!text) return "";
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  formatNoticeContent(content) {
    if (!content) return "";

    // Format content with proper line breaks and structure
    return content
      .replace(/\n\n/g, "</p><p>")
      .replace(/\n/g, "<br>")
      .replace(/^/, "<p>")
      .replace(/$/, "</p>");
  }

  async fetchFullContent(noticeId) {
    try {
      const button = event.target;
      const originalText = button.textContent;
      button.textContent = "⏳ Loading...";
      button.disabled = true;

      // Send message to background script to fetch full content for this notice
      if (chrome.runtime) {
        chrome.runtime.sendMessage(
          {
            action: "fetchSingleNoticeContent",
            noticeId: noticeId,
          },
          async (response) => {
            if (response && response.success) {
              // Reload the notices to get the updated content
              await this.loadData();
              this.renderNotices();
            } else {
              alert("Failed to fetch full content. Please try again.");
            }
            button.textContent = originalText;
            button.disabled = false;
          },
        );
      }
    } catch (error) {
      console.error("Error fetching full content:", error);
      event.target.textContent = "📄 Load Full Content";
      event.target.disabled = false;
    }
  }

  formatNoticeContentForDisplay(content) {
    if (!content) return "";

    // Enhanced formatting for better readability
    return (
      this.escapeHtml(content)
        .replace(/\n\s*\n/g, '</p><p style="margin: 10px 0;">')
        .replace(/\n/g, "<br>")
        .replace(/^/, '<p style="margin: 10px 0;">')
        .replace(/$/, "</p>")
        // Highlight common patterns
        .replace(
          /\b(Meeting ID|Passcode|Password|Link|Time|Date|Venue|Location):\s*/gi,
          "<strong>$1:</strong> ",
        )
        .replace(/\b(\d{1,2}:\d{2}\s*(?:AM|PM))/gi, "<strong>$1</strong>")
        .replace(
          /\b(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})/gi,
          "<strong>$1</strong>",
        )
    );
  }

  // Notice type detection and classification
  detectNoticeType(notice) {
    const content = (
      (notice.fullContent || notice.content || "") +
      " " +
      (notice.title || notice.subject || "")
    ).toLowerCase();

    // Define patterns for different notice types
    const typePatterns = {
      "CV Submission": [
        /cv\s+submission/i,
        /resume\s+submission/i,
        /submit\s+(?:your\s+)?cv/i,
        /submit\s+(?:your\s+)?resume/i,
        /cv\s+upload/i,
        /resume\s+upload/i,
        /biodata\s+submission/i,
        /application\s+submission/i,
        /profile\s+submission/i,
        /submit\s+profile/i,
        /submit\s+application/i,
        /cv\s+collection/i,
        /resume\s+collection/i,
        /upload\s+cv/i,
        /upload\s+resume/i,
      ],
      "Date Extension": [
        /date\s+(?:has\s+been\s+)?extended/i,
        /deadline\s+(?:has\s+been\s+)?extended/i,
        /extension\s+(?:of\s+)?date/i,
        /extension\s+(?:of\s+)?deadline/i,
        /last\s+date\s+extended/i,
        /submission\s+date\s+extended/i,
        /registration\s+date\s+extended/i,
        /extended\s+till/i,
        /new\s+(?:last\s+)?date/i,
        /revised\s+(?:last\s+)?date/i,
        /updated\s+(?:last\s+)?date/i,
        /postponed/i,
        /rescheduled/i,
      ],
      "PPT/Workshop/Seminar": [
        /ppt\b/i,
        /pre\s*placement\s*talk/i,
        /workshop/i,
        /seminar/i,
        /webinar/i,
        /training\s+session/i,
        /information\s+session/i,
        /orientation/i,
        /interaction\s+session/i,
        /company\s+presentation/i,
        /technical\s+session/i,
        /skill\s+development/i,
        /career\s+guidance/i,
        /guest\s+lecture/i,
        /industry\s+talk/i,
        /placement\s+talk/i,
        /session\s+on/i,
        /training\s+program/i,
      ],
      Urgent: [
        /urgent/i,
        /immediate/i,
        /asap/i,
        /immediately/i,
        /emergency/i,
        /important/i,
        /critical/i,
        /priority/i,
        /attention/i,
        /note\s*:/i,
        /alert/i,
        /notice/i,
        /reminder/i,
        /last\s+call/i,
        /final\s+call/i,
        /last\s+chance/i,
        /time\s+sensitive/i,
      ],
      "Placement Drive": [
        /placement\s+drive/i,
        /campus\s+placement/i,
        /recruitment\s+drive/i,
        /hiring\s+drive/i,
        /job\s+opening/i,
        /career\s+opportunity/i,
        /interview\s+process/i,
        /selection\s+process/i,
        /recruitment\s+process/i,
        /employment\s+opportunity/i,
        /vacancy/i,
        /position\s+available/i,
        /job\s+application/i,
        /career\s+fair/i,
      ],
      Internship: [
        /internship/i,
        /intern\s+(?:opportunity|program|position)/i,
        /summer\s+internship/i,
        /winter\s+internship/i,
        /training\s+(?:opportunity|program)/i,
        /industrial\s+training/i,
        /project\s+work/i,
        /practical\s+training/i,
        /work\s+experience/i,
        /apprenticeship/i,
      ],
      Scholarship: [
        /scholarship/i,
        /financial\s+aid/i,
        /fellowship/i,
        /grant/i,
        /stipend/i,
        /funding\s+opportunity/i,
        /educational\s+loan/i,
        /merit\s+scholarship/i,
        /need\s+based\s+scholarship/i,
        /research\s+fellowship/i,
      ],
      "Exam/Test": [
        /exam(?:ination)?/i,
        /test/i,
        /quiz/i,
        /assessment/i,
        /evaluation/i,
        /aptitude\s+test/i,
        /written\s+test/i,
        /online\s+test/i,
        /screening\s+test/i,
        /entrance\s+(?:exam|test)/i,
        /competitive\s+exam/i,
        /mock\s+test/i,
        /practice\s+test/i,
      ],
      Registration: [
        /registration/i,
        /register\s+(?:for|now)/i,
        /sign\s+up/i,
        /enroll(?:ment)?/i,
        /apply\s+(?:for|now)/i,
        /application\s+(?:open|form)/i,
        /nomination/i,
        /participation/i,
        /joining/i,
        /admission/i,
      ],
      "Result/Update": [
        /result/i,
        /update/i,
        /announcement/i,
        /list\s+(?:of|published)/i,
        /selected\s+(?:candidates|students)/i,
        /shortlisted/i,
        /qualified/i,
        /status\s+update/i,
        /outcome/i,
        /decision/i,
        /notification/i,
        /published/i,
        /released/i,
      ],
    };

    // Check for multiple types and return the most relevant ones
    const detectedTypes = [];

    for (const [type, patterns] of Object.entries(typePatterns)) {
      for (const pattern of patterns) {
        if (pattern.test(content)) {
          detectedTypes.push(type);
          break; // Found a match for this type, move to next type
        }
      }
    }

    // Handle special cases and prioritization
    if (detectedTypes.length === 0) {
      // Check for general patterns
      if (/(?:company|organization|firm)/.test(content)) {
        detectedTypes.push("Company Notice");
      } else if (/(?:student|academic|college|university)/.test(content)) {
        detectedTypes.push("Academic Notice");
      } else {
        detectedTypes.push("General Notice");
      }
    }

    // If multiple types detected, prioritize based on urgency and importance
    if (detectedTypes.length > 1) {
      const priorityOrder = [
        "Urgent",
        "Date Extension",
        "CV Submission",
        "Placement Drive",
        "Exam/Test",
        "PPT/Workshop/Seminar",
        "Internship",
        "Registration",
        "Result/Update",
        "Scholarship",
        "Academic Notice",
        "Company Notice",
        "General Notice",
      ];

      // Sort by priority and return top 2 types
      detectedTypes.sort((a, b) => {
        const indexA = priorityOrder.indexOf(a);
        const indexB = priorityOrder.indexOf(b);
        return (indexA === -1 ? 999 : indexA) - (indexB === -1 ? 999 : indexB);
      });

      return detectedTypes.slice(0, 2);
    }

    return detectedTypes;
  }

  // Get display properties for notice types
  getNoticeTypeDisplay(type) {
    const typeDisplays = {
      "CV Submission": {
        icon: "📄",
        color: "#2196F3",
        bgColor: "rgba(33, 150, 243, 0.1)",
        description: "CV/Resume submission required",
      },
      "Date Extension": {
        icon: "📅",
        color: "#FF9800",
        bgColor: "rgba(255, 152, 0, 0.1)",
        description: "Deadline has been extended",
      },
      "PPT/Workshop/Seminar": {
        icon: "🎓",
        color: "#4CAF50",
        bgColor: "rgba(76, 175, 80, 0.1)",
        description: "Educational session or presentation",
      },
      Urgent: {
        icon: "🚨",
        color: "#F44336",
        bgColor: "rgba(244, 67, 54, 0.1)",
        description: "Requires immediate attention",
      },
      "Placement Drive": {
        icon: "💼",
        color: "#9C27B0",
        bgColor: "rgba(156, 39, 176, 0.1)",
        description: "Job placement opportunity",
      },
      Internship: {
        icon: "🎯",
        color: "#00BCD4",
        bgColor: "rgba(0, 188, 212, 0.1)",
        description: "Internship opportunity",
      },
      Scholarship: {
        icon: "🏆",
        color: "#FFC107",
        bgColor: "rgba(255, 193, 7, 0.1)",
        description: "Scholarship or financial aid",
      },
      "Exam/Test": {
        icon: "📝",
        color: "#E91E63",
        bgColor: "rgba(233, 30, 99, 0.1)",
        description: "Examination or test",
      },
      Registration: {
        icon: "✍️",
        color: "#607D8B",
        bgColor: "rgba(96, 125, 139, 0.1)",
        description: "Registration or application",
      },
      "Result/Update": {
        icon: "📊",
        color: "#795548",
        bgColor: "rgba(121, 85, 72, 0.1)",
        description: "Results or status update",
      },
      "Academic Notice": {
        icon: "🎓",
        color: "#3F51B5",
        bgColor: "rgba(63, 81, 181, 0.1)",
        description: "Academic related notice",
      },
      "Company Notice": {
        icon: "🏢",
        color: "#009688",
        bgColor: "rgba(0, 150, 136, 0.1)",
        description: "Company related notice",
      },
      "General Notice": {
        icon: "📋",
        color: "#757575",
        bgColor: "rgba(117, 117, 117, 0.1)",
        description: "General information",
      },
    };

    return (
      typeDisplays[type] || {
        icon: "📋",
        color: "#757575",
        bgColor: "rgba(117, 117, 117, 0.1)",
        description: "General notice",
      }
    );
  }

  // Generate HTML for notice type badges
  generateNoticeTypeBadges(types) {
    if (!types || types.length === 0) return "";

    return types
      .map((type) => {
        const display = this.getNoticeTypeDisplay(type);
        return `
        <span class="notice-type-badge" 
              style="background: ${display.bgColor}; 
                     color: ${display.color}; 
                     border: 1px solid ${display.color}30;
                     padding: 4px 8px; 
                     font-size: 11px; 
                     border-radius: 12px; 
                     font-weight: 600; 
                     letter-spacing: 0.5px;
                     margin: 2px;
                     display: inline-flex;
                     align-items: center;
                     gap: 4px;
                     box-shadow: 0 2px 4px rgba(0,0,0,0.1);" 
              title="${display.description}">
          ${display.icon} ${type}
        </span>
      `;
      })
      .join("");
  }

  // Simplified content formatting with reduced clutter
  formatNoticeContentWithTypeHighlights(content, types) {
    if (!content) return "";

    let formattedContent = content;

    // MINIMAL processing - keep original HTML structure as much as possible
    // Only escape dangerous HTML but preserve <br> tags and basic formatting
    formattedContent = formattedContent
      // Replace dangerous HTML tags but keep <br>
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<iframe[^>]*>[\s\S]*?<\/iframe>/gi, "")
      // Keep <br> tags, <b>, <strong>, <i>, <em> tags
      .replace(/<(?!\/?(br|b|strong|i|em)\b)[^>]+>/gi, "")
      // Convert newlines to <br> tags for HTML display
      .replace(/\n/g, "<br>")
      // Normalize <br> tags
      .replace(/<br\s*\/?>/gi, "<br>");

    // Apply minimal highlighting for critical information only
    formattedContent = formattedContent
      // Highlight dates and times with subtle styling
      .replace(
        /\b(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})\b/gi,
        '<span style="color: #2196f3; font-weight: 500;">$1</span>',
      )
      .replace(
        /\b(\d{1,2}:\d{2}\s*(?:AM|PM))\b/gi,
        '<span style="color: #2196f3; font-weight: 500;">$1</span>',
      )
      // Highlight meeting/event details without excessive styling
      .replace(
        /\b(Meeting ID|Passcode|Password|Link|Venue|Location):\s*/gi,
        "<strong>$1:</strong> ",
      )
      // Highlight urgent keywords with subtle red color
      .replace(
        /\b(Urgent|Important|Immediate|ASAP|Critical|Priority|Deadline|Last Date)\b/gi,
        '<span style="color: #f44336; font-weight: 600;">$1</span>',
      )
      // Highlight action words with simple bold
      .replace(
        /\b(Submit|Upload|Apply|Register|Join|Attend)\b/gi,
        "<strong>$1</strong>",
      );

    // Wrap in a div that preserves whitespace and formatting
    formattedContent = `<div style='white-space: pre-wrap; line-height: 1.6;'>${formattedContent}</div>`;

    return formattedContent;
  }

  // Comprehensive debug function to test the complete pipeline
  async debugCompletePipeline() {
    try {
      console.group("🔧 COMPLETE PIPELINE DEBUG");

      // 1. Test background script flow with page analysis
      console.log(
        "1️⃣ Testing background script complete flow with page analysis...",
      );
      const bgResult = await chrome.runtime.sendMessage({
        action: "debugCompleteFlowWithPageAnalysis",
      });
      console.log("Background script debug result:", bgResult);

      // 2. Test storage after background processing
      console.log("2️⃣ Testing storage state...");
      const storageResult = await this.debugStorage();

      // 3. Test data loading
      console.log("3️⃣ Testing data loading...");
      const oldNoticesCount = this.notices.length;
      await this.loadData();
      console.log(
        `Data loading: ${oldNoticesCount} -> ${this.notices.length} notices`,
      );

      // 4. Test rendering
      console.log("4️⃣ Testing rendering...");
      const container = document.getElementById("notices-list");
      const oldHTML = container.innerHTML;
      this.renderNotices();
      const newHTML = container.innerHTML;
      console.log(`Rendering: HTML changed = ${oldHTML !== newHTML}`);

      // 5. Summary
      console.log("📊 SUMMARY:");
      console.log(`- Background API successful: ${bgResult?.success}`);
      console.log(
        `- Notices in background: ${bgResult?.result?.noticeCount || 0}`,
      );
      console.log(
        `- Notices in storage: ${
          Object.keys(storageResult?.lastNotices || {}).length
        }`,
      );
      console.log(`- Notices loaded in UI: ${this.notices.length}`);
      console.log(`- Notices rendered: ${this.filterNotices().length}`);

      if (this.notices.length === 0) {
        console.error(
          "🚨 ISSUE: No notices in UI despite background processing",
        );

        // Check for data format issues
        if (storageResult?.lastNotices) {
          const firstKey = Object.keys(storageResult.lastNotices)[0];
          if (firstKey) {
            console.log(
              "🔍 Sample storage notice:",
              storageResult.lastNotices[firstKey],
            );
          }
        }
      }

      console.log("✅ Complete pipeline debug finished");
    } catch (error) {
      console.error("❌ Pipeline debug failed:", error);
    } finally {
      console.groupEnd();
    }
  }

  // Debug function to check what's in storage
  async debugStorage() {
    try {
      console.group("🔍 Storage Debug");

      // Get all storage data
      const allData = await chrome.storage.local.get(null);
      console.log("All storage keys:", Object.keys(allData));
      console.log("All storage data:", allData);

      // Check specific keys
      const keys = [
        "lastNotices",
        "fullNoticesCache",
        "isMonitoring",
        "refreshInterval",
      ];
      for (const key of keys) {
        if (allData[key]) {
          console.log(`✅ ${key}:`, allData[key]);
          if (key === "lastNotices" && typeof allData[key] === "object") {
            console.log(
              `   - lastNotices count: ${Object.keys(allData[key]).length}`,
            );
          }
          if (key === "fullNoticesCache" && typeof allData[key] === "object") {
            console.log(
              `   - fullNoticesCache count: ${Object.keys(allData[key]).length}`,
            );
          }
        } else {
          console.log(`❌ ${key}: not found`);
        }
      }

      console.groupEnd();
      return allData;
    } catch (error) {
      console.error("Error debugging storage:", error);
      return null;
    }
  }

  // Force data refresh from background script
  async forceDataRefresh() {
    try {
      console.log("🔄 Forcing data refresh from background script...");

      // First check if monitoring is active
      const response = await chrome.runtime.sendMessage({
        action: "getStatus",
      });
      console.log("Monitor status:", response);

      if (!response || !response.isMonitoring) {
        console.warn("⚠️ Monitoring is not active. Starting monitoring...");
        await chrome.runtime.sendMessage({ action: "startMonitoring" });
        await new Promise((resolve) => setTimeout(resolve, 1000)); // Wait a bit
      }

      // Force a check now
      console.log("🔍 Triggering immediate check...");
      await chrome.runtime.sendMessage({ action: "checkNow" });

      // Wait a bit then reload data
      setTimeout(async () => {
        await this.loadData();
        this.updateStats();
        this.renderNotices();
      }, 3000);
    } catch (error) {
      console.error("Error forcing refresh:", error);
    }
  }

  // Insert the utility methods before createEventCard

  // ========== JOB BOARD METHODS ==========

  async loadJobData() {
    try {
      console.group("💼 Loading Job Data");
      const jobsData = await chrome.storage.local.get(["jobs", "jobsCache"]);

      console.log("Raw jobs storage data:", jobsData);

      let rawJobs = [];
      // Try jobs first, then jobsCache as fallback
      if (jobsData.jobs && Object.keys(jobsData.jobs).length > 0) {
        rawJobs = Object.values(jobsData.jobs);
        console.log(`Loaded ${rawJobs.length} jobs from storage`);
      } else if (
        jobsData.jobsCache &&
        Object.keys(jobsData.jobsCache).length > 0
      ) {
        rawJobs = Object.values(jobsData.jobsCache);
        console.log(`Loaded ${rawJobs.length} jobs from cache`);
      } else {
        rawJobs = [];
        console.log("No jobs found in storage");
      }

      // Deduplicate: prefer entries with fullDetailsFetched, keyed by jnfId+comId or companyName
      const seen = new Map();
      for (const job of rawJobs) {
        const key =
          job.jnfId && job.comId
            ? `${job.jnfId}-${job.comId}`
            : (job.companyName || job.company || "") +
              "|" +
              (job.interviewDate || "");
        if (!key || key === "-" || key === "|") continue;
        const existing = seen.get(key);
        if (
          !existing ||
          (job.fullDetailsFetched && !existing.fullDetailsFetched)
        ) {
          seen.set(key, job);
        }
      }
      this.jobs = Array.from(seen.values());
      console.log(
        `After dedup: ${this.jobs.length} unique jobs (from ${rawJobs.length} raw)`,
      );

      console.groupEnd();
    } catch (error) {
      console.error("Error loading job data:", error);
      this.jobs = [];
    }
  }

  async refreshJobs() {
    const refreshBtn = document.getElementById("refresh-jobs");
    if (refreshBtn) {
      const originalText = refreshBtn.textContent;
      refreshBtn.textContent = "🔄 Fetching all jobs...";
      refreshBtn.disabled = true;

      try {
        // Fetch ALL jobs from the Job Board page (with pagination)
        const response = await chrome.runtime.sendMessage({
          action: "fetchJobsFromPage",
        });

        console.log("📡 Fetch jobs response:", response);

        if (response && response.success) {
          await this.loadJobData();
          this.updateStats();
          this.renderJobs();
          const fetchedCount =
            response.total || response.jobs?.length || this.jobs.length;
          if (!fetchedCount) {
            this.showUpdateNotification(
              "No jobs fetched. Open TPStudent.jsp and keep it open, then click Refresh Jobs.",
            );
          } else {
            this.showUpdateNotification(`Loaded ${fetchedCount} jobs`);
          }
        } else if (response && response.error) {
          console.error("Error fetching jobs:", response.error);
          this.showUpdateNotification(`Error: ${response.error}`);
          // Try loading from storage anyway
          await this.loadJobData();
          this.updateStats();
          this.renderJobs();
        } else {
          // If no response, try loading from storage
          await this.loadJobData();
          this.updateStats();
          this.renderJobs();
        }
      } catch (error) {
        console.error("Error refreshing jobs:", error);
        // Try loading from storage as fallback
        await this.loadJobData();
        this.updateStats();
        this.renderJobs();
      } finally {
        refreshBtn.textContent = originalText;
        refreshBtn.disabled = false;
      }
    }
  }

  async fetchAllJobDetails() {
    const fetchBtn = document.getElementById("fetch-all-job-details");
    if (!fetchBtn) return;

    const originalText = fetchBtn.textContent;
    fetchBtn.textContent = "⏳ Fetching...";
    fetchBtn.disabled = true;

    try {
      await this.fetchJobDetailsForList(this.jobs, {
        progressEl: fetchBtn,
        label: "Fetching",
      });

      // Reload job data and re-render
      await this.loadJobData();
      this.updateStats();
      this.renderJobs();
      this.showUpdateNotification("Fetched details for all jobs");
    } catch (error) {
      console.error("Error fetching all job details:", error);
    } finally {
      fetchBtn.textContent = originalText;
      fetchBtn.disabled = false;
    }
  }

  async fetchJobDetailsForList(jobsList, options = {}) {
    const { progressEl, label = "Fetching", silent = false } = options;

    const jobsNeedingDetails = (jobsList || []).filter(
      (job) => !job.fullDetailsFetched && job.jnfId && job.comId && job.year,
    );

    if (jobsNeedingDetails.length === 0) {
      if (!silent) {
        console.log("📥 All jobs already have full details");
      }
      return;
    }

    if (!silent) {
      console.log(
        `📥 Fetching details for ${jobsNeedingDetails.length} jobs...`,
      );
    }

    let fetched = 0;
    for (const job of jobsNeedingDetails) {
      try {
        if (progressEl) {
          progressEl.textContent = `⏳ ${label} ${++fetched}/${jobsNeedingDetails.length}...`;
          progressEl.disabled = true;
        }

        const response = await chrome.runtime.sendMessage({
          action: "fetchJobDetails",
          job: job,
        });

        if (response && response.success && !silent) {
          console.log(
            `✅ Fetched details for ${job.companyName || job.company}`,
          );
        }

        await new Promise((resolve) => setTimeout(resolve, 400));
      } catch (error) {
        console.error(`Failed to fetch details for ${job.companyName}:`, error);
      }
    }
  }

  filterJobs() {
    const filtered = this.jobs
      .filter((job) => {
        const companyName = job.companyName || job.company || "";
        const description =
          job.fullJobDescription || job.description || job.summary || "";

        const matchesSearch =
          !this.filters.jobs.search ||
          companyName
            .toLowerCase()
            .includes(this.filters.jobs.search.toLowerCase()) ||
          (job.designation &&
            job.designation
              .toLowerCase()
              .includes(this.filters.jobs.search.toLowerCase())) ||
          description
            .toLowerCase()
            .includes(this.filters.jobs.search.toLowerCase());

        let matchesType = true;
        if (this.filters.jobs.type && this.filters.jobs.type !== "all") {
          const jobType = job.formType || job.jobType || "";
          const typeFilter = this.filters.jobs.type.toLowerCase();
          matchesType =
            jobType.toLowerCase().includes(typeFilter) ||
            (typeFilter === "internship" &&
              jobType.toLowerCase().includes("intern")) ||
            (typeFilter === "placement" &&
              !jobType.toLowerCase().includes("intern"));
        }

        return matchesSearch && matchesType;
      })
      .sort((a, b) => {
        // Sort by Resume Upload End (latest first)
        const dateA = this.getJobResumeEndDate(a);
        const dateB = this.getJobResumeEndDate(b);
        const timeA = dateA ? dateA.getTime() : 0;
        const timeB = dateB ? dateB.getTime() : 0;
        if (timeA !== timeB) {
          return timeB - timeA;
        }

        // Fallback: sort by CTC descending
        const ctcA = this.parseCtc(a.ctc || a.stipend);
        const ctcB = this.parseCtc(b.ctc || b.stipend);
        return ctcB - ctcA;
      });

    if (this.jobsView.mode === "latest20" && this.jobsView.limit > 0) {
      return filtered.slice(0, this.jobsView.limit);
    }

    return filtered;
  }

  parseCtc(ctcString) {
    if (!ctcString) return 0;
    // Extract numeric value from CTC string (e.g., "30 LPA" -> 30)
    const match = ctcString.match(/[\d.]+/);
    return match ? parseFloat(match[0]) : 0;
  }

  calculateJobUrgency(job) {
    if (!job.deadline) {
      return { level: "none", daysLeft: null, message: "No deadline" };
    }

    try {
      // Parse deadline date (format: DD-MM-YYYY or YYYY-MM-DD)
      const deadlineDate = this.parseJobDeadline(job.deadline);
      if (!deadlineDate || isNaN(deadlineDate.getTime())) {
        return { level: "none", daysLeft: null, message: "Invalid deadline" };
      }

      const now = new Date();
      const diffMs = deadlineDate - now;
      const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      if (daysLeft < 0) {
        return {
          level: "expired",
          daysLeft: daysLeft,
          message: "Deadline passed",
        };
      } else if (daysLeft <= 1) {
        return {
          level: "critical",
          daysLeft: daysLeft,
          message: daysLeft === 0 ? "Due today!" : "Due tomorrow!",
        };
      } else if (daysLeft <= 3) {
        return {
          level: "high",
          daysLeft: daysLeft,
          message: `${daysLeft} days left`,
        };
      } else if (daysLeft <= 7) {
        return {
          level: "medium",
          daysLeft: daysLeft,
          message: `${daysLeft} days left`,
        };
      } else {
        return {
          level: "low",
          daysLeft: daysLeft,
          message: `${daysLeft} days left`,
        };
      }
    } catch (error) {
      return { level: "none", daysLeft: null, message: "Unknown" };
    }
  }

  parseJobDeadline(deadlineStr) {
    if (!deadlineStr) return null;

    // Handle various date formats
    // DD-MM-YYYY HH:MM
    let match = deadlineStr.match(/(\d{2})-(\d{2})-(\d{4})/);
    if (match) {
      return new Date(match[3], match[2] - 1, match[1]);
    }

    // YYYY-MM-DD
    match = deadlineStr.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return new Date(match[1], match[2] - 1, match[3]);
    }

    // Try native Date parsing
    return new Date(deadlineStr);
  }

  getJobResumeEndDate(job) {
    const deadline =
      job.resumeEndDate ||
      job.resumedeadline ||
      job.deadline ||
      job.resumeUploadEnd ||
      "";
    return this.parseJobDeadline(deadline);
  }

  renderJobs() {
    const container = document.getElementById("jobs-list");
    if (!container) {
      console.warn("Jobs container not found");
      return;
    }

    const filteredJobs = this.filterJobs();

    if (this.jobsView.mode === "latest20") {
      this.ensureLatestJobDetails(filteredJobs);
    }

    if (this.jobs.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>💼 No Jobs Found</h3>
          <p>Open the CDC Job Board page and click "Refresh Jobs" to load job listings.</p>
          <p style="margin-top: 10px; font-size: 12px; opacity: 0.7;">
            📌 Navigate to: ERP → Placement → Student → TPStudent.jsp
          </p>
        </div>
      `;
      return;
    }

    if (filteredJobs.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>💼 No Jobs Match</h3>
          <p>No jobs match your current filters.</p>
        </div>
      `;
      return;
    }

    const sortIndicator = `
      <div class="sort-indicator">
        💼 Showing ${filteredJobs.length} jobs sorted by Resume Upload End (latest first)
      </div>
    `;

    container.innerHTML =
      sortIndicator +
      filteredJobs.map((job) => this.createJobCard(job)).join("");
  }

  async ensureLatestJobDetails(latestJobs) {
    const now = Date.now();
    if (this.jobDetailsFetchInProgress) return;
    if (now - this.latestDetailsLastAttempt < 60000) return;

    const jobsNeedingDetails = (latestJobs || []).filter(
      (job) => !job.fullDetailsFetched && job.jnfId && job.comId && job.year,
    );

    if (jobsNeedingDetails.length === 0) return;

    this.jobDetailsFetchInProgress = true;
    this.latestDetailsLastAttempt = now;

    try {
      await this.fetchJobDetailsForList(jobsNeedingDetails, {
        silent: true,
        label: "Loading",
      });

      await this.loadJobData();
      this.updateStats();
      this.renderJobs();
    } catch (error) {
      console.error("Error fetching latest job details:", error);
    } finally {
      this.jobDetailsFetchInProgress = false;
    }
  }

  createJobCard(job) {
    // Resolve deadline from multiple possible field names
    const deadline =
      job.resumeEndDate || job.resumedeadline || job.deadline || "";
    const resumeStart = job.resumeStartDate || job.resumedeadline_st || "";
    const urgency = this.calculateJobUrgencyFromDate(deadline);

    const urgencyBadge =
      urgency.level !== "none" && urgency.level !== "expired"
        ? `<span class="job-urgency-badge ${urgency.level}">⏰ ${urgency.message}</span>`
        : urgency.level === "expired"
          ? `<span class="job-urgency-badge urgent">❌ Expired</span>`
          : "";

    // Determine job type from formType or other fields
    const jobType = job.formType || job.jobType || "";
    const jobTypeBadge = jobType
      ? `<span class="job-type-badge ${jobType.toLowerCase().includes("intern") ? "internship" : "placement"}">${jobType}</span>`
      : "";

    // Application status
    const appStatus = job.applicationStatus || "";
    const appBadge = appStatus
      ? appStatus === "Y" || appStatus.toLowerCase().includes("applied")
        ? `<span class="job-urgency-badge normal">✅ Applied</span>`
        : `<span class="job-urgency-badge" style="background:rgba(255,255,255,0.1);color:#adb5bd;border:1px solid rgba(255,255,255,0.2);">${this.escapeHtml(appStatus)}</span>`
      : "";

    // Use fullJobDescription if available, otherwise description
    const description =
      job.fullJobDescription || job.description || job.summary || "";
    const descriptionSection = description
      ? `
        <div class="job-description">
          <div class="job-description-title">Job Description</div>
          <div class="job-description-content">${this.escapeHtml(description)}</div>
        </div>
      `
      : "";

    const rollNo = job.rollNo || "";
    const detailsUrl =
      job.moreDetailsLink ||
      (job.jnfId && job.comId
        ? `https://erp.iitkgp.ac.in/TrainingPlacementSSO/TPJNFView.jsp?jnf_id=${job.jnfId}&com_id=${job.comId}&yop=${
            job.year || "2025-2026"
          }&user_type=SU${rollNo ? `&rollno=${rollNo}` : ""}`
        : "");

    const viewDetailsBtn = detailsUrl
      ? `<a class="action-btn primary" href="${detailsUrl}" target="_blank">
           📄 View Full Details
         </a>`
      : "";

    // Use companyName (from job-board.js) or company as fallback
    const companyName =
      job.companyName || job.company || job.title || "Unknown Company";

    // Stipend/CTC with currency
    const ctc = job.stipend || job.ctc || "";
    const currency = job.currency || "";
    const ctcDisplay = ctc
      ? currency
        ? `${ctc} ${currency}`
        : ctc
      : currency
        ? currency
        : "";

    // Build detail items - always show what's available
    const detailItems = [];

    if (job.designation) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Designation</span><span class="detail-value">${this.escapeHtml(job.designation)}</span></div>`,
      );
    }
    if (ctcDisplay) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">CTC / Stipend</span><span class="detail-value ctc">${this.escapeHtml(ctcDisplay)}</span></div>`,
      );
    }
    if (resumeStart) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Resume Upload Start</span><span class="detail-value">${this.escapeHtml(resumeStart)}</span></div>`,
      );
    }
    if (deadline) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Resume Upload End</span><span class="detail-value deadline">${this.escapeHtml(deadline)}</span>${urgencyBadge}</div>`,
      );
    }
    if (job.interviewDate) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Interview / Selection</span><span class="detail-value">${this.escapeHtml(job.interviewDate)}</span></div>`,
      );
    }
    if (job.requiredSkills) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Required Skills</span><span class="detail-value">${this.escapeHtml(job.requiredSkills)}</span></div>`,
      );
    }
    if (job.preferredPeriod) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Preferred Period</span><span class="detail-value">${this.escapeHtml(job.preferredPeriod)}</span></div>`,
      );
    }
    if (job.ppoProvision) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">PPO Provision</span><span class="detail-value">${this.escapeHtml(job.ppoProvision)}</span></div>`,
      );
    }
    if (job.tentativeCTC) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Tentative CTC (PPO)</span><span class="detail-value ctc">${this.escapeHtml(job.tentativeCTC)}</span></div>`,
      );
    }
    if (job.accommodation) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Accommodation / Trip Fare</span><span class="detail-value">${this.escapeHtml(job.accommodation)}</span></div>`,
      );
    }
    if (job.otherPerks) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Other Perks</span><span class="detail-value">${this.escapeHtml(job.otherPerks)}</span></div>`,
      );
    }
    if (job.sixMonthInterest) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">6 Month Internship</span><span class="detail-value">${this.escapeHtml(job.sixMonthInterest)}</span></div>`,
      );
    }
    if (job.cgpaCriteria || job.minimumCGPA) {
      const cgpaText = job.minimumCGPA
        ? `${job.cgpaCriteria || "Yes"} (Min: ${job.minimumCGPA})`
        : job.cgpaCriteria;
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">CGPA Criteria</span><span class="detail-value">${this.escapeHtml(cgpaText)}</span></div>`,
      );
    }
    if (job.shortlistFromResumes || job.writtenTest) {
      const selParts = [];
      if (job.shortlistFromResumes)
        selParts.push(`Resume Shortlist: ${job.shortlistFromResumes}`);
      if (job.writtenTest) {
        let testText = `Written Test: ${job.writtenTest}`;
        if (job.testMode) testText += ` (${job.testMode})`;
        selParts.push(testText);
      }
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Selection Process</span><span class="detail-value">${this.escapeHtml(selParts.join(" | "))}</span></div>`,
      );
    }
    if (job.additionalInfo) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Additional Info</span><span class="detail-value">${this.escapeHtml(job.additionalInfo)}</span></div>`,
      );
    }
    if (job.contract) {
      detailItems.push(
        `<div class="detail-item"><span class="detail-label">Contract</span><span class="detail-value">${this.escapeHtml(job.contract)}</span></div>`,
      );
    }

    // If no details at all, show a hint
    if (detailItems.length === 0 && !description) {
      detailItems.push(
        `<div class="detail-item" style="grid-column:1/-1;opacity:0.5;"><span class="detail-value">No details available yet. Click "Fetch All Details" or "View Full Details".</span></div>`,
      );
    }

    return `
      <div class="job-card">
        <div class="card-header">
          <h3 class="card-title">${this.escapeHtml(companyName)}</h3>
          <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
            ${appBadge}
            ${jobTypeBadge}
          </div>
        </div>
        <div class="job-details">
          ${detailItems.join("")}
        </div>
        ${descriptionSection}
        <div class="card-actions">
          ${viewDetailsBtn}
        </div>
      </div>
    `;
  }

  // Helper method for calculating urgency from deadline string
  calculateJobUrgencyFromDate(deadline) {
    if (!deadline) {
      return { level: "none", daysLeft: null, message: "No deadline" };
    }

    try {
      const deadlineDate = this.parseJobDeadline(deadline);
      if (!deadlineDate || isNaN(deadlineDate.getTime())) {
        return { level: "none", daysLeft: null, message: "Invalid deadline" };
      }

      const now = new Date();
      const diffMs = deadlineDate - now;
      const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      if (daysLeft < 0) {
        return { level: "expired", daysLeft, message: "Deadline passed" };
      } else if (daysLeft <= 1) {
        return {
          level: "critical",
          daysLeft,
          message: daysLeft === 0 ? "Due today!" : "Due tomorrow!",
        };
      } else if (daysLeft <= 3) {
        return { level: "high", daysLeft, message: `${daysLeft} days left` };
      } else if (daysLeft <= 7) {
        return { level: "medium", daysLeft, message: `${daysLeft} days left` };
      } else {
        return { level: "low", daysLeft, message: `${daysLeft} days left` };
      }
    } catch (error) {
      return { level: "none", daysLeft: null, message: "Unknown" };
    }
  }
}

// Initialize the notices view manager with error boundary
let noticesView;
try {
  noticesView = new NoticesViewManager();
} catch (error) {
  console.error("❌ Failed to initialize NoticesViewManager:", error);
  // Ensure page isn't blank on error
  const container = document.getElementById("notices-list");
  if (container) {
    container.innerHTML = `
      <div class="card" style="background: rgba(244, 67, 54, 0.1); border-left: 4px solid #f44336;">
        <h3>⚠️ Initialization Error</h3>
        <p>Failed to initialize the dashboard: ${error.message}</p>
        <p>Try reloading this page or the extension.</p>
      </div>
    `;
  }
}

// Expose debug functions to window for easy testing
if (noticesView) {
  window.debugCompletePipeline = () => noticesView.debugCompletePipeline();
  window.debugStorage = () => noticesView.debugStorage();
  window.forceDataRefresh = () => noticesView.forceDataRefresh();
  window.loadNoticesData = () =>
    noticesView.loadData().then(() => noticesView.renderNotices());
}
