// CDC Notice Monitor Options Manager
class OptionsManager {
  constructor() {
    this.init();
  }

  async init() {
    await this.loadSettings();
    this.setupEventListeners();
  }

  setupEventListeners() {
    // Email form
    document.getElementById("emailForm").addEventListener("submit", (e) => {
      e.preventDefault();
      this.saveEmailSettings();
    });

    // Monitor form
    document.getElementById("monitorForm").addEventListener("submit", (e) => {
      e.preventDefault();
      this.saveMonitorSettings();
    });

    // Event form
    document.getElementById("eventForm").addEventListener("submit", (e) => {
      e.preventDefault();
      this.saveEventSettings();
    });

    // Advanced form
    document.getElementById("advancedForm").addEventListener("submit", (e) => {
      e.preventDefault();
      this.saveAdvancedSettings();
    });

    // Data management buttons
    document.getElementById("exportData").addEventListener("click", () => {
      this.exportData();
    });

    document.getElementById("importData").addEventListener("click", () => {
      document.getElementById("importFile").click();
    });

    document.getElementById("importFile").addEventListener("change", (e) => {
      this.importData(e.target.files[0]);
    });

    document.getElementById("clearNotices").addEventListener("click", () => {
      this.clearNotices();
    });

    document.getElementById("clearAllData").addEventListener("click", () => {
      this.clearAllData();
    });

    document.getElementById("resetSettings").addEventListener("click", () => {
      this.resetSettings();
    });
  }

  async loadSettings() {
    try {
      // Load from sync storage (email settings)
      const syncData = await chrome.storage.sync.get([
        "userEmail",
        "autoEmailEvents",
        "emailNotifications",
        "autoDownloadIcs",
        "eventKeywords",
        "autoProcessEvents",
        "includeReminders",
        "apiEndpoint",
        "debugMode",
      ]);

      // Load from local storage (monitor settings)
      const localData = await chrome.storage.local.get([
        "refreshInterval",
        "browserAlertsEnabled",
      ]);

      // Populate email settings
      document.getElementById("userEmail").value = syncData.userEmail || "";
      document.getElementById("autoEmailEvents").checked =
        syncData.autoEmailEvents || false;
      document.getElementById("emailNotifications").checked =
        syncData.emailNotifications !== false;
      document.getElementById("autoDownloadIcs").checked =
        syncData.autoDownloadIcs !== false;

      // Populate monitor settings
      const intervalMinutes = (localData.refreshInterval || 300000) / 60000;
      document.getElementById("refreshInterval").value = intervalMinutes;
      document.getElementById("browserAlertsEnabled").checked =
        localData.browserAlertsEnabled !== false;

      // Populate event settings
      document.getElementById("eventKeywords").value =
        syncData.eventKeywords || "";
      document.getElementById("autoProcessEvents").checked =
        syncData.autoProcessEvents || false;
      document.getElementById("includeReminders").checked =
        syncData.includeReminders !== false;

      // Populate advanced settings
      document.getElementById("apiEndpoint").value = syncData.apiEndpoint || "";
      document.getElementById("debugMode").checked =
        syncData.debugMode || false;
    } catch (error) {
      console.error("Error loading settings:", error);
      this.showStatus("Error loading settings", "error");
    }
  }

  async saveEmailSettings() {
    try {
      const settings = {
        userEmail: document.getElementById("userEmail").value.trim(),
        autoEmailEvents: document.getElementById("autoEmailEvents").checked,
        emailNotifications:
          document.getElementById("emailNotifications").checked,
        autoDownloadIcs: document.getElementById("autoDownloadIcs").checked,
      };

      await chrome.storage.sync.set(settings);
      this.showStatus("Email settings saved successfully!", "success");
    } catch (error) {
      console.error("Error saving email settings:", error);
      this.showStatus("Error saving email settings", "error");
    }
  }

  async saveMonitorSettings() {
    try {
      const interval =
        parseInt(document.getElementById("refreshInterval").value) * 60000;
      const browserAlerts = document.getElementById(
        "browserAlertsEnabled"
      ).checked;

      // Save to local storage
      await chrome.storage.local.set({
        refreshInterval: interval,
        browserAlertsEnabled: browserAlerts,
      });

      // Send messages to background script if available
      if (chrome.runtime) {
        try {
          await chrome.runtime.sendMessage({
            action: "setInterval",
            minutes: interval / 60000,
          });

          await chrome.runtime.sendMessage({
            action: "setBrowserAlerts",
            enabled: browserAlerts,
          });
        } catch (error) {
          console.log(
            "Background script not available, settings saved locally"
          );
        }
      }

      this.showStatus("Monitor settings saved successfully!", "success");
    } catch (error) {
      console.error("Error saving monitor settings:", error);
      this.showStatus("Error saving monitor settings", "error");
    }
  }

  async saveEventSettings() {
    try {
      const settings = {
        eventKeywords: document.getElementById("eventKeywords").value.trim(),
        autoProcessEvents: document.getElementById("autoProcessEvents").checked,
        includeReminders: document.getElementById("includeReminders").checked,
      };

      await chrome.storage.sync.set(settings);
      this.showStatus("Event settings saved successfully!", "success");
    } catch (error) {
      console.error("Error saving event settings:", error);
      this.showStatus("Error saving event settings", "error");
    }
  }

  async saveAdvancedSettings() {
    try {
      const settings = {
        apiEndpoint: document.getElementById("apiEndpoint").value.trim(),
        debugMode: document.getElementById("debugMode").checked,
      };

      await chrome.storage.sync.set(settings);
      this.showStatus("Advanced settings saved successfully!", "success");
    } catch (error) {
      console.error("Error saving advanced settings:", error);
      this.showStatus("Error saving advanced settings", "error");
    }
  }

  async exportData() {
    try {
      const [syncData, localData] = await Promise.all([
        chrome.storage.sync.get(),
        chrome.storage.local.get(),
      ]);

      const exportData = {
        syncData,
        localData,
        exportDate: new Date().toISOString(),
        version: "2.0",
      };

      const blob = new Blob([JSON.stringify(exportData, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `cdc_monitor_backup_${
        new Date().toISOString().split("T")[0]
      }.json`;
      link.click();
      URL.revokeObjectURL(url);

      this.showStatus("Data exported successfully!", "success");
    } catch (error) {
      console.error("Error exporting data:", error);
      this.showStatus("Error exporting data", "error");
    }
  }

  async importData(file) {
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (data.syncData) {
        await chrome.storage.sync.set(data.syncData);
      }
      if (data.localData) {
        await chrome.storage.local.set(data.localData);
      }

      await this.loadSettings();
      this.showStatus("Data imported successfully!", "success");
    } catch (error) {
      console.error("Error importing data:", error);
      this.showStatus(
        "Error importing data. Please check the file format.",
        "error"
      );
    }
  }

  async clearNotices() {
    if (
      confirm(
        "Are you sure you want to clear all stored notices? This cannot be undone."
      )
    ) {
      try {
        await chrome.storage.local.set({ lastNotices: {} });
        this.showStatus("Notices cleared successfully!", "success");
      } catch (error) {
        console.error("Error clearing notices:", error);
        this.showStatus("Error clearing notices", "error");
      }
    }
  }

  async clearAllData() {
    if (
      confirm(
        "Are you sure you want to clear ALL data including settings? This cannot be undone."
      )
    ) {
      try {
        await Promise.all([
          chrome.storage.sync.clear(),
          chrome.storage.local.clear(),
        ]);
        await this.loadSettings();
        this.showStatus("All data cleared successfully!", "success");
      } catch (error) {
        console.error("Error clearing all data:", error);
        this.showStatus("Error clearing all data", "error");
      }
    }
  }

  async resetSettings() {
    if (confirm("Reset all settings to default values?")) {
      try {
        // Clear all settings
        await chrome.storage.sync.clear();

        // Set default values
        const defaults = {
          emailNotifications: true,
          autoDownloadIcs: true,
          includeReminders: true,
          refreshInterval: 300000, // 5 minutes
          browserAlertsEnabled: true,
        };

        await chrome.storage.sync.set(defaults);
        await chrome.storage.local.set({
          refreshInterval: defaults.refreshInterval,
          browserAlertsEnabled: defaults.browserAlertsEnabled,
        });

        await this.loadSettings();
        this.showStatus("Settings reset to defaults!", "success");
      } catch (error) {
        console.error("Error resetting settings:", error);
        this.showStatus("Error resetting settings", "error");
      }
    }
  }

  showStatus(message, type) {
    const statusDiv = document.getElementById("status-message");
    statusDiv.textContent = message;
    statusDiv.className = `status-message status-${type}`;
    statusDiv.style.display = "block";

    // Auto-hide after 5 seconds
    setTimeout(() => {
      statusDiv.style.display = "none";
    }, 5000);
  }
}

// Initialize the options manager when the page loads
document.addEventListener("DOMContentLoaded", () => {
  new OptionsManager();
});
