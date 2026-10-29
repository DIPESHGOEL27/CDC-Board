# 🎯 CDC Notice Board Monitor

A Chrome extension that automatically monitors the CDC notice board at IIT Kharagpur for new notices, providing real-time updates and comprehensive notice management.

## 🚀 Features

### 🔍 Intelligent Notice Monitoring

- **Automated Monitoring**: Continuously checks the CDC notice board for new notices
- **Real-time Updates**: Configurable check intervals (1-60 minutes)
- **Duplicate Prevention**: Advanced deduplication system to prevent duplicate notices
- **Background Processing**: Monitors notices even when the page is not active

### 🔔 Smart Notifications

- **Browser Alerts**: Desktop notifications for new notices
- **Badge Counter**: Shows number of tracked notices on the extension icon
- **Notice Highlights**: Visual indicators for different types of notices
- **Real-time Sync**: Notices view updates automatically with background monitoring

### 📊 Data Management

- **Notice Archive**: View all collected notices with search and filter capabilities
- **Export Functionality**: Export notice data for backup or analysis
- **Debug Tools**: Built-in tools for troubleshooting and data cleanup
- **Duplicate Cleanup**: One-click removal of duplicate notices

## 📋 How It Works

### 1. **Monitoring Process**

```
CDC Notice Board → Background Script → Content Analysis → Notice Detection
```

- Monitors the CDC notice board page: `https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp`
- Extracts notice content and metadata using both API and page-based methods
- Identifies new notices by comparing with stored data
- Provides fallback mechanisms for reliable monitoring

### 2. **Notice Detection & Processing**

```
Notice Content → Deduplication → Storage → User Notification
```

- **Content Extraction**: Preserves formatting and line breaks from original notices
- **Deduplication**: Uses unique identifiers (ID + DateTime) to prevent duplicates
- **Storage Sync**: Maintains consistency between background tracking and notices view
- **Alert System**: Notifies users only for genuinely new notices

## 🛠️ Installation & Setup

### 1. **Install Extension**

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top-right)
4. Click "Load unpacked" and select the extension folder
5. Pin the extension to your toolbar for easy access

### 2. **Set Up Monitoring**

1. Log in to your ERP account
2. Navigate to the CDC Notice Board page: `https://erp.iitkgp.ac.in/TrainingPlacementSSO/Notice.jsp`
3. Click the extension icon and click "Start Monitoring"
4. The extension will begin monitoring for new notices

### 3. **Configure Settings**

1. Click the extension icon to open the popup
2. Set your preferred check interval (default: 5 minutes)
3. Enable/disable browser alerts as needed
4. Use "Check Now" to manually trigger a check

## ⚙️ Usage

### 📱 Extension Popup

- **Monitor Status**: Shows if monitoring is active
- **Check Interval**: Current monitoring frequency
- **Notice Count**: Total number of tracked notices (deduplicated)
- **Last Update**: When the last check occurred
- **Quick Actions**: Start/stop monitoring, check now, view all notices

### 📄 Notice Viewer

- **All Notices**: Comprehensive view of all collected notices
- **Search & Filter**: Find specific notices by content or type
- **Notice Types**: Color-coded indicators for different notice categories
- **Export Options**: Download notice data as JSON
- **Debug Tools**: Fix duplicates and troubleshoot issues
- **Auto-refresh**: Automatically updates when new notices are detected

### 🔧 Advanced Features

- **Dual Monitoring**: Uses both API and page-based methods for reliability
- **Context Preservation**: Maintains original notice formatting and line breaks
- **Fallback System**: Automatically switches to page-based monitoring if API fails
- **Debug Console**: Detailed logging available in browser console on CDC page

## 🔧 Configuration Options

### ⏰ Monitoring Settings

- **Check Interval**: 1-60 minutes (default: 5 minutes)
- **Browser Alerts**: Enable/disable desktop notifications
- **Auto-start**: Monitoring starts automatically when visiting the notice board
- **Refresh Notifications**: Optional notifications for each refresh cycle

### 📊 Data Management

- **Notice Storage**: All notices are stored locally in Chrome's storage
- **Duplicate Handling**: Automatic deduplication with manual cleanup options
- **Export/Import**: Backup and restore notice data
- **Storage Debugging**: Tools to analyze and fix storage issues

## 🎨 Notice Types

The extension categorizes notices into different types with color-coded indicators:

- **🔴 PLACEMENT**: Placement-related notices and opportunities
- **🟡 INTERNSHIP**: Internship announcements and applications
- **🟢 WORKSHOP**: Training sessions and workshops
- **🔵 SEMINAR**: Educational seminars and webinars
- **🟣 TRAINING**: Skill development and training programs
- **🟠 EVENT**: General events and announcements
- **⚪ GENERAL**: Other notices and information

## 🛡️ Privacy & Security

- **Local Storage**: All data is stored locally in your browser
- **No External APIs**: No data is sent to external servers (except to CDC's own API)
- **Secure Access**: Only accesses the official CDC notice board
- **Permission-based**: Requires explicit permissions for functionality

## 🔍 Troubleshooting

### Common Issues

1. **Extension not monitoring**: Make sure you're logged into the ERP and have started monitoring
2. **No new notices detected**: Check if you're on the correct notice board page
3. **Duplicate notices**: Use the "Fix Duplicates" button in the notice viewer
4. **Authentication issues**: Re-login to ERP if you get authentication errors

### Debug Tools

- **Fix Duplicates**: Remove duplicate notices with one click
- **Export Data**: Download all notice data for analysis
- **Console Logs**: Check browser console on CDC page for detailed refresh logs
- **Storage Debug**: View and analyze stored notice data

## 📋 Requirements

- **Browser**: Chrome 88+ (Manifest V3 support)
- **Permissions**:
  - Access to CDC notice board domain
  - Storage permission for data persistence
  - Notifications permission for alerts
  - Scripting permission for content extraction
- **Network**: Access to IIT Kharagpur ERP system

## 🏗️ Technical Details

### Architecture

- **Manifest V3**: Uses modern Chrome extension architecture
- **Service Worker**: Background script for continuous monitoring
- **Content Script**: Injected into notice board page for data extraction
- **Storage API**: Chrome's local storage for data persistence
- **Alarm API**: Chrome's alarm system for scheduled monitoring

### File Structure

```
├── manifest.json          # Extension configuration
├── background.js          # Background monitoring service
├── content.js            # Notice board content extraction
├── popup.html/js         # Extension popup interface
├── notices-view.html/js  # Full notice viewer
├── options.html/js       # Extension options page
├── utils.js              # Utility functions
└── icons/               # Extension icons
```

### Key Features

- **Dual API Support**: Uses both XML API and page scraping for reliability
- **Smart Deduplication**: Prevents duplicate notices using unique identifiers
- **Real-time Sync**: Background monitoring syncs with notices view
- **Fallback Mechanisms**: Automatic failover when primary methods fail
- **Comprehensive Logging**: Detailed logs for debugging and monitoring

## 🤝 Contributing

Feel free to contribute to this project by:

- Reporting bugs and issues
- Suggesting new features
- Submitting pull requests
- Improving documentation

## 📄 License

This project is open source and available under the MIT License.

---

**Note**: This extension is designed specifically for IIT Kharagpur's CDC notice board system. Make sure you're logged into the ERP system for the extension to work properly.

## 📈 Version History

### v2.0

- Removed automatic ICS generation and calendar integration
- Enhanced notice monitoring with dual API support
- Improved deduplication and storage management
- Added real-time sync between background and notices view
- Comprehensive cleanup of deprecated features

### v1.x

- Initial release with basic notice monitoring
- Calendar integration features (deprecated)
- Email notifications (deprecated)
