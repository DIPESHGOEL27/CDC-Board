class CDCPopupManager {
  constructor() {
    this.isLoading = true;
    this.currentStatus = null;
    this.init();
  }

  async init() {
    try {
      // Ensure DOM is ready
      if (document.readyState === "loading") {
        await new Promise((resolve) => {
          document.addEventListener("DOMContentLoaded", resolve);
        });
      }

      await this.loadStatus();
      this.setupEventListeners();
      this.showMainContent();
    } catch (error) {
      console.error("Error initializing popup:", error);
      this.showError("Failed to initialize popup");
    }
  }

  async loadStatus() {
    try {
      const response = await this.sendMessage({ action: "getStatus" });
      this.currentStatus = response;

      // Load recent notices and settings
      const storage = await chrome.storage.local.get([
        "recentNotices",
        "lastUpdate",
        "browserAlertsEnabled",
      ]);

      // Update UI only if we have valid status and DOM is ready
      if (this.currentStatus && document.getElementById("status-indicator")) {
        this.updateUI();
      }

      this.displayRecentNotices(storage.recentNotices || []);
      this.updateLastUpdateTime(storage.lastUpdate);
      this.updateBrowserAlertsToggle(storage.browserAlertsEnabled !== false); // Default to true
    } catch (error) {
      console.error("Error loading status:", error);
      this.showError("Failed to load monitor status");
    }
  }

  setupEventListeners() {
    // Toggle monitoring button
    document.getElementById("toggle-btn").addEventListener("click", () => {
      this.toggleMonitoring();
    });

    // Check now button
    document.getElementById("check-now-btn").addEventListener("click", () => {
      this.checkNow();
    });

    // View all notices button
    const viewNoticesBtn = document.getElementById("view-all-notices-btn");
    if (viewNoticesBtn) {
      viewNoticesBtn.addEventListener("click", () => {
        chrome.tabs.create({ url: chrome.runtime.getURL("notices-view.html") });
      });
    }

    // Set interval button
    document
      .getElementById("set-interval-btn")
      .addEventListener("click", () => {
        this.setInterval();
      });

    // Browser alerts toggle (hidden checkbox)
    const alertsToggle = document.getElementById("browser-alerts-toggle");
    if (alertsToggle) {
      alertsToggle.addEventListener("change", (e) => {
        this.toggleBrowserAlerts(e.target.checked);
      });
    }

    // Toggle switch click handler
    const toggleSwitch = document.getElementById("toggle-switch");
    if (toggleSwitch) {
      toggleSwitch.addEventListener("click", () => {
        const checkbox = document.getElementById("browser-alerts-toggle");
        if (checkbox) {
          checkbox.checked = !checkbox.checked;
          checkbox.dispatchEvent(new Event("change"));
        }
      });
    }

    // Debug table button
    document.getElementById("debug-table-btn").addEventListener("click", () => {
      this.debugTable();
    });

    // Clear badge when popup opens
    this.sendMessage({ action: "clearBadge" });
  }

  async toggleMonitoring() {
    const btn = document.getElementById("toggle-btn");
    btn.disabled = true;

    try {
      const action = this.currentStatus.isMonitoring
        ? "stopMonitoring"
        : "startMonitoring";
      await this.sendMessage({ action });

      // Reload status
      await this.loadStatus();
    } catch (error) {
      console.error("Error toggling monitoring:", error);
      this.showError("Failed to toggle monitoring");
    } finally {
      btn.disabled = false;
    }
  }

  async checkNow() {
    const btn = document.getElementById("check-now-btn");
    btn.disabled = true;
    btn.textContent = "Checking...";

    try {
      await this.sendMessage({ action: "checkNow" });
      btn.textContent = "Checked!";

      setTimeout(() => {
        btn.textContent = "Check Now";
        btn.disabled = false;
      }, 2000);
    } catch (error) {
      console.error("Error checking now:", error);
      btn.textContent = "Check Now";
      btn.disabled = false;
      this.showError("Failed to check notices");
    }
  }

  async setInterval() {
    const input = document.getElementById("interval-input");
    const btn = document.getElementById("set-interval-btn");
    const minutes = parseInt(input.value);

    if (!minutes || minutes < 1 || minutes > 60) {
      this.showError("Please enter a valid interval (1-60 minutes)");
      return;
    }

    btn.disabled = true;
    btn.textContent = "Setting...";

    try {
      await this.sendMessage({ action: "setInterval", minutes });
      await this.loadStatus();

      btn.textContent = "Set!";
      setTimeout(() => {
        btn.textContent = "Set Interval";
        btn.disabled = false;
      }, 1500);
    } catch (error) {
      console.error("Error setting interval:", error);
      btn.textContent = "Set Interval";
      btn.disabled = false;
      this.showError("Failed to set interval");
    }
  }

  async toggleBrowserAlerts(enabled) {
    try {
      // Save the setting
      await chrome.storage.local.set({ browserAlertsEnabled: enabled });

      // Send message to background script
      await this.sendMessage({
        action: "setBrowserAlerts",
        enabled: enabled,
      });

      // Update UI
      this.updateBrowserAlertsToggle(enabled);
    } catch (error) {
      console.error("Error toggling browser alerts:", error);
      this.showError("Failed to update browser alerts setting");
    }
  }

  async setBrowserAlerts(enabled) {
    try {
      await this.sendMessage({
        action: "setBrowserAlerts",
        enabled: enabled,
      });
      await chrome.storage.local.set({ browserAlertsEnabled: enabled });
    } catch (error) {
      console.error("Error setting browser alerts:", error);
    }
  }

  updateBrowserAlertsToggle(enabled) {
    const toggle = document.getElementById("browser-alerts-toggle");

    if (toggle) {
      toggle.checked = enabled;
      // Update toggle switch visual
      const toggleSwitch = document.getElementById("toggle-switch");
      if (toggleSwitch) {
        if (enabled) {
          toggleSwitch.classList.add("active");
        } else {
          toggleSwitch.classList.remove("active");
        }
      }
    }
  }

  updateUI() {
    if (!this.currentStatus) return;

    try {
      // Update status indicator
      const indicator = document.getElementById("status-indicator");
      const statusText = document.getElementById("status-text");
      const statusBadge = document.getElementById("status-badge");
      const statusCard = document.getElementById("status-card");
      const toggleBtn = document.getElementById("toggle-btn");

      if (indicator && statusText && toggleBtn) {
        if (this.currentStatus.isMonitoring) {
          indicator.className = "status-dot active";
          statusText.textContent = "Active";
          if (statusBadge) statusBadge.className = "status-badge active";
          if (statusCard) statusCard.className = "status-card active";
          toggleBtn.textContent = "⏹️ Stop";
          toggleBtn.className = "btn btn-danger";
        } else {
          indicator.className = "status-dot inactive";
          statusText.textContent = "Stopped";
          if (statusBadge) statusBadge.className = "status-badge inactive";
          if (statusCard) statusCard.className = "status-card inactive";
          toggleBtn.textContent = "▶️ Start";
          toggleBtn.className = "btn btn-success";
        }
      }

      // Update interval display
      const intervalDisplay = document.getElementById("interval-display");
      const intervalInput = document.getElementById("interval-input");

      if (
        intervalDisplay &&
        intervalInput &&
        this.currentStatus.refreshInterval
      ) {
        const intervalMinutes = Math.round(
          this.currentStatus.refreshInterval / (60 * 1000),
        );
        intervalDisplay.textContent = `${intervalMinutes} min`;
        intervalInput.value = intervalMinutes;
      }

      // Update notice count
      const noticeCount = document.getElementById("notice-count");
      if (noticeCount) {
        noticeCount.textContent = this.currentStatus.totalNotices || 0;
      }
    } catch (error) {
      console.error("Error updating UI:", error);
    }
  }

  displayRecentNotices(notices) {
    const container = document.getElementById("recent-notices");
    const list = document.getElementById("notices-list");

    if (!notices || notices.length === 0) {
      container.style.display = "none";
      return;
    }

    container.style.display = "block";
    list.innerHTML = "";

    notices.forEach((notice) => {
      const item = document.createElement("div");
      item.className = "notice-item";
      item.innerHTML = `
        <div class="notice-title">${this.truncateText(notice.title, 40)}</div>
        <div class="notice-meta">
          ${notice.type} • ${notice.category} • ${this.formatTime(notice.time)}
        </div>
      `;
      list.appendChild(item);
    });
  }

  updateLastUpdateTime(lastUpdate) {
    const element = document.getElementById("last-update");
    if (!element) return;

    if (lastUpdate) {
      const date = new Date(lastUpdate);
      element.textContent = this.formatRelativeTime(date);
    } else {
      element.textContent = "Never";
    }
  }

  showMainContent() {
    document.getElementById("loading").style.display = "none";
    document.getElementById("main-content").style.display = "block";
  }

  showError(message) {
    // Simple error display - could be enhanced with a toast notification
    console.error(message);
    // For now, just log to console. Could add a toast notification system.
  }

  truncateText(text, maxLength) {
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + "...";
  }

  formatTime(timeString) {
    try {
      // Try to parse the time string (format: "19-06-2025 17:07")
      const parts = timeString.split(" ");
      if (parts.length === 2) {
        const [datePart, timePart] = parts;
        const [day, month, year] = datePart.split("-");
        const [hour, minute] = timePart.split(":");

        const date = new Date(year, month - 1, day, hour, minute);
        return (
          date.toLocaleDateString() +
          " " +
          date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        );
      }
    } catch (error) {
      console.error("Error formatting time:", error);
    }
    return timeString; // Return original if parsing fails
  }

  formatRelativeTime(date) {
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) {
      return "Just now";
    } else if (diffMins < 60) {
      return `${diffMins} min ago`;
    } else if (diffHours < 24) {
      return `${diffHours} hour${diffHours > 1 ? "s" : ""} ago`;
    } else {
      return `${diffDays} day${diffDays > 1 ? "s" : ""} ago`;
    }
  }

  async debugTable() {
    try {
      const btn = document.getElementById("debug-table-btn");
      const originalText = btn.textContent;
      btn.textContent = "🔍 Debugging...";
      btn.disabled = true;

      await this.sendMessage({ action: "debugTable" });

      btn.textContent = "✅ Check Console";

      setTimeout(() => {
        btn.textContent = originalText;
        btn.disabled = false;
      }, 3000);
    } catch (error) {
      console.error("Error debugging table:", error);
      const btn = document.getElementById("debug-table-btn");
      btn.textContent = "❌ Error";
      setTimeout(() => {
        btn.textContent = "🐛 Debug Table";
        btn.disabled = false;
      }, 2000);
    }
  }

  sendMessage(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          reject(
            new Error(
              chrome.runtime.lastError.message ||
                String(chrome.runtime.lastError),
            ),
          );
        } else if (response && response.error) {
          reject(new Error(response.error));
        } else {
          resolve(response);
        }
      });
    });
  }
}

// Initialize popup when DOM is loaded
document.addEventListener("DOMContentLoaded", () => {
  new CDCPopupManager();
});
