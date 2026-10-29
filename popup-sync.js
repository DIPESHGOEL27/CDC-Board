// Popup controls for contributor mode (see sync.js).
(() => {
  const $ = (id) => document.getElementById(id);
  const send = (action, extra = {}) => chrome.runtime.sendMessage({ action, ...extra });

  function formatAgo(ms) {
    if (!ms) return "never";
    const minutes = Math.round((Date.now() - ms) / 60000);
    return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
  }

  async function render() {
    const status = await send("cdcSyncStatus");
    const connected = Boolean(status?.connected);
    $("cdcSyncStatus").textContent = connected
      ? `Connected · ${status.contributions || 0} contributions · last ${formatAgo(status.lastContributionAt)}` +
        (status.lastResult ? ` · ${status.lastResult}` : "")
      : "Not connected. Connect to share fresh ERP data with classmates and get board alerts.";
    $("cdcSyncContributeRow").style.display = connected ? "block" : "none";
    $("cdcSyncContribute").checked = status?.contributor !== false;
    $("cdcSyncConnect").style.display = connected ? "none" : "inline-block";
    for (const id of ["cdcSyncRun", "cdcSyncOpen", "cdcSyncDisconnect"]) {
      $(id).style.display = connected ? "inline-block" : "none";
    }
    $("cdcSyncOpen").dataset.url = status?.siteUrl || "";
  }

  async function act(button, action, extra) {
    button.disabled = true;
    try {
      const result = await send(action, extra);
      if (!result?.success) $("cdcSyncStatus").textContent = `Failed: ${result?.error || "unknown error"}`;
    } finally {
      button.disabled = false;
      await render();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("cdcSyncConnect").addEventListener("click", (e) => act(e.currentTarget, "cdcSyncConnect"));
    $("cdcSyncRun").addEventListener("click", (e) => act(e.currentTarget, "cdcSyncRunNow"));
    $("cdcSyncDisconnect").addEventListener("click", (e) => act(e.currentTarget, "cdcSyncDisconnect"));
    $("cdcSyncContribute").addEventListener("change", (e) =>
      act(e.currentTarget, "cdcSyncSetContributor", { enabled: e.currentTarget.checked }),
    );
    $("cdcSyncOpen").addEventListener("click", (e) => {
      const url = e.currentTarget.dataset.url;
      if (url) chrome.tabs.create({ url });
    });
    render();
  });
})();
