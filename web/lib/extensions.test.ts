import { describe, expect, it } from "vitest";
import { CDC_BOARD_EXTENSION_ID, EASYERP_EXTENSION_ID, allowedExtensionIds, storeUrl } from "./extensions";

describe("allowedExtensionIds", () => {
  it("always lets the published CDC Board extension connect", () => {
    expect(allowedExtensionIds(undefined).has(CDC_BOARD_EXTENSION_ID)).toBe(true);
    expect(allowedExtensionIds("").has(CDC_BOARD_EXTENSION_ID)).toBe(true);
  });

  it("adds development copies listed in ALLOWED_EXTENSION_IDS", () => {
    const ids = allowedExtensionIds(" abcdefghijklmnopabcdefghijklmnop , ,ponmlkjihgfedcbaponmlkjihgfedcba");
    expect([...ids].sort()).toEqual(
      [CDC_BOARD_EXTENSION_ID, "abcdefghijklmnopabcdefghijklmnop", "ponmlkjihgfedcbaponmlkjihgfedcba"].sort(),
    );
  });

  it("never lets EasyERP connect: it has no use for a board account", () => {
    expect(allowedExtensionIds(undefined).has(EASYERP_EXTENSION_ID)).toBe(false);
  });
});

describe("storeUrl", () => {
  it("links to the extension's Chrome Web Store page", () => {
    expect(storeUrl(EASYERP_EXTENSION_ID)).toBe("https://chromewebstore.google.com/detail/efoacjhmilkgflfkkknmjbchijlgcbdd");
  });
});
