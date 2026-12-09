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

// Every pattern here stays linear on hostile uploads: tag bodies are [^<>]* (a stray "<" ends the attempt at once)
// and block ends are found with indexOf rather than a lazy [\s\S]*? that rescans the rest of the page per start.
const BLOCK_START = /<(script|style)\b[^<>]*>/gi;

/** Removes <script> and <style> blocks; an unclosed one runs to the end of the page, as in a browser. */
function stripBlocks(html: string): string {
  const lower = html.toLowerCase();
  let out = "";
  let pos = 0;
  BLOCK_START.lastIndex = 0;
  for (let open = BLOCK_START.exec(html); open; open = BLOCK_START.exec(html)) {
    out += html.slice(pos, open.index);
    const close = lower.indexOf(`</${open[1].toLowerCase()}`, BLOCK_START.lastIndex);
    const end = close < 0 ? -1 : lower.indexOf(">", close);
    if (end < 0) return out;
    pos = end + 1;
    BLOCK_START.lastIndex = pos;
  }
  return out + html.slice(pos);
}

/** Multi-line plain text: block tags and <br> become newlines, runs of spaces collapse. */
export function htmlToText(html: string): string {
  return decodeEntities(
    stripBlocks(html)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<li\b[^<>]*>/gi, "• ")
      .replace(/<[^<>]*>/g, ""),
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
  const open = /title\s*=\s*(['"])/i.exec(html);
  if (!open) return "";
  const quote = open[1];
  const start = open.index + open[0].length;
  const rest = html.slice(start);
  // ERP leaves unescaped apostrophes inside title='…' (<a title='It's …' href='…'>); prefer the attribute boundary.
  const attrEnd = rest.search(new RegExp(`${quote}(?=\\s{0,10}(?:href|onclick|class|id|style|target|rel)\\s{0,3}=|\\s{0,3}>)`, "i"));
  const end = attrEnd >= 0 ? attrEnd : rest.indexOf(quote);
  return end < 0 ? "" : decodeEntities(rest.slice(0, end)).trim();
}

/** Rows of a jqGrid XML response, each as its list of raw (CDATA-unwrapped) cell contents. */
export function gridRows(xml: string): string[][] {
  return [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1].matchAll(/<cell>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))\s*<\/cell>/g)].map(
      (cell) => cell[1] ?? cell[2] ?? "",
    ),
  );
}
