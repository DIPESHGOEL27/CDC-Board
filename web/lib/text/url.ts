// Links as they come out of ERP text. ERP's notice grid drops every line break, so the line after a link gets glued
// onto it: "https://forms.gle/77zGVjBWqamMuMfS8Deadline: 4:00 PM" or "…/2271594Please fill". Such a link 404s.

// First words of the lines CDC puts after a link. Cut only when one ends the address or comes before a colon.
const GLUED_WORD =
  /(?:Deadline|DEADLINE|Note|NOTE|Notes|NOTES|Please|PLEASE|Kindly|KINDLY|Regards|Thanks|Thank|Venue|VENUE|Date|DATE|Link|LINK|Dear|Also|Students|Interested|Eligible|Important|IMPORTANT|POC|CDC)(?::[^]*)?$/;
// The glued word and what follows its colon fit in this many characters; looking only there keeps hostile text fast.
const GLUED_TAIL = 80;
const PUNCTUATION = new Set([".", ",", ";", ":", "!", "?"]);

function trimPunctuation(url: string): string {
  let end = url.length;
  while (end > 0 && PUNCTUATION.has(url[end - 1])) end -= 1;
  return url.slice(0, end);
}

/** A link from notice text without closing punctuation or a word ERP glued onto its end. */
export function cleanUrl(raw: string): string {
  const url = trimPunctuation(raw);
  const from = Math.max(0, url.length - GLUED_TAIL);
  const glued = GLUED_WORD.exec(url.slice(from));
  return glued ? trimPunctuation(url.slice(0, from + glued.index)) : url;
}
