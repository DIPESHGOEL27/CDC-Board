import { describe, expect, it } from "vitest";
import { htmlToText, titleAttr } from "./html";

// Uploads are untrusted: every parser must stay linear on hostile input (no regex backtracking blow-ups).
const FAST_MS = 250;
const timed = (fn: () => unknown) => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};

describe("htmlToText", () => {
  it("turns markup into text with line breaks", () => {
    expect(htmlToText("<p>One<br>Two</p><script>x()</script><ul><li>a</li></ul>&amp; done")).toBe("One\nTwo\n• a\n& done");
  });

  it("drops an unclosed script to the end, like a browser", () => {
    expect(htmlToText("Keep<script>never shown")).toBe("Keep");
  });

  it.each([
    ["unclosed tags", "<".repeat(50_000)],
    ["unclosed scripts", "<script>".repeat(10_000)],
    ["unclosed list items", "<li".repeat(20_000)],
  ])("stays fast on %s", (_, input) => {
    expect(timed(() => htmlToText(input))).toBeLessThan(FAST_MS);
  });
});

describe("titleAttr", () => {
  it("reads a quoted title", () => {
    expect(titleAttr(`<a title='It&#39;s "here"' href='#'>x</a>`)).toBe(`It's "here"`);
    expect(titleAttr(`<a title='It's mandatory, else you won't be allowed' href='javascript:void(0);' onclick='ViewNotice("2026-2027","1");'>x</a>`)).toBe(
      `It's mandatory, else you won't be allowed`,
    );
    expect(titleAttr(`<a title='Notice > update' onclick='ViewNotice("2026-2027","2");'>x</a>`)).toBe("Notice > update");
  });

  it("stays fast on unterminated titles", () => {
    expect(timed(() => titleAttr("title='".repeat(40_000)))).toBeLessThan(FAST_MS);
  });
});
