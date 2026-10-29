// Small regex-based helpers shared by the ERP parsers (no DOM available on the server).

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith("#")) {
      const hex = code[1]?.toLowerCase() === "x";
      const num = parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isNaN(num) ? match : String.fromCodePoint(num);
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Multi-line plain text: block tags and <br> become newlines, runs of spaces collapse. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Single-line plain text. */
export function inlineText(html: string): string {
  return htmlToText(html).replace(/\s+/g, " ").trim();
}

/** Value of the first title="…" / title='…' attribute, matched against its own opening quote. */
export function titleAttr(html: string): string {
  const match = html.match(/title\s*=\s*(['"])([\s\S]*?)\1/i);
  return match ? decodeEntities(match[2]).trim() : "";
}

/** Rows of a jqGrid XML response, each as its list of raw (CDATA-unwrapped) cell contents. */
export function gridRows(xml: string): string[][] {
  return [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1].matchAll(/<cell>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))\s*<\/cell>/g)].map(
      (cell) => cell[1] ?? cell[2] ?? "",
    ),
  );
}
