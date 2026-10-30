function extractNoticesFromTable() {
  const notices = [];

  try {
    // Find the main grid table containing notices
    const gridTable = document.querySelector("#grid54");
    if (!gridTable) {
      console.log("Notice grid table not found");
      return notices;
    }

    // Get all notice rows (skip header row)
    const noticeRows = gridTable.querySelectorAll("tr.jqgrow");

    noticeRows.forEach((row, index) => {
      try {
        // Extract notice ID from row ID attribute (jqGrid sets this to the record ID)
        const rowId = row.getAttribute("id");

        // Get all cells in the row
        const cells = row.querySelectorAll("td");

        if (cells.length >= 7) {
          // CDC jqGrid ACTUAL column mapping (hidden columns NOT rendered in DOM):
          // jqGrid config: rownumbers: true (adds row number column)
          // Hidden columns (id, noticeby, upload, deactive) are NOT in DOM
          //
          // Cell 0: Row number (from rownumbers: true)
          // Cell 1: type (PLACEMENT/INTERNSHIP)
          // Cell 2: category (Subject - CV Submission, PPT, etc.)
          // Cell 3: company (Company Name)
          // Cell 4: notice (Notice Content - has ViewNotice onclick, title has full text)
          // Cell 5: noticeat (DateTime - "14-07-2025 13:25")
          // Cell 6: view1 (Download links/attachments)
          // Cell 7: view (View action column, may not exist)

          // Extract notice ID from ViewNotice onclick in cell 4
          // Format: onclick="ViewNotice('2025-2026','2548')"
          const noticeCell = cells[4];
          const onclickAttr =
            noticeCell?.querySelector("a")?.getAttribute("onclick") || "";
          const viewNoticeMatch = onclickAttr.match(
            /ViewNotice\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/,
          );

          let noticeId = rowId || index.toString();
          let academicYear = "";

          if (viewNoticeMatch) {
            academicYear = viewNoticeMatch[1]; // e.g., "2025-2026"
            noticeId = viewNoticeMatch[2]; // e.g., "2548"
          }

          // Get full content from title attribute (this contains the complete notice text)
          const fullContent =
            cells[4]?.getAttribute("title") ||
            cells[4]?.textContent?.trim() ||
            "";
          const companyName =
            cells[3]?.getAttribute("title") ||
            cells[3]?.textContent?.trim() ||
            "";
          const category =
            cells[2]?.getAttribute("title") ||
            cells[2]?.textContent?.trim() ||
            "";
          const noticeType = cells[1]?.textContent?.trim() || "GENERAL";
          const dateTime = cells[5]?.textContent?.trim() || "";

          const notice = {
            id: noticeId,
            serialNo: cells[0]?.textContent?.trim() || "",
            type: noticeType, // INTERNSHIP/PLACEMENT
            category: category, // Category like "CV Submission", "PPT", etc.
            subject: category, // Use category as subject
            title: companyName, // Company name serves as title
            company: companyName,
            companyName: companyName,
            content: fullContent, // Full notice content from title attribute
            fullContent: fullContent, // Store as both for compatibility
            noticeBy: "", // Hidden column - not in DOM
            dateTime: dateTime, // Notice time
            noticeTime: dateTime,
            time: dateTime, // Multiple time field names for compatibility
            academicYear: academicYear, // From ViewNotice onclick
            actions: cells[6]?.textContent?.trim() || "",

            // Extract attachments from the download/actions column (Cell 6 = view1)
            attachments: extractAttachmentsFromCell(cells[6]),

            // Check if notice has attachments
            hasAttachments: hasAttachmentLinks(cells[6]),

            // Generate unique key for tracking (same format as background.js expects)
            uniqueKey: `${noticeId}-${dateTime || Date.now()}`,

            // Generate link to notice details using extracted year and ID
            link: academicYear
              ? `https://erp.iitkgp.ac.in/TrainingPlacementSSO/ShowContent.jsp?year=${academicYear}&id=${noticeId}`
              : generateNoticeLink(noticeId),

            // Extract additional metadata
            isActive: !row.classList.contains("deactivated"),
            hasUpload:
              fullContent.includes("upload") ||
              fullContent.includes("Upload") ||
              hasAttachmentLinks(cells[6]),

            // Parse notice time for sorting/filtering
            timestamp: parseNoticeTime(dateTime),

            // Extract company name for easier filtering
            companyName: extractCompanyName(companyName),
            // Try to extract more detailed content from the content cell
            detailedContent: fullContent,

            // Determine if this is an event notice
            isEvent: isEventNotice(category + " " + fullContent),

            // Full row HTML for debugging
            rowHtml: row.outerHTML,

            // Add debugging info
            _debug: {
              cellCount: cells.length,
              rowId: rowId,
              extractedId: noticeId,
              extractedYear: academicYear,
              viewNoticeMatch: !!viewNoticeMatch,
              hasTitleAttr: !!cells[4]?.getAttribute("title"),
              contentLength: fullContent.length,
              rawDateTime: dateTime,
              rawCategory: category,
              rawCompany: companyName,
              rawType: noticeType,
            },
          };

          notices.push(notice);
        }
      } catch (error) {
        console.error("Error parsing notice row:", error, row);
      }
    });

    console.log(`Extracted ${notices.length} notices from table`);
    return notices;
  } catch (error) {
    console.error("Error extracting notices from table:", error);
    return notices;
  }
}

// Helper function to generate notice detail link
function generateNoticeLink(noticeId) {
  const baseUrl =
    "https://erp.iitkgp.ac.in/TrainingPlacementSSO/ShowContent.jsp";
  const currentYear = new Date().getFullYear();
  const academicYear = `${currentYear}-${currentYear + 1}`;

  return `${baseUrl}?year=${academicYear}&id=${noticeId}`;
}

// Helper function to parse notice time
function parseNoticeTime(timeString) {
  if (!timeString) return null;

  try {
    // Handle format: "08-07-2025 15:53" or "19-06-2025 17:03"
    const parts = timeString.split(" ");
    if (parts.length === 2) {
      const datePart = parts[0];
      const timePart = parts[1];

      const dateComponents = datePart.split("-");
      if (dateComponents.length === 3) {
        const day = parseInt(dateComponents[0]);
        const month = parseInt(dateComponents[1]);
        const year = parseInt(dateComponents[2]);

        // Validate date components
        if (isNaN(day) || isNaN(month) || isNaN(year)) {
          console.warn("Invalid date components:", {
            day,
            month,
            year,
            timeString,
          });
          return null;
        }

        // Validate ranges
        if (
          day < 1 ||
          day > 31 ||
          month < 1 ||
          month > 12 ||
          year < 1900 ||
          year > 2100
        ) {
          console.warn("Date components out of range:", {
            day,
            month,
            year,
            timeString,
          });
          return null;
        }

        // Create date object (month is 0-indexed in JavaScript)
        const date = new Date(year, month - 1, day);

        // Validate that the created date is valid
        if (
          date.getFullYear() !== year ||
          date.getMonth() !== month - 1 ||
          date.getDate() !== day
        ) {
          console.warn("Invalid date created:", {
            input: timeString,
            created: date,
          });
          return null;
        }

        const timeComponents = timePart.split(":");
        if (timeComponents.length === 2) {
          const hours = parseInt(timeComponents[0]);
          const minutes = parseInt(timeComponents[1]);

          if (
            !isNaN(hours) &&
            !isNaN(minutes) &&
            hours >= 0 &&
            hours < 24 &&
            minutes >= 0 &&
            minutes < 60
          ) {
            date.setHours(hours, minutes, 0, 0);
          } else {
            console.warn("Invalid time components:", {
              hours,
              minutes,
              timeString,
            });
            // Still return the date with default time
            date.setHours(0, 0, 0, 0);
          }
        }

        return date;
      }
    }
  } catch (error) {
    console.error("Error parsing notice time:", error, timeString);
  }

  return null;
}

// Helper function to extract clean company name
function extractCompanyName(companyText) {
  if (!companyText) return "";

  // Remove common prefixes and clean up
  return companyText
    .replace(/^(The\s+)?/i, "")
    .replace(/\s+(Pvt\.?\s*Ltd\.?|Limited|Inc\.?|Corp\.?|Company)$/i, "")
    .trim();
}

// Helper function to extract detailed content from notice content cell
function extractDetailedContentFromCell(cell) {
  if (!cell) return "";

  try {
    // First priority: Check title attribute directly on the cell
    const cellTitle = cell.getAttribute("title");
    if (cellTitle && cellTitle.length > 10) {
      return cellTitle.replace(/''/g, "'").trim();
    }

    // Second priority: Look for anchor tags with title attributes that contain full content
    const anchors = cell.querySelectorAll("a[title]");
    if (anchors.length > 0) {
      for (const anchor of anchors) {
        const title = anchor.getAttribute("title");
        if (title && title.length > 50) {
          // Only consider substantial content
          return title.replace(/''/g, "'").trim();
        }
      }
    }

    // Third priority: Look for any element with title attribute
    const elementsWithTitle = cell.querySelectorAll("*[title]");
    for (const element of elementsWithTitle) {
      const title = element.getAttribute("title");
      if (title && title.length > 10) {
        return title.replace(/''/g, "'").trim();
      }
    }

    // Fourth priority: Look for content in onclick attributes
    const onclickElements = cell.querySelectorAll("*[onclick]");
    for (const element of onclickElements) {
      const onclick = element.getAttribute("onclick");
      if (onclick && onclick.includes("ViewNotice")) {
        // Extract content from onclick ViewNotice function if available
        const match = onclick.match(/ViewNotice\([^)]*'([^']*(?:''[^']*)*)'/);
        if (match && match[1]) {
          return match[1].replace(/''/g, "'").trim();
        }
      }
    }

    // Fallback: Use text content
    const textContent = cell.textContent?.trim() || "";
    if (textContent.length > 5) {
      return textContent;
    }

    return "";
  } catch (error) {
    console.error("Error extracting content from cell:", error);
    return cell.textContent?.trim() || "";
  }
}

// Helper function to extract attachments from download/actions cell
function extractAttachmentsFromCell(cell) {
  const attachments = [];

  if (!cell) return attachments;

  try {
    // Find all anchor tags (download links) in the cell
    const links = cell.querySelectorAll("a");

    links.forEach((link) => {
      const href = link.getAttribute("href");
      const onclick = link.getAttribute("onclick");
      const title =
        link.getAttribute("title") || link.textContent?.trim() || "";

      // Check for direct download links
      if (href && href !== "#" && href !== "javascript:void(0)") {
        // Make URL absolute if relative
        const absoluteUrl = href.startsWith("http")
          ? href
          : `https://erp.iitkgp.ac.in${href.startsWith("/") ? "" : "/"}${href}`;

        attachments.push({
          name: extractFileName(href) || title || "Download",
          url: absoluteUrl,
          type: getFileType(href),
          size: null, // Size is usually not available
        });
      }

      // Check for onclick handlers that may contain download logic
      if (onclick) {
        // Extract download URL from onclick function calls
        // Common patterns: downloadFile('url'), window.open('url'), etc.
        const urlMatch = onclick.match(
          /(?:downloadFile|window\.open|location\.href)\s*\(\s*['"]([^'"]+)['"]/i,
        );
        if (urlMatch && urlMatch[1]) {
          const extractedUrl = urlMatch[1];
          const absoluteUrl = extractedUrl.startsWith("http")
            ? extractedUrl
            : `https://erp.iitkgp.ac.in${extractedUrl.startsWith("/") ? "" : "/"}${extractedUrl}`;

          attachments.push({
            name: extractFileName(extractedUrl) || title || "Download",
            url: absoluteUrl,
            type: getFileType(extractedUrl),
            size: null,
          });
        }

        // Check for ShowContent.jsp pattern (notice detail with attachment)
        const showContentMatch = onclick.match(/ShowContent\.jsp\?[^'"]+/i);
        if (showContentMatch) {
          const showContentUrl = `https://erp.iitkgp.ac.in/TrainingPlacementSSO/${showContentMatch[0]}`;
          attachments.push({
            name: title || "View Notice",
            url: showContentUrl,
            type: "notice",
            size: null,
          });
        }
      }
    });

    // Also check for images (download icons) that might have onclick handlers
    const images = cell.querySelectorAll("img[onclick]");
    images.forEach((img) => {
      const onclick = img.getAttribute("onclick");
      const alt = img.getAttribute("alt") || "";

      if (onclick) {
        const urlMatch = onclick.match(
          /(?:downloadFile|window\.open|location\.href)\s*\(\s*['"]([^'"]+)['"]/i,
        );
        if (urlMatch && urlMatch[1]) {
          const extractedUrl = urlMatch[1];
          const absoluteUrl = extractedUrl.startsWith("http")
            ? extractedUrl
            : `https://erp.iitkgp.ac.in${extractedUrl.startsWith("/") ? "" : "/"}${extractedUrl}`;

          attachments.push({
            name: extractFileName(extractedUrl) || alt || "Download",
            url: absoluteUrl,
            type: getFileType(extractedUrl),
            size: null,
          });
        }
      }
    });

    // Remove duplicates based on URL
    const uniqueAttachments = [];
    const seenUrls = new Set();
    for (const attachment of attachments) {
      if (!seenUrls.has(attachment.url)) {
        seenUrls.add(attachment.url);
        uniqueAttachments.push(attachment);
      }
    }

    return uniqueAttachments;
  } catch (error) {
    console.error("Error extracting attachments:", error);
    return attachments;
  }
}

// Helper function to check if cell has attachment links
function hasAttachmentLinks(cell) {
  if (!cell) return false;

  try {
    // Check for anchor tags with href
    const links = cell.querySelectorAll("a[href]");
    for (const link of links) {
      const href = link.getAttribute("href");
      if (href && href !== "#" && href !== "javascript:void(0)") {
        return true;
      }
    }

    // Check for onclick handlers
    const elementsWithOnclick = cell.querySelectorAll("[onclick]");
    for (const el of elementsWithOnclick) {
      const onclick = el.getAttribute("onclick");
      if (
        onclick &&
        (onclick.includes("download") || onclick.includes("ShowContent"))
      ) {
        return true;
      }
    }

    return false;
  } catch (error) {
    return false;
  }
}

// Helper function to extract filename from URL
function extractFileName(url) {
  if (!url) return null;

  try {
    // Remove query parameters
    const pathPart = url.split("?")[0];
    // Get the last segment of the path
    const segments = pathPart.split("/");
    const lastSegment = segments[segments.length - 1];

    // Decode URL encoding
    return decodeURIComponent(lastSegment) || null;
  } catch (error) {
    return null;
  }
}

// Helper function to determine file type from URL
function getFileType(url) {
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
  if (
    lowerUrl.includes(".zip") ||
    lowerUrl.includes(".rar") ||
    lowerUrl.includes(".7z")
  )
    return "archive";
  if (lowerUrl.includes(".txt")) return "text";
  if (lowerUrl.includes("showcontent") || lowerUrl.includes("viewnotice"))
    return "notice";

  return "file";
}

// Helper function to check if notice is event-related
function isEventNotice(content) {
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
    "PM to",
    "AM to",
    "scheduled for",
    "will be held",
    "timing",
    "venue",
    "room",
    "hall",
    "auditorium",
    "webinar",
    "conference",
    "presentation",
    "demo",
    "interview",
    "assessment",
    "test",
    "interaction",
    "discussion",
    "talk",
    "event",
    "joining",
    "attend",
    "participation",
    "registration",
    "deadline",
  ];

  // Enhanced pattern matching for event indicators
  const eventPatterns = [
    /\b(?:ppt|presentation|workshop|seminar|training|session|webinar|conference)\b/i,
    /\b(?:scheduled|timing|time|date|venue|location|room|hall)\s*[:=]/i,
    /\b(?:zoom|teams|meet|webex|skype)\s*(?:link|meeting|id|url)/i,
    /\b(?:join|attend|participate|register)\s*(?:at|on|by|before)/i,
    /\b(?:meeting\s*id|passcode|password|access\s*code)/i,
    /\b(?:am|pm)\s*(?:to|till|-|until)\s*\d+/i,
    /\d{1,2}[:\.]?\d{0,2}\s*(?:am|pm)/i,
    /\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}/i,
  ];

  const contentLower = content.toLowerCase();

  // Check keywords
  const hasKeyword = eventKeywords.some((keyword) =>
    contentLower.includes(keyword.toLowerCase()),
  );

  // Check patterns
  const hasPattern = eventPatterns.some((pattern) => pattern.test(content));

  return hasKeyword || hasPattern;
}

// Extract event details from notice content
function parseEventDetails(notice) {
  const content = (notice.content + " " + notice.subject).toLowerCase();
  const originalContent = notice.content + " " + notice.subject;
  const lines = originalContent
    .split(/[\n\r]+/)
    .map((line) => line.trim())
    .filter((line) => line);

  const event = {
    title: notice.subject || notice.company || "CDC Event",
    description: notice.content,
    company: notice.company,
    type: notice.type,
    location: "Online",
    start: null,
    end: null,
    url: "",
    meetingId: "",
    passcode: "",
    isAllDay: false,
    timezone: "Asia/Kolkata",
  };

  // Enhanced date patterns with more flexibility
  const datePatterns = [
    // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
    /(?:date|on|scheduled)\s*:?\s*(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/i,
    /(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/,
    // Month DD, YYYY or DD Month YYYY
    /(?:date|on)\s*:?\s*([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i,
    /(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\s+(\d{4})/i,
    // Today, Tomorrow, This/Next weekday
    /(?:today|tomorrow|this\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))/i,
    // DD.MM.YYYY short format
    /(\d{2})[\/\-\.](\d{2})[\/\-\.](\d{4})/,
    // More natural language patterns
    /(?:will\s+be\s+held\s+on|scheduled\s+for|happening\s+on)\s+(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/i,
  ];

  // Enhanced time patterns
  const timePatterns = [
    // HH:MM AM/PM to HH:MM AM/PM
    /(\d{1,2}):(\d{2})\s*(AM|PM)\s*(?:to|till|until|-)?\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i,
    // HH:MM AM/PM (single time)
    /(?:time|at|from|starts?)\s*:?\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i,
    // HH AM/PM to HH AM/PM (without minutes)
    /(\d{1,2})\s*(AM|PM)\s*(?:to|till|until|-)?\s*(\d{1,2})\s*(AM|PM)/i,
    // HH:MM 24-hour format
    /(?:time|at|from|starts?)\s*:?\s*(\d{1,2}):(\d{2})\s*(?:to|till|until|-)?\s*(\d{1,2}):(\d{2})/i,
    // More flexible time matching
    /(?:timing|schedule)\s*:?\s*(\d{1,2}):?(\d{0,2})\s*(AM|PM)/i,
    // Between X and Y
    /between\s+(\d{1,2}):?(\d{0,2})\s*(AM|PM)\s+(?:and|to)\s+(\d{1,2}):?(\d{0,2})\s*(AM|PM)/i,
  ];

  // Enhanced meeting link patterns
  const linkPatterns = [
    // Zoom links
    /(?:zoom|meeting)\s*(?:link|url)?\s*:?\s*(https?:\/\/[^\s]*zoom[^\s]*\/j\/[^\s]+)/i,
    // Teams links
    /(?:teams|meeting)\s*(?:link|url)?\s*:?\s*(https?:\/\/teams\.microsoft\.com\/l\/[^\s]+)/i,
    // Google Meet links
    /(?:meet|google\s*meet)\s*(?:link|url)?\s*:?\s*(https?:\/\/meet\.google\.com\/[^\s]+)/i,
    // Webex links
    /(?:webex|cisco)\s*(?:link|url)?\s*:?\s*(https?:\/\/[^\s]*webex[^\s]*\/[^\s]+)/i,
    // Generic URL patterns
    /(?:link|url|join)\s*:?\s*(https?:\/\/[^\s]+)/i,
    // URLs without prefix
    /(https?:\/\/[^\s]+(?:zoom|teams|meet|webex|goto)[^\s]*)/i,
    // Any URL in event context
    /(https?:\/\/[^\s]+)/i,
  ];

  // Enhanced meeting ID and passcode patterns
  const meetingIdPatterns = [
    /(?:meeting\s*id|id|meeting\s*number)\s*:?\s*(\d{3}[\s\-]?\d{3}[\s\-]?\d{4})/i,
    /(?:meeting\s*id|id)\s*:?\s*(\d{9,12})/i,
    /(?:id|meeting)\s*:?\s*(\d+)/i,
  ];

  const passcodePatterns = [
    /(?:passcode|password|access\s*code|pin)\s*:?\s*(\w+)/i,
    /(?:pwd|pass)\s*:?\s*(\w+)/i,
  ];

  // Parse date with enhanced logic
  let foundDate = null;
  for (const pattern of datePatterns) {
    const match = originalContent.match(pattern);
    if (match) {
      if (pattern.source.includes("today|tomorrow")) {
        // Handle relative dates
        const today = new Date();
        if (match[0].toLowerCase().includes("tomorrow")) {
          foundDate = new Date(today);
          foundDate.setDate(today.getDate() + 1);
        } else if (match[0].toLowerCase().includes("today")) {
          foundDate = new Date(today);
        } else {
          // Handle weekday references
          const weekdays = [
            "sunday",
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
          ];
          const matchedDay = match[0].toLowerCase();
          for (let i = 0; i < weekdays.length; i++) {
            if (matchedDay.includes(weekdays[i])) {
              foundDate = new Date();
              const currentDay = foundDate.getDay();
              const targetDay = i;
              let daysToAdd = targetDay - currentDay;
              if (daysToAdd <= 0) daysToAdd += 7; // Next occurrence
              if (matchedDay.includes("next")) daysToAdd += 7;
              foundDate.setDate(foundDate.getDate() + daysToAdd);
              break;
            }
          }
        }
      } else {
        let day, month, year;

        if (match[3] && match[3].length === 4) {
          // Format with year
          if (isNaN(match[1])) {
            // Month name format
            const monthNames = [
              "january",
              "february",
              "march",
              "april",
              "may",
              "june",
              "july",
              "august",
              "september",
              "october",
              "november",
              "december",
            ];
            month = monthNames.indexOf(match[1].toLowerCase()) + 1;
            day = parseInt(match[2]);
            year = parseInt(match[3]);
          } else {
            day = parseInt(match[1]);
            month = parseInt(match[2]);
            year = parseInt(match[3]);
          }

          if (month > 0 && month <= 12 && day > 0 && day <= 31) {
            foundDate = new Date(year, month - 1, day);
          }
        }
      }

      if (foundDate) {
        event.start = foundDate;
        break;
      }
    }
  }

  // If no date found, assume it's today or tomorrow based on current time
  if (!event.start) {
    event.start = new Date();
    if (event.start.getHours() > 18) {
      event.start.setDate(event.start.getDate() + 1);
    }
  }

  // Parse time with enhanced logic
  let foundTime = false;
  for (const pattern of timePatterns) {
    const match = originalContent.match(pattern);
    if (match) {
      let startHour = parseInt(match[1]);
      let startMinute = parseInt(match[2]) || 0;

      // Handle AM/PM
      if (match[3]) {
        const meridiem = match[3].toLowerCase();
        if (meridiem === "pm" && startHour !== 12) {
          startHour += 12;
        } else if (meridiem === "am" && startHour === 12) {
          startHour = 0;
        }
      }

      // Validate time
      if (
        startHour >= 0 &&
        startHour < 24 &&
        startMinute >= 0 &&
        startMinute < 60
      ) {
        event.start.setHours(startHour, startMinute, 0, 0);

        // Set end time
        event.end = new Date(event.start);

        if (match[4] && match[5]) {
          // End time specified
          let endHour = parseInt(match[4]);
          let endMinute = parseInt(match[5]) || 0;

          if (match[6]) {
            const endMeridiem = match[6].toLowerCase();
            if (endMeridiem === "pm" && endHour !== 12) {
              endHour += 12;
            } else if (endMeridiem === "am" && endHour === 12) {
              endHour = 0;
            }
          }

          if (
            endHour >= 0 &&
            endHour < 24 &&
            endMinute >= 0 &&
            endMinute < 60
          ) {
            event.end.setHours(endHour, endMinute, 0, 0);
          } else {
            event.end.setHours(startHour + 1, startMinute, 0, 0);
          }
        } else {
          // Default 1-hour duration
          event.end.setHours(startHour + 1, startMinute, 0, 0);
        }

        foundTime = true;
        break;
      }
    }
  }

  // If no time found, set default time based on notice type
  if (!foundTime) {
    if (content.includes("ppt") || content.includes("presentation")) {
      event.start.setHours(14, 30, 0, 0); // 2:30 PM default for PPTs
      event.end = new Date(event.start);
      event.end.setHours(15, 30, 0, 0); // 1-hour duration
    } else {
      event.start.setHours(10, 0, 0, 0); // 10:00 AM default
      event.end = new Date(event.start);
      event.end.setHours(11, 0, 0, 0); // 1-hour duration
    }
  }

  // Extract meeting link with priority
  for (const pattern of linkPatterns) {
    const match = originalContent.match(pattern);
    if (match) {
      event.url = match[1] || match[0];
      // Clean up the URL
      event.url = event.url.replace(/[.,:;!?]*$/, "");
      break;
    }
  }

  // Extract meeting ID
  for (const pattern of meetingIdPatterns) {
    const match = originalContent.match(pattern);
    if (match) {
      event.meetingId = match[1].replace(/[\s\-]/g, "");
      break;
    }
  }

  // Extract passcode
  for (const pattern of passcodePatterns) {
    const match = originalContent.match(pattern);
    if (match) {
      event.passcode = match[1];
      break;
    }
  }

  // Enhance title based on extracted information
  if (event.company && !event.title.includes(event.company)) {
    if (content.includes("ppt") || content.includes("presentation")) {
      event.title = `${event.company} - Pre-Placement Talk`;
    } else if (content.includes("workshop")) {
      event.title = `${event.company} - Workshop`;
    } else if (content.includes("seminar")) {
      event.title = `${event.company} - Seminar`;
    } else if (content.includes("interview")) {
      event.title = `${event.company} - Interview`;
    } else {
      event.title = `${event.company} - ${event.title}`;
    }
  }

  // Enhance description with extracted details
  let enhancedDescription = event.description;
  if (event.url) {
    enhancedDescription += `\n\n🔗 Meeting Link: ${event.url}`;
  }
  if (event.meetingId) {
    enhancedDescription += `\n📱 Meeting ID: ${event.meetingId}`;
  }
  if (event.passcode) {
    enhancedDescription += `\n🔑 Passcode: ${event.passcode}`;
  }

  // Add calendar instructions
  enhancedDescription += `\n\n📅 This event has been automatically detected and can be added to your calendar.`;

  event.description = enhancedDescription;

  return event;
}

// Generate ICS file content for an event
function generateICSContent(event) {
  const formatDate = (date) => {
    if (!date) return "";
    return date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  };

  const formatDateLocal = (date) => {
    if (!date) return "";
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    const second = String(date.getSeconds()).padStart(2, "0");
    return `${year}${month}${day}T${hour}${minute}${second}`;
  };

  const now = new Date();
  const uid = `${now.getTime()}-${Math.random()
    .toString(36)
    .substr(2, 9)}@cdc-notice-monitor`;

  // Escape special characters for ICS format
  const escapeICS = (text) => {
    if (!text) return "";
    return text
      .toString()
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "")
      .replace(/"/g, '\\"');
  };

  // Enhanced description with better formatting
  let description = event.description || "";

  // Add meeting details if available
  if (event.url || event.meetingId || event.passcode) {
    description += "\\n\\n--- MEETING DETAILS ---\\n";
    if (event.url) {
      description += `Meeting Link: ${event.url}\\n`;
    }
    if (event.meetingId) {
      description += `Meeting ID: ${event.meetingId}\\n`;
    }
    if (event.passcode) {
      description += `Passcode: ${event.passcode}\\n`;
    }
  }

  // Add event metadata
  description += "\\n\\n--- EVENT INFO ---\\n";
  if (event.company) {
    description += `Company: ${event.company}\\n`;
  }
  if (event.type) {
    description += `Type: ${event.type}\\n`;
  }
  description += "Source: CDC Notice Board\\n";
  description += `Generated: ${now.toLocaleString("en-IN")}\\n`;

  // Add instructions
  description += "\\n--- INSTRUCTIONS ---\\n";
  description += "• Join the meeting using the link above\\n";
  description += "• Set additional reminders if needed\\n";
  description += "• Check your email for any updates\\n";

  let ics = "BEGIN:VCALENDAR\r\n";
  ics += "VERSION:2.0\r\n";
  ics += "PRODID:-//CDC Notice Monitor//Event Calendar//EN\r\n";
  ics += "CALSCALE:GREGORIAN\r\n";
  ics += "METHOD:PUBLISH\r\n";
  ics += "X-WR-CALNAME:CDC Events\r\n";
  ics += "X-WR-CALDESC:Events from CDC Notice Board\r\n";
  ics += "X-WR-TIMEZONE:Asia/Kolkata\r\n";

  // Add timezone definition for Asia/Kolkata
  ics += "BEGIN:VTIMEZONE\r\n";
  ics += "TZID:Asia/Kolkata\r\n";
  ics += "BEGIN:STANDARD\r\n";
  ics += "DTSTART:20070101T000000\r\n";
  ics += "TZOFFSETFROM:+0530\r\n";
  ics += "TZOFFSETTO:+0530\r\n";
  ics += "TZNAME:IST\r\n";
  ics += "END:STANDARD\r\n";
  ics += "END:VTIMEZONE\r\n";

  ics += "BEGIN:VEVENT\r\n";
  ics += `UID:${uid}\r\n`;
  ics += `DTSTAMP:${formatDate(now)}\r\n`;
  ics += `CREATED:${formatDate(now)}\r\n`;
  ics += `LAST-MODIFIED:${formatDate(now)}\r\n`;

  if (event.start) {
    ics += `DTSTART;TZID=Asia/Kolkata:${formatDateLocal(event.start)}\r\n`;
  }
  if (event.end) {
    ics += `DTEND;TZID=Asia/Kolkata:${formatDateLocal(event.end)}\r\n`;
  }

  ics += `SUMMARY:${escapeICS(event.title)}\r\n`;
  ics += `DESCRIPTION:${escapeICS(description)}\r\n`;
  ics += `LOCATION:${escapeICS(event.location || "Online")}\r\n`;

  if (event.url) {
    ics += `URL:${event.url}\r\n`;
  }

  // Add organizer info
  ics += "ORGANIZER;CN=CDC IIT Kharagpur:mailto:cdc@iitkgp.ac.in\r\n";

  // Add categories
  const categories = [];
  if (event.type) categories.push(event.type);
  if (event.company) categories.push(event.company);
  categories.push("CDC", "Placement");
  ics += `CATEGORIES:${categories.join(",")}\r\n`;

  // Add priority
  ics += "PRIORITY:5\r\n";

  // Add status
  ics += "STATUS:CONFIRMED\r\n";

  // Add transparency
  ics += "TRANSP:OPAQUE\r\n";

  // Add reminder (30 minutes before)
  ics += "BEGIN:VALARM\r\n";
  ics += "TRIGGER:-PT30M\r\n";
  ics += "ACTION:DISPLAY\r\n";
  ics += `DESCRIPTION:Reminder: ${escapeICS(event.title)} in 30 minutes\r\n`;
  ics += "END:VALARM\r\n";

  // Add additional reminder (1 day before)
  ics += "BEGIN:VALARM\r\n";
  ics += "TRIGGER:-P1D\r\n";
  ics += "ACTION:DISPLAY\r\n";
  ics += `DESCRIPTION:Tomorrow: ${escapeICS(event.title)}\r\n`;
  ics += "END:VALARM\r\n";

  // Add email reminder (1 hour before) if email is configured
  ics += "BEGIN:VALARM\r\n";
  ics += "TRIGGER:-PT1H\r\n";
  ics += "ACTION:EMAIL\r\n";
  ics += `SUMMARY:Event Reminder: ${escapeICS(event.title)}\r\n`;
  ics += `DESCRIPTION:Your CDC event "${escapeICS(
    event.title,
  )}" starts in 1 hour.\\n\\n`;
  if (event.url) {
    ics += `Meeting Link: ${event.url}\\n`;
  }
  ics += "Please prepare for the event.\r\n";
  ics += "ATTENDEE:RSVP=FALSE:mailto:student@iitkgp.ac.in\r\n";
  ics += "END:VALARM\r\n";

  ics += "END:VEVENT\r\n";
  ics += "END:VCALENDAR\r\n";

  return ics;
}

// Generate mailto link with ICS attachment
function generateEmailWithICS(event, icsContent) {
  const subject = `CDC Event: ${event.title}`;
  const body = `New CDC Event Detected!

Title: ${event.title}
Company: ${event.company}
Type: ${event.type}
Date: ${event.start ? event.start.toLocaleDateString() : "TBD"}
Time: ${event.start ? event.start.toLocaleTimeString() : "TBD"}
Location: ${event.location}

${event.url ? `Meeting Link: ${event.url}` : ""}
${event.meetingId ? `Meeting ID: ${event.meetingId}` : ""}
${event.passcode ? `Passcode: ${event.passcode}` : ""}

Details:
${event.description}

Note: The .ics file is attached. Save it and import to your calendar, or use the "Add to Calendar" button if available in your email client.`;

  // Create blob URL for ICS file
  const blob = new Blob([icsContent], { type: "text/calendar" });
  const icsUrl = URL.createObjectURL(blob);

  return {
    mailtoLink: `mailto:?subject=${encodeURIComponent(
      subject,
    )}&body=${encodeURIComponent(body)}`,
    icsUrl: icsUrl,
    filename: `${event.title.replace(/[^a-zA-Z0-9]/g, "_")}.ics`,
    subject: subject,
    body: body,
  };
}

// Enhanced version with additional filtering capabilities
function extractNoticesFromTableWithFilters(options = {}) {
  const allNotices = extractNoticesFromTable();

  let filteredNotices = allNotices;

  // Filter by type
  if (options.type) {
    filteredNotices = filteredNotices.filter((notice) =>
      notice.type.toLowerCase().includes(options.type.toLowerCase()),
    );
  }

  // Filter by company
  if (options.company) {
    filteredNotices = filteredNotices.filter((notice) =>
      notice.company.toLowerCase().includes(options.company.toLowerCase()),
    );
  }

  // Filter by date range
  if (options.fromDate || options.toDate) {
    filteredNotices = filteredNotices.filter((notice) => {
      if (!notice.timestamp) return false;

      if (options.fromDate && notice.timestamp < options.fromDate) return false;
      if (options.toDate && notice.timestamp > options.toDate) return false;

      return true;
    });
  }

  // Filter events only
  if (options.eventsOnly) {
    filteredNotices = filteredNotices.filter((notice) => notice.isEvent);
  }

  // Filter active notices only
  if (options.activeOnly) {
    filteredNotices = filteredNotices.filter((notice) => notice.isActive);
  }

  // Sort by timestamp (newest first)
  if (options.sortByTime !== false) {
    filteredNotices.sort((a, b) => {
      if (!a.timestamp && !b.timestamp) return 0;
      if (!a.timestamp) return 1;
      if (!b.timestamp) return -1;
      return b.timestamp - a.timestamp;
    });
  }

  return filteredNotices;
}

async function fetchNoticeDetails(link) {
  const res = await fetch(link, { credentials: "include", redirect: "manual" });
  if (!res.ok) throw new Error(`ERP returned ${res.status || "a redirect"} for notice details`);
  const html = await res.text();
  // Parse HTML and extract content
  return { content: html };
}

function isEventNotice(content) {
  return /(workshop|PPT|seminar|scheduled|zoom|teams|meet)/i.test(content);
}

// Helper function to convert date and time to ISO format
function convertToISODateTime(dateStr, timeStr) {
  try {
    // Parse date (DD.MM.YYYY or similar)
    const dateMatch = dateStr.match(/(\d{1,2})[.\-\/](\d{1,2})[.\-\/](\d{4})/);
    if (!dateMatch) return "";

    const day = dateMatch[1].padStart(2, "0");
    const month = dateMatch[2].padStart(2, "0");
    const year = dateMatch[3];

    // Parse time (HH:MM AM/PM)
    const timeMatch = timeStr.match(/(\d{1,2}):?(\d{2})?\s*(AM|PM)/i);
    if (!timeMatch) return "";

    let hour = parseInt(timeMatch[1]);
    const minute = timeMatch[2] || "00";
    const ampm = timeMatch[3].toUpperCase();

    // Convert to 24-hour format
    if (ampm === "PM" && hour !== 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;

    const hourStr = hour.toString().padStart(2, "0");

    // Return ISO format (YYYY-MM-DDTHH:MM:SS)
    return `${year}-${month}-${day}T${hourStr}:${minute}:00`;
  } catch (error) {
    console.error("Date conversion error:", error);
    return "";
  }
}

// Helper function to extract meeting details (ID, Passcode, etc.)
function extractMeetingDetails(content) {
  const details = [];

  // Meeting ID patterns
  const meetingIdPatterns = [
    /Meeting\s+ID:\s*([^\n\r]+)/gi,
    /ID:\s*([0-9\s]+)/gi,
    /Meeting\s+Number:\s*([^\n\r]+)/gi,
  ];

  // Passcode patterns
  const passcodePatterns = [
    /Passcode:\s*([^\n\r\s]+)/gi,
    /Password:\s*([^\n\r\s]+)/gi,
    /Access\s+Code:\s*([^\n\r\s]+)/gi,
  ];

  // Extract Meeting ID
  for (const pattern of meetingIdPatterns) {
    const match = content.match(pattern);
    if (match) {
      details.push(`Meeting ID: ${match[1].trim()}`);
      break;
    }
  }

  // Extract Passcode
  for (const pattern of passcodePatterns) {
    const match = content.match(pattern);
    if (match) {
      details.push(`Passcode: ${match[1].trim()}`);
      break;
    }
  }

  // Extract phone numbers for dial-in
  const phonePattern = /(?:Dial-in|Phone|Call):\s*([+\d\s\-\(\)]+)/gi;
  const phoneMatch = content.match(phonePattern);
  if (phoneMatch) {
    details.push(`Dial-in: ${phoneMatch[0]}`);
  }

  return details.length > 0 ? details.join("\n") : "";
}

function generateICS(event) {
  // Use ics.js library
  const { ICS } = window;
  const cal = new ICS();
  cal.addEvent(
    event.title,
    event.description,
    event.location,
    event.start,
    event.end,
    { reminders: [{ minutes: 30, method: "display" }] },
  );
  return cal.build();
}

// Debug function to log table structure for troubleshooting
function debugTableStructure() {
  console.group("🐛 CDC Notice Table Structure Debug");

  const gridTable = document.querySelector("#grid54");
  if (!gridTable) {
    console.error("❌ Table #grid54 not found!");
    console.groupEnd();
    return;
  }

  console.log("✅ Table found:", gridTable);

  // Check headers
  const headers = gridTable.querySelectorAll("thead th");
  console.log(`📋 Found ${headers.length} header columns:`);
  headers.forEach((header, index) => {
    const headerText =
      header.textContent?.trim() || header.innerText?.trim() || "";
    const isVisible =
      (header.style.display !== "none" && !header.hasAttribute("style")) ||
      (!header.getAttribute("style")?.includes("display:none") &&
        !header.getAttribute("style")?.includes("display: none"));
    console.log(
      `  [${index}] ${isVisible ? "👁️" : "👁️‍🗨️"} "${headerText}" ${
        !isVisible ? "(hidden)" : ""
      }`,
    );
  });

  // Check data rows
  const dataRows = gridTable.querySelectorAll("tbody tr.jqgrow");
  console.log(`📊 Found ${dataRows.length} data rows`);

  if (dataRows.length > 0) {
    const firstRow = dataRows[0];
    const cells = firstRow.querySelectorAll("td");
    console.log(`🔍 First row has ${cells.length} cells:`);

    cells.forEach((cell, index) => {
      const cellText = cell.textContent?.trim() || "";
      const cellTitle = cell.title || "";
      const hasAnchor = cell.querySelector("a") ? "🔗" : "";
      const isVisible =
        (cell.style.display !== "none" && !cell.hasAttribute("style")) ||
        (!cell.getAttribute("style")?.includes("display:none") &&
          !cell.getAttribute("style")?.includes("display: none"));

      console.log(
        `  [${index}] ${
          isVisible ? "👁️" : "👁️‍🗨️"
        } ${hasAnchor} Text: "${cellText.substring(0, 50)}${
          cellText.length > 50 ? "..." : ""
        }" ${
          cellTitle
            ? `| Title: "${cellTitle.substring(0, 50)}${
                cellTitle.length > 50 ? "..." : ""
              }"`
            : ""
        } ${!isVisible ? "(hidden)" : ""}`,
      );
    });
  }

  console.groupEnd();
}

// Auto-run debug when injected (can be called manually from console)
if (typeof window !== "undefined") {
  window.debugCDCTable = debugTableStructure;
}

// Expose extractNoticesFromTable for manual debugging in browser console
if (typeof window !== "undefined") {
  window.extractNoticesFromTable = extractNoticesFromTable;
}
