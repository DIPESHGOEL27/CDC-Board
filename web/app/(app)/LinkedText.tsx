import { Fragment } from "react";
import { linkSegments } from "@/lib/text/format";

/** Plain text with its http(s) addresses turned into links that open in a new tab. Never renders HTML. */
export function LinkedText({ text }: { text: string }) {
  return (
    <>
      {linkSegments(text).map((s, i) =>
        s.href ? (
          <a key={i} href={s.href} target="_blank" rel="noopener noreferrer nofollow">
            {s.text}
          </a>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        ),
      )}
    </>
  );
}
