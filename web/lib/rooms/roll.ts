// Dependency-free so the Alerts page's form can check a roll number too.

/** An IIT Kharagpur roll number: year, department, then five letters or digits (21CS30018, 22AE3AI03). */
export const ROLL_NO = /^\d{2}[A-Z]{2}[0-9A-Z]{5}$/;

export const normalizeRoll = (text: string) => text.replace(/\s+/g, "").toUpperCase();
