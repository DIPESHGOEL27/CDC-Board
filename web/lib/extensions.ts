// The two Chrome extensions as published on the Chrome Web Store. Extension IDs are public, not secrets.

/** CDC Board: notices, jobs and deadline alerts from the student's ERP; connects to this site. */
export const CDC_BOARD_EXTENSION_ID = "fcbohknkjejoflcloieplbjocgbijkhf";
/** EasyERP AutoLogin: fills the ERP sign-in and keeps the ERP session alive. Never connects to this site. */
export const EASYERP_EXTENSION_ID = "efoacjhmilkgflfkkknmjbchijlgcbdd";

export const storeUrl = (id: string): string => `https://chromewebstore.google.com/detail/${id}`;

/**
 * Extensions that may connect (mint an API key): the published CDC Board extension, plus development copies listed
 * in ALLOWED_EXTENSION_IDS (comma-separated).
 */
export function allowedExtensionIds(fromEnv: string | undefined = process.env.ALLOWED_EXTENSION_IDS): Set<string> {
  const extra = (fromEnv ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return new Set([CDC_BOARD_EXTENSION_ID, ...extra]);
}
