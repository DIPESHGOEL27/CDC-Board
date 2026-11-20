// CDC Board on ERP's job grid (TPStudent.jsp, #grid37, inside the "CAREER DEVELOPMENT CENTRE" frame): orders it with
// open jobs you haven't applied to first, closing soonest at the top, then open jobs you applied to, then ones that open
// later, then closed ones; and colours each row by where it stands. A bar above the grid counts each group and switches
// back to ERP's own order.
//
// Runs in the page's own world (manifest "world": "MAIN") because only the page's jqGrid (4.5.2, loadonce) can reorder
// rows across all its pages; a <script> injected from the isolated world is blocked by ERP's CSP. Needs erp-job-order.js
// loaded first. Uses only the page's jQuery and the grid's own data: nothing is sent anywhere.
(function () {
  "use strict";
  const order = window.CdcJobOrder;
  if (!order || window.__cdcBoardJobGrid) return;
  window.__cdcBoardJobGrid = true;

  const GRID_ID = "grid37";
  const BAR_ID = "cdc-board-jobs-bar";
  const OFF_KEY = "cdcBoard.jobOrderOff"; // the student chose ERP's order (this browser, ERP's site storage)
  const WAIT_MS = 500;
  const WAIT_TRIES = 240; // two minutes for ERP to load the grid
  const ROW_CLASSES = ["cdc-urgent", "cdc-open", "cdc-applied", "cdc-upcoming", "cdc-closed"];
  const GROUPS = [
    { cls: "cdc-urgent", label: "Not applied, closes within 24 h" },
    { cls: "cdc-open", label: "Open, not applied" },
    { cls: "cdc-applied", label: "Open, applied" },
    { cls: "cdc-upcoming", label: "Opens later" },
    { cls: "cdc-closed", label: "Closed" },
  ];

  let erpSort = null; // ERP's own sort column and direction, to switch back to
  let userSorted = false; // the student clicked a column header: leave their sort alone

  const isOff = () => {
    try {
      return localStorage.getItem(OFF_KEY) === "1";
    } catch {
      return false;
    }
  };
  const setOff = (off) => {
    try {
      if (off) localStorage.setItem(OFF_KEY, "1");
      else localStorage.removeItem(OFF_KEY);
    } catch {
      // storage blocked: the choice lasts for this page
    }
  };

  const params = () => {
    const el = document.getElementById(GRID_ID);
    return el && el.p ? el.p : null;
  };

  const rowClass = (info) =>
    info.urgent
      ? "cdc-urgent"
      : { open: "cdc-open", applied: "cdc-applied", upcoming: "cdc-upcoming", closed: "cdc-closed" }[info.state] || null;

  const infoOf = (row, now) =>
    order.classify({ applied: row.apply, start: row.resumedeadline_st, end: row.resumedeadline }, now);

  /** Puts the grid's data in CDC Board's order (keeping jqGrid's id index right) and shows page 1. */
  function applyOrder($grid) {
    const p = params();
    if (!p || !Array.isArray(p.data) || !p.data.length || isOff() || userSorted) return;
    const ordered = order.orderRows(p.data, Date.now());
    if (!p.sortname && ordered.every((row, i) => row === p.data[i])) return; // already in order: nothing to redo
    if (!erpSort) erpSort = { sortname: p.sortname, sortorder: p.sortorder };
    const idOf = new Map();
    for (const [rowId, i] of Object.entries(p._index || {})) idOf.set(p.data[i], rowId);
    const index = {};
    ordered.forEach((row, i) => {
      if (idOf.has(row)) index[idOf.get(row)] = i;
    });
    p.data = ordered;
    p._index = index;
    // No sort column, so jqGrid shows the data as ordered rather than re-sorting it.
    $grid.jqGrid("setGridParam", { sortname: "", page: 1 }).trigger("reloadGrid");
  }

  function useErpOrder($grid) {
    const p = params();
    if (!p) return;
    const sort = erpSort || { sortname: "resumedeadline", sortorder: "desc" };
    $grid.jqGrid("setGridParam", { sortname: sort.sortname, sortorder: sort.sortorder, page: 1 }).trigger("reloadGrid");
  }

  /** Colours the rows on the page shown, from their own cells (works whatever order they are in). */
  function colourRows() {
    const table = document.getElementById(GRID_ID);
    if (!table) return;
    const now = Date.now();
    for (const tr of table.querySelectorAll("tr.jqgrow")) {
      const cell = (name) => (tr.querySelector(`td[aria-describedby="${GRID_ID}_${name}"]`) || {}).textContent || "";
      const cls = rowClass(order.classify({ applied: cell("apply"), start: cell("resumedeadline_st"), end: cell("resumedeadline") }, now));
      tr.classList.remove(...ROW_CLASSES);
      if (cls) tr.classList.add(cls);
    }
  }

  /** The bar above the grid: what the colours mean, how many jobs in each group, and the order switch. */
  function renderBar($grid) {
    const p = params();
    const box = document.getElementById(`gbox_${GRID_ID}`);
    if (!p || !box || !box.parentNode) return;
    let bar = document.getElementById(BAR_ID);
    if (!bar) {
      bar = document.createElement("div");
      bar.id = BAR_ID;
      box.parentNode.insertBefore(bar, box);
    }
    const now = Date.now();
    const counts = {};
    for (const row of p.data || []) {
      const cls = rowClass(infoOf(row, now));
      if (cls) counts[cls] = (counts[cls] || 0) + 1;
    }

    const title = document.createElement("span");
    title.className = "cdc-bar-title";
    const off = isOff() || userSorted;
    title.textContent = userSorted
      ? "CDC Board: colours on, sorted by the column you chose"
      : off
        ? "CDC Board: colours on, ERP's order"
        : "CDC Board: open jobs you haven't applied to first, closing soonest at the top";

    const chips = GROUPS.filter((g) => counts[g.cls]).map((g) => {
      const chip = document.createElement("span");
      chip.className = `cdc-chip ${g.cls}`;
      chip.textContent = `${g.label}: ${counts[g.cls]}`;
      return chip;
    });

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "cdc-bar-toggle";
    toggle.textContent = off ? "Sort with CDC Board" : "Show ERP's order";
    toggle.addEventListener("click", () => {
      if (off) {
        setOff(false);
        userSorted = false;
        applyOrder($grid);
      } else {
        setOff(true);
        useErpOrder($grid);
      }
      renderBar($grid);
    });

    bar.replaceChildren(title, ...chips, toggle);
  }

  function start($) {
    const $grid = $(`#${GRID_ID}`);
    // Every page shown, sorted or paged: colour it and refresh the counts.
    $grid.on("jqGridAfterGridComplete", () => {
      colourRows();
      renderBar($grid);
    });
    // The student sorted by a column: their choice stands until they ask for CDC Board's order again.
    $grid.on("jqGridSortCol", () => {
      userSorted = true;
      setTimeout(() => renderBar($grid), 0);
    });
    // ERP reloaded the grid (its refresh button): order the new data too.
    $grid.on("jqGridAfterLoadComplete", () => setTimeout(() => applyOrder($grid), 0));
    applyOrder($grid);
    colourRows();
    renderBar($grid);
  }

  let tries = 0;
  (function waitForGrid() {
    const p = params();
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.jqGrid && p && Array.isArray(p.data) && p.data.length) {
      start(window.jQuery);
      return;
    }
    if (++tries < WAIT_TRIES) setTimeout(waitForGrid, WAIT_MS);
  })();
})();
