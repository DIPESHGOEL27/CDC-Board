# 🔧 Extension Debug Checklist

## Current Issue: "No Notices Found" in Extension View

The extension view is showing "No Notices Found" which means no data is being loaded. Here's what to check:

## ✅ Step-by-Step Debugging

### 1. **Check if Extension is Loaded**

- Go to `chrome://extensions/`
- Find "CDC Notice Board Monitor"
- Make sure it's **enabled**
- If there are errors, click "Errors" to see details

### 2. **Open Notice Board & Start Monitoring**

- Visit: https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp
- **Login if needed**
- Click the extension icon (📢)
- Click **"Start Monitoring"**
- Click **"🐛 Debug Table"** (check console for output)

### 3. **Force Data Collection**

- Click **"Check Now"** in the popup
- Wait 5-10 seconds
- Click **"📄 View All Notices"**

### 4. **Check Debug Info**

- In the notice view, click **"🔍 Debug Storage"**
- Check browser console for detailed output
- Click **"🚀 Force Refresh"** if no data found

### 5. **Manual Console Test**

On the Notice Board page, open browser console (F12) and run:

```javascript
// Check if table exists
console.log("Table found:", !!document.querySelector("#grid54"));

// Count rows
const rows = document.querySelectorAll("#grid54 tbody tr.jqgrow");
console.log("Notice rows found:", rows.length);

// Test extraction
if (typeof extractNoticesFromTable === "function") {
  const notices = extractNoticesFromTable();
  console.log("Extracted notices:", notices.length, notices);
} else {
  console.log("extractNoticesFromTable function not found");
}

// Debug table structure
if (typeof debugCDCTable === "function") {
  debugCDCTable();
} else {
  console.log("debugCDCTable function not found");
}
```

## 🔍 What Each Debug Shows

### Debug Storage Output:

- **`lastNotices: 0 entries`** = No notices stored yet
- **`fullNoticesCache: 0 entries`** = No cached content
- **`Monitor status: isMonitoring: false`** = Monitoring not started

### Force Refresh Actions:

1. Checks if monitoring is active
2. Starts monitoring if needed
3. Forces immediate data check
4. Waits 3 seconds then reloads view

## 🚨 Common Issues & Solutions

### Issue: "Extension context invalidated"

**Solution:** Reload the extension in chrome://extensions

### Issue: "No CDC notice board tabs found"

**Solution:** Keep the notice board page open

### Issue: "Table #grid54 not found"

**Solution:** Make sure you're on the correct page and logged in

### Issue: "Monitor status: isMonitoring: false"

**Solution:** Click "Start Monitoring" in the popup

### Issue: "lastNotices: 0 entries" after monitoring

**Solution:** The fixes we made should resolve the extraction issues

## 📊 Expected Results After Fixes

With the column mapping fixes, you should see:

- **86 notices** in storage debug
- **Notice rows found: 86** in console test
- **Extracted notices: 86** in manual test
- Notices display in the view with proper content

## 🔄 If Still No Data

1. **Check console errors** in both the notice board page and extension popup
2. **Verify login status** - extension needs authenticated session
3. **Try different browser** or incognito mode
4. **Check network requests** in DevTools Network tab when clicking "Check Now"

The main fixes address the table column parsing, so if the extension can access the page and start monitoring, it should now detect all 86 notices correctly.
