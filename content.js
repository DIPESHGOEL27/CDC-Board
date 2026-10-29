// Content script for CDC Notice Board page
class NoticePageMonitor {
  constructor() {
    this.setupPageObserver();
    this.createPersistentStatusWidget();
    this.startStatusUpdater();
    this.restoreWidgetState();
    this.setupMessageListener();

    // Clean up on page unload
    window.addEventListener("beforeunload", () => {
      this.stopStatusUpdater();
    });

    // Also periodically check extension context
    this.checkExtensionContext();
  }

  setupMessageListener() {
    // Listen for messages from background script
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      try {
        // Check if extension context is still valid
        if (!chrome.runtime?.id) {
          console.log("Extension context invalidated, ignoring message");
          sendResponse({ error: "Extension context invalidated" });
          return false;
        }

        switch (request.action) {
          case "getNotices":
            try {
              // Use the extraction function from utils.js
              const notices =
                typeof extractNoticesFromTable === "function"
                  ? extractNoticesFromTable()
                  : this.extractNotices();
              console.log(
                `🔍 Extracted ${notices.length} notices via getNotices action`,
              );
              sendResponse({ notices: notices });
            } catch (error) {
              console.error("Error extracting notices:", error);
              sendResponse({ error: error.message });
            }
            break;

          case "debugTable":
            try {
              this.debugTable();
              sendResponse({ success: true });
            } catch (error) {
              console.error("Error running debug:", error);
              sendResponse({ error: error.message });
            }
            break;

          case "statusChanged":
            this.updateStatusWidget()
              .then(() => {
                sendResponse({ success: true });
              })
              .catch((error) => {
                console.error("Error updating status widget:", error);
                sendResponse({ error: error.message });
              });
            return true; // Keep message channel open for async response

          case "logRefresh":
            // Log refresh messages to browser console
            this.logRefreshMessage(
              request.message,
              request.data,
              request.timestamp,
            );
            sendResponse({ success: true });
            break;

          case "debugPageStructure":
            try {
              const result = this.debugPageStructure();
              sendResponse({ success: true, result });
            } catch (error) {
              console.error("Error running page structure debug:", error);
              sendResponse({ error: error.message });
            }
            break;

          default:
            sendResponse({ error: "Unknown action" });
        }
      } catch (error) {
        console.error("Error in message listener:", error);
        sendResponse({ error: error.message });
      }
    });
  }

  async restoreWidgetState() {
    // Ensure widget state is restored from storage on page load
    try {
      const result = await chrome.storage.local.get(["isMonitoring"]);
      if (result.isMonitoring !== undefined) {
        // Force an immediate update to reflect stored state
        setTimeout(() => {
          this.updateStatusWidget();
        }, 500);
      }
    } catch (error) {
      console.error("Error restoring widget state:", error);
    }
  }

  setupPageObserver() {
    // Observe changes to the notice grid
    const targetNode = document.querySelector("#grid54");
    if (targetNode) {
      const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
          if (mutation.type === "childList" && mutation.addedNodes.length > 0) {
            console.log("Notice grid updated");
            // Notify background script that grid has been updated
            chrome.runtime.sendMessage({
              action: "gridUpdated",
              timestamp: new Date().toISOString(),
            });
          }
        });
      });

      observer.observe(targetNode, {
        childList: true,
        subtree: true,
      });
    }
  }
  createPersistentStatusWidget() {
    // Remove any existing widget first
    const existingWidget = document.querySelector("#cdc-monitor-status-widget");
    if (existingWidget) {
      existingWidget.remove();
    }

    // Create persistent status widget (smaller and more compact)
    const statusWidget = document.createElement("div");
    statusWidget.id = "cdc-monitor-status-widget";
    statusWidget.innerHTML = `
      <div style="
        position: fixed;
        top: 10px;
        right: 10px;
        background: #4CAF50;
        color: white;
        padding: 6px 12px;
        border-radius: 15px;
        font-size: 11px;
        z-index: 10000;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        transition: all 0.3s ease;
        border: 1px solid rgba(255,255,255,0.3);
        min-width: 120px;
        justify-content: center;
        opacity: 0.9;
      " onmouseover="this.style.opacity='1'; this.style.transform='scale(1.02)'" onmouseout="this.style.opacity='0.9'; this.style.transform='scale(1)'">
        <span id="status-dot" style="
          width: 6px;
          height: 6px;
          background: white;
          border-radius: 50%;
          animation: pulse 2s infinite;
          flex-shrink: 0;
        "></span>
        <span id="status-text" style="font-weight: 500; font-size: 10px;">
          CDC Monitor: Loading...
        </span>
      </div>
      <style>
        @keyframes pulse {
          0% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.6; transform: scale(1.2); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes stopped-pulse {
          0% { opacity: 0.4; }
          50% { opacity: 1; }
          100% { opacity: 0.4; }
        }
      </style>
    `;

    // Add click handler to open extension popup
    statusWidget.addEventListener("click", () => {
      // Try to open the extension popup or show a message
      chrome.runtime.sendMessage({ action: "openPopup" });
    });

    document.body.appendChild(statusWidget);
  }
  async updateStatusWidget() {
    try {
      // Check if extension context is still valid
      if (!chrome.runtime?.id) {
        console.log("Extension context invalidated, stopping status updates");
        this.showInvalidatedStatus();
        this.stopStatusUpdater(); // Stop further update attempts
        return;
      }

      // Get current monitoring status from background script with timeout
      const response = await this.sendMessageWithTimeout(
        { action: "getStatus" },
        3000,
      );

      const statusDot = document.querySelector("#status-dot");
      const statusText = document.querySelector("#status-text");
      const widget = document.querySelector("#cdc-monitor-status-widget > div");

      if (statusDot && statusText && widget) {
        if (response && response.isMonitoring) {
          // Active monitoring - green background
          statusDot.style.background = "white";
          statusDot.style.animation = "pulse 2s infinite";
          statusText.textContent = "Active";
          widget.style.background = "#4CAF50";
        } else {
          // Stopped monitoring - red background
          statusDot.style.background = "white";
          statusDot.style.animation = "stopped-pulse 1.5s infinite";
          statusText.textContent = "Stopped";
          widget.style.background = "#f44336";
        }
      }
    } catch (error) {
      console.error("Error updating status widget:", error);

      // Handle specific error cases
      if (
        error.message?.includes("Extension context invalidated") ||
        error.message?.includes("Could not establish connection") ||
        error.message?.includes("Receiving end does not exist")
      ) {
        this.showInvalidatedStatus();
        this.stopStatusUpdater(); // Stop further update attempts
      } else {
        this.showErrorStatus();
      }
    }
  }

  sendMessageWithTimeout(message, timeout = 5000) {
    return new Promise((resolve, reject) => {
      if (!chrome.runtime?.id) {
        reject(new Error("Extension context invalidated"));
        return;
      }

      const timeoutId = setTimeout(() => {
        reject(new Error("Message timeout"));
      }, timeout);

      try {
        chrome.runtime.sendMessage(message, (response) => {
          clearTimeout(timeoutId);

          if (chrome.runtime.lastError) {
            const errorMessage = chrome.runtime.lastError.message;
            // Handle common extension context errors
            if (
              errorMessage.includes("Extension context invalidated") ||
              errorMessage.includes("Receiving end does not exist") ||
              errorMessage.includes("Could not establish connection")
            ) {
              reject(new Error("Extension context invalidated"));
            } else {
              reject(new Error(errorMessage));
            }
          } else {
            resolve(response);
          }
        });
      } catch (error) {
        clearTimeout(timeoutId);
        reject(error);
      }
    });
  }

  showInvalidatedStatus() {
    const statusDot = document.querySelector("#status-dot");
    const statusText = document.querySelector("#status-text");
    const widget = document.querySelector("#cdc-monitor-status-widget > div");

    if (statusDot && statusText && widget) {
      statusDot.style.background = "orange";
      statusDot.style.animation = "stopped-pulse 1.5s infinite";
      statusText.textContent = "Click to Reload";
      widget.style.background = "#FF9800";
      widget.title =
        "Extension context invalidated. Click to reload the page or visit chrome://extensions to reload the extension.";
      widget.style.cursor = "pointer";

      // Add click handler to reload the page
      widget.onclick = () => {
        if (
          confirm(
            "Extension context invalidated. Would you like to reload this page?",
          )
        ) {
          window.location.reload();
        }
      };
    }
  }

  showErrorStatus() {
    const statusDot = document.querySelector("#status-dot");
    const statusText = document.querySelector("#status-text");
    const widget = document.querySelector("#cdc-monitor-status-widget > div");

    if (statusDot && statusText && widget) {
      statusDot.style.background = "white";
      statusDot.style.animation = "stopped-pulse 1.5s infinite";
      statusText.textContent = "Error";
      widget.style.background = "#9E9E9E";
      widget.title =
        "Error connecting to extension. Check console for details.";
    }
  }
  startStatusUpdater() {
    // Update status immediately
    this.updateStatusWidget();

    // Update status every 10 seconds for more responsive updates
    this.statusInterval = setInterval(() => {
      this.updateStatusWidget();
    }, 10000);
  }

  checkExtensionContext() {
    // Check extension context every 30 seconds
    this.contextCheckInterval = setInterval(() => {
      if (!chrome.runtime?.id) {
        console.log("Extension context invalidated during periodic check");
        this.showInvalidatedStatus();
        this.stopStatusUpdater();
        clearInterval(this.contextCheckInterval);
      }
    }, 30000);
  }

  stopStatusUpdater() {
    if (this.statusInterval) {
      clearInterval(this.statusInterval);
      this.statusInterval = null;
    }
    if (this.contextCheckInterval) {
      clearInterval(this.contextCheckInterval);
      this.contextCheckInterval = null;
    }
  }

  // Helper function to extract notices (called by background script)
  extractNotices() {
    const notices = [];
    const rows = document.querySelectorAll("#grid54 tbody tr.jqgrow");

    console.log(`Found ${rows.length} notice rows in table`);

    rows.forEach((row, index) => {
      try {
        const cells = row.querySelectorAll("td");
        if (cells.length >= 8) {
          // Corrected column mapping based on ACTUAL CDC table structure:
          // Column 0: Serial No, 1: Hidden ID, 2: Type, 3: Subject/Category,
          // Column 4: Company, 5: Notice Content (full content in title attr), 6: Hidden NoticeBy, 7: DateTime, 8: Actions

          // Extract full content from title attribute (contains complete notice text)
          const fullContent =
            cells[5]?.getAttribute("title") ||
            cells[5]?.textContent?.trim() ||
            "";
          const companyName =
            cells[4]?.getAttribute("title") ||
            cells[4]?.textContent?.trim() ||
            "";
          const category =
            cells[3]?.getAttribute("title") ||
            cells[3]?.textContent?.trim() ||
            "";
          const noticeTime =
            cells[7]?.getAttribute("title") ||
            cells[7]?.textContent?.trim() ||
            "";
          const noticeId =
            cells[1]?.textContent?.trim() || row.id || index.toString();

          const notice = {
            id: noticeId,
            serialNo: cells[0]?.textContent?.trim() || "",
            type: cells[2]?.textContent?.trim() || "GENERAL",
            category: category,
            subject: category, // Category serves as subject
            title: companyName, // Company name serves as title
            company: companyName,
            companyName: companyName,
            content: fullContent,
            fullContent: fullContent, // Store as both for compatibility
            noticeBy: cells[6]?.textContent?.trim() || "",
            dateTime: noticeTime,
            noticeTime: noticeTime,
            time: noticeTime,
            timestamp: this.parseNoticeTimeToTimestamp(noticeTime),
            uniqueKey: `${noticeId}-${noticeTime}`,
            link: this.generateNoticeLink(noticeId),
            isActive: !row.classList.contains("deactivated"),
            rowIndex: index,
            // Extract attachments from actions column
            attachments: this.extractAttachmentsFromCell(cells[8]),
            hasAttachments: this.hasAttachmentLinks(cells[8]),
            // Add debugging info
            _debug: {
              cellCount: cells.length,
              hasTitle: !!cells[5]?.getAttribute("title"),
              contentLength: fullContent.length,
              rawDateTime: noticeTime,
            },
          };

          if (notice.title && notice.content) {
            notices.push(notice);
            console.log(
              `Extracted notice ${index + 1}: ${notice.title.substring(
                0,
                50,
              )}...`,
            );
          } else {
            console.warn(
              `Skipped notice ${index + 1}: Missing title or content`,
              {
                title: notice.title,
                contentLength: notice.content.length,
              },
            );
          }
        } else {
          console.warn(
            `Row ${index + 1} has insufficient cells: ${cells.length}`,
          );
        }
      } catch (error) {
        console.error("Error parsing notice row:", error, row);
      }
    });

    console.log(
      `Content script extracted ${notices.length} notices from ${rows.length} rows`,
    );
    return notices;
  }

  // Helper to parse notice time to timestamp
  parseNoticeTimeToTimestamp(timeString) {
    if (!timeString) return Date.now();

    try {
      // Handle format like "14-07-2025 13:25"
      const parts = timeString.trim().split(" ");
      if (parts.length >= 2) {
        const datePart = parts[0];
        const timePart = parts[1];

        const [day, month, year] = datePart.split("-").map(Number);
        const [hours, minutes] = timePart.split(":").map(Number);

        if (day && month && year && !isNaN(hours) && !isNaN(minutes)) {
          return new Date(year, month - 1, day, hours, minutes).getTime();
        }
      }
    } catch (error) {
      console.warn("Error parsing notice time:", timeString, error);
    }

    return Date.now();
  }

  // Helper to generate notice detail link
  generateNoticeLink(noticeId) {
    return `https://erp.iitkgp.ac.in/TrainingPlacementSSO/ShowContent.jsp?id=${noticeId}`;
  }

  // Extract attachments from the actions/download cell (column 8)
  extractAttachmentsFromCell(cell) {
    if (!cell) return [];

    const attachments = [];

    try {
      // Find all links in the cell
      const links = cell.querySelectorAll("a");
      links.forEach((link) => {
        const href = link.getAttribute("href");
        const onclick = link.getAttribute("onclick");
        const title = link.getAttribute("title") || link.textContent?.trim();

        // Extract from href
        if (href && href !== "#" && href !== "javascript:void(0)") {
          const attachment = {
            name: this.extractFileName(href, title),
            url: href.startsWith("http")
              ? href
              : `https://erp.iitkgp.ac.in${href.startsWith("/") ? "" : "/"}${href}`,
            type: this.getFileType(href),
            source: "href",
          };
          attachments.push(attachment);
        }

        // Extract from onclick handler
        if (onclick) {
          // Match patterns like: window.open('url'), downloadFile('url'), etc.
          const urlMatch = onclick.match(
            /(?:window\.open|downloadFile|download|openDoc|viewDoc)\s*\(\s*['"]([^'"]+)['"]/i,
          );
          if (urlMatch && urlMatch[1]) {
            const url = urlMatch[1];
            const attachment = {
              name: this.extractFileName(url, title),
              url: url.startsWith("http")
                ? url
                : `https://erp.iitkgp.ac.in${url.startsWith("/") ? "" : "/"}${url}`,
              type: this.getFileType(url),
              source: "onclick",
            };
            // Avoid duplicates
            if (!attachments.some((a) => a.url === attachment.url)) {
              attachments.push(attachment);
            }
          }
        }
      });

      // Check for download icons/buttons
      const downloadIcons = cell.querySelectorAll(
        'img[src*="download"], i.fa-download, span.download-icon, [class*="download"]',
      );
      downloadIcons.forEach((icon) => {
        const parent = icon.closest("a");
        if (parent) {
          const href = parent.getAttribute("href");
          const onclick = parent.getAttribute("onclick");

          if (href && !attachments.some((a) => a.url.includes(href))) {
            attachments.push({
              name: this.extractFileName(href, "Download"),
              url: href.startsWith("http")
                ? href
                : `https://erp.iitkgp.ac.in${href.startsWith("/") ? "" : "/"}${href}`,
              type: this.getFileType(href),
              source: "download-icon",
            });
          }
        }
      });
    } catch (error) {
      console.error("Error extracting attachments:", error);
    }

    return attachments;
  }

  // Check if cell has downloadable attachments
  hasAttachmentLinks(cell) {
    if (!cell) return false;

    const links = cell.querySelectorAll("a");
    for (const link of links) {
      const href = link.getAttribute("href");
      const onclick = link.getAttribute("onclick");

      if (href && href !== "#" && href !== "javascript:void(0)") {
        return true;
      }
      if (
        onclick &&
        (onclick.includes("download") ||
          onclick.includes("open") ||
          onclick.includes("view"))
      ) {
        return true;
      }
    }

    // Check for download icons
    const hasDownloadIcon = cell.querySelector(
      'img[src*="download"], i.fa-download, span.download-icon, [class*="download"]',
    );
    return !!hasDownloadIcon;
  }

  // Extract filename from URL or title
  extractFileName(url, fallbackTitle) {
    if (!url) return fallbackTitle || "Download";

    try {
      // Try to extract filename from URL path
      const urlPath = url.split("?")[0];
      const pathParts = urlPath.split("/");
      const lastPart = pathParts[pathParts.length - 1];

      if (lastPart && lastPart.includes(".")) {
        return decodeURIComponent(lastPart);
      }

      // Try to extract from query params
      const urlParams = new URLSearchParams(url.split("?")[1] || "");
      const fileName =
        urlParams.get("file") ||
        urlParams.get("name") ||
        urlParams.get("filename");
      if (fileName) {
        return decodeURIComponent(fileName);
      }
    } catch (error) {
      // Ignore parsing errors
    }

    return fallbackTitle || "Download";
  }

  // Determine file type from URL/filename
  getFileType(url) {
    if (!url) return "unknown";

    const lowerUrl = url.toLowerCase();

    if (lowerUrl.includes(".pdf")) return "pdf";
    if (lowerUrl.includes(".doc") || lowerUrl.includes(".docx")) return "word";
    if (lowerUrl.includes(".xls") || lowerUrl.includes(".xlsx")) return "excel";
    if (lowerUrl.includes(".ppt") || lowerUrl.includes(".pptx"))
      return "powerpoint";
    if (
      lowerUrl.includes(".jpg") ||
      lowerUrl.includes(".jpeg") ||
      lowerUrl.includes(".png") ||
      lowerUrl.includes(".gif")
    )
      return "image";
    if (lowerUrl.includes(".zip") || lowerUrl.includes(".rar"))
      return "archive";
    if (lowerUrl.includes(".txt")) return "text";

    return "document";
  }

  // Auto-refresh the grid periodically
  autoRefresh() {
    const refreshButton = document.querySelector("#refresh_grid54");
    if (refreshButton) {
      refreshButton.click();
      console.log("Auto-refreshed CDC notice grid");
    }
  }

  logRefreshMessage(message, data, timestamp) {
    // Log refresh messages to browser console with styling
    const style =
      "color: #4CAF50; font-weight: bold; background: #f0f8ff; padding: 2px 6px; border-radius: 3px;";

    if (data) {
      console.groupCollapsed(`%c[CDC Monitor] ${message}`, style);
      console.log(`🕐 Time: ${timestamp}`);

      if (data.error) {
        console.error(`❌ Error: ${data.error}`);
        if (data.stack) {
          console.error("Stack:", data.stack);
        }
      } else {
        // Log data details
        Object.entries(data).forEach(([key, value]) => {
          if (key === "newNotices" && Array.isArray(value)) {
            console.log(`📋 ${key}:`, value);
          } else if (typeof value === "object") {
            console.log(`📊 ${key}:`, value);
          } else {
            console.log(`📌 ${key}: ${value}`);
          }
        });
      }

      console.groupEnd();
    } else {
      console.log(`%c[CDC Monitor] ${message}`, style, `at ${timestamp}`);
    }
  }

  // Debug helper to log table structure
  debugTable() {
    if (typeof debugTableStructure === "function") {
      debugTableStructure();
    } else {
      console.log("Debug function not available");
    }
  }

  // Comprehensive page structure analysis
  debugPageStructure() {
    console.group("🔍 CDC PAGE STRUCTURE ANALYSIS");

    try {
      // 1. Check if we're on the right page
      console.log("1️⃣ Page Analysis:");
      console.log("URL:", window.location.href);
      console.log("Title:", document.title);
      console.log("Body classes:", document.body.className);

      // 2. Look for the main grid table
      console.log("\n2️⃣ Grid Table Analysis:");
      const gridTable = document.querySelector("#grid54");
      console.log("Grid table found:", !!gridTable);

      if (gridTable) {
        console.log(
          "Grid table HTML preview:",
          gridTable.outerHTML.substring(0, 500),
        );

        // Check for headers
        const headers = gridTable.querySelectorAll("th, .ui-jqgrid-sortable");
        console.log("Header count:", headers.length);
        headers.forEach((header, i) => {
          console.log(`Header ${i}:`, header.textContent?.trim());
        });

        // Check for rows
        const rows = gridTable.querySelectorAll("tr.jqgrow");
        console.log("Notice rows found:", rows.length);

        if (rows.length > 0) {
          console.log("\n3️⃣ Sample Row Analysis:");
          const firstRow = rows[0];
          console.log("First row ID:", firstRow.id);
          console.log("First row classes:", firstRow.className);

          const cells = firstRow.querySelectorAll("td");
          console.log("Cell count:", cells.length);

          cells.forEach((cell, i) => {
            const content = cell.textContent?.trim();
            const title = cell.title;
            const html = cell.innerHTML;

            console.log(`Cell ${i}:`, {
              text: content?.substring(0, 100),
              title: title?.substring(0, 100),
              hasHTML: html !== content,
              htmlPreview: html?.substring(0, 100),
            });
          });
        }
      } else {
        console.log("❌ Grid table #grid54 not found!");

        // Look for alternative table structures
        console.log("\n🔍 Looking for alternative table structures:");
        const tables = document.querySelectorAll("table");
        console.log("Total tables found:", tables.length);

        tables.forEach((table, i) => {
          console.log(`Table ${i}:`, {
            id: table.id,
            className: table.className,
            rowCount: table.querySelectorAll("tr").length,
          });
        });

        // Look for jqGrid elements
        const jqGrids = document.querySelectorAll("[id*='grid'], .ui-jqgrid");
        console.log("JqGrid elements found:", jqGrids.length);
        jqGrids.forEach((grid, i) => {
          console.log(`JqGrid ${i}:`, {
            id: grid.id,
            className: grid.className,
            tag: grid.tagName,
          });
        });
      }

      // 4. Check for any notice-related elements
      console.log("\n4️⃣ Notice-related Elements:");
      const noticeElements = document.querySelectorAll(
        "[id*='notice'], [class*='notice'], [id*='Notice'], [class*='Notice']",
      );
      console.log("Notice elements found:", noticeElements.length);
      noticeElements.forEach((el, i) => {
        console.log(`Notice element ${i}:`, {
          tag: el.tagName,
          id: el.id,
          className: el.className,
        });
      });

      // 5. Check page load state
      console.log("\n5️⃣ Page State:");
      console.log("Document ready state:", document.readyState);
      console.log("jQuery loaded:", typeof window.$ !== "undefined");
      console.log(
        "JqGrid loaded:",
        typeof window.jQuery?.fn?.jqGrid !== "undefined",
      );

      return {
        success: true,
        gridTableFound: !!gridTable,
        rowCount: gridTable
          ? gridTable.querySelectorAll("tr.jqgrow").length
          : 0,
        pageURL: window.location.href,
      };
    } catch (error) {
      console.error("❌ Page structure analysis failed:", error);
      return { success: false, error: error.message };
    } finally {
      console.groupEnd();
    }
  }
}

// Expose debug functions to window for easy testing
window.debugPageStructure = () => globalMonitor.debugPageStructure();
window.extractNoticesFromTable = extractNoticesFromTable;
window.debugTableStructure = debugTableStructure;

// Global monitor instance
let globalMonitor = null;

// Initialize when page loads
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    globalMonitor = new NoticePageMonitor();
  });
} else {
  globalMonitor = new NoticePageMonitor();
}

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "extractNotices" || request.action === "getNotices") {
    if (!globalMonitor) globalMonitor = new NoticePageMonitor();
    const notices = globalMonitor.extractNotices();
    sendResponse({ notices: notices });
    return true; // Keep message channel open for async response
  } else if (request.action === "refreshGrid") {
    if (!globalMonitor) globalMonitor = new NoticePageMonitor();
    globalMonitor.autoRefresh();
    sendResponse({ success: true });
  } else if (request.action === "statusChanged") {
    if (globalMonitor) {
      globalMonitor.updateStatusWidget();
    }
    sendResponse({ success: true });
  } else if (request.action === "debugPageStructure") {
    if (!globalMonitor) globalMonitor = new NoticePageMonitor();
    const result = globalMonitor.debugPageStructure();
    sendResponse(result);
    return true;
  }
});
