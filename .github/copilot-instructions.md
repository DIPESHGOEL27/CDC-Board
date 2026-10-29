# CDC Notice Board Monitor - AI Agent Instructions

## Architecture Overview

Chrome Extension (Manifest V3) monitoring IIT Kharagpur's CDC notice board with three-layer architecture:

```
background.js (Service Worker) ←→ content.js (Page Script) ←→ notices-view.js (UI)
         ↓                              ↓
    Chrome Storage              CDC Page DOM (#grid54)
```

### Data Flow

1. **API Method** (primary, often fails with 404): `background.js` fetches from `/TrainingPlacementSSO/intern_notice.php`
2. **Page Fallback** (reliable): `background.js` programmatically injects `content.js` + `utils.js`, extracts from `#grid54` table
3. **Storage**: Notices stored in `chrome.storage.local` as `lastNotices` (Map) and `fullNoticesCache`

## Critical Code Patterns

### CDC Table Structure (in `utils.js`)

The jqGrid table `#grid54` uses `hidden: true` for some columns. Hidden columns are **NOT rendered in the DOM**.

**jqGrid Configuration (from Notice.jsp):**

- `rownumbers: true` - Adds row number column at position 0
- Hidden columns: `id`, `noticeby`, `upload`, `deactive` (not in DOM)

**Actual DOM Cell Mapping:**

```javascript
// Cell 0: Row number (from rownumbers: true)
// Cell 1: type (PLACEMENT/INTERNSHIP)
// Cell 2: category (Subject - CV Submission, PPT, etc.)
// Cell 3: company (Company Name)
// Cell 4: notice (Notice Content - has ViewNotice onclick, title has full text)
// Cell 5: noticeat (DateTime - "14-07-2025 13:25")
// Cell 6: view1 (Download links/attachments)
// Cell 7: view (View action column)
```

**Key insights:**

- Full notice content is in `cells[4].getAttribute("title")`, not the visible text
- Notice ID is extracted from `onclick="ViewNotice('2025-2026','2548')"` in cell 4's anchor
- The ViewNotice function opens `ShowContent.jsp?year=YEAR&id=NOTICE_ID`

### ViewNotice Pattern

Each notice has an anchor with onclick calling ViewNotice:

```javascript
// In cell 4 (notice column):
<a href="#" onclick="ViewNotice('2025-2026','2548')">
  Notice text...
</a>;

// Extract year and ID:
const onclickAttr = cells[4]?.querySelector("a")?.getAttribute("onclick") || "";
const match = onclickAttr.match(
  /ViewNotice\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
);
// match[1] = "2025-2026" (academic year)
// match[2] = "2548" (notice ID)
```

### Message Passing Pattern

```javascript
// Background → Content Script
chrome.tabs.sendMessage(tabId, { action: "getNotices" });

// Content Script handler (content.js lines 21-80)
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getNotices") {
    const notices = extractNoticesFromTable();
    sendResponse({ notices });
  }
});
```

### Deduplication Key

Notices use `uniqueKey: "${noticeId}-${dateTime}"` for deduplication across storage.

## Common Debugging Issues

1. **"Receiving end does not exist"**: Content script not injected. Background now programmatically injects via `chrome.scripting.executeScript()` before messaging.

2. **API returns 404**: Expected behavior - CDC requires SSO cookies. Fallback to page extraction is the reliable path.

3. **Null element errors in `notices-view.js`**: Always use null checks for DOM elements since optional features may not have corresponding HTML elements.

## File Responsibilities

| File              | Role                                                                         |
| ----------------- | ---------------------------------------------------------------------------- |
| `background.js`   | Service worker: monitoring loop, API calls, storage, notifications           |
| `content.js`      | Injected into CDC page: extracts notices, handles messages                   |
| `utils.js`        | Shared extraction functions: `extractNoticesFromTable()`, attachment parsing |
| `notices-view.js` | UI manager: renders notices, filters, settings                               |
| `popup.js`        | Extension popup: quick status and controls                                   |

## Testing Changes

1. Reload extension at `chrome://extensions`
2. Refresh CDC page (or close/reopen to trigger content script injection)
3. Check browser console for `🔍`, `📊`, `✅`, `❌` prefixed logs
4. Use "Debug Pipeline" button in notices-view for full flow test

## URL Patterns

```
https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp  (main page)
https://erp.iitkgp.ac.in/TrainingPlacement/intern_notice.php  (API, often 404)
```
