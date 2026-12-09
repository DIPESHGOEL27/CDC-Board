import { Fragment } from "react";
import { linkSegments } from "@/lib/text/format";

const WHATSAPP_URL = /^https?:\/\/(?:chat\.)?(?:whatsapp\.com|wa\.me)\//i;

/** Plain text with its http(s) addresses turned into links that open in a new tab. Never renders HTML. */
export function LinkedText({ text }: { text: string }) {
  return (
    <>
      {linkSegments(text).map((s, i) =>
        s.href ? (
          WHATSAPP_URL.test(s.href) ? (
            <a key={i} className="btn ghost small-btn" href={s.href} target="_blank" rel="noopener noreferrer nofollow">
              Open WhatsApp group
            </a>
          ) : (
            <a key={i} href={s.href} target="_blank" rel="noopener noreferrer nofollow">
              {s.text}
            </a>
          )
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        ),
      )}
    </>
  );
}
