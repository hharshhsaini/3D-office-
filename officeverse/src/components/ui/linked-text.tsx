import { Fragment } from "react";

const URL_RE = /(https?:\/\/[^\s<>"')\]]+)/g;

/** Plain text with any http(s) links made clickable (they open in a new tab). */
export function LinkedText({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="break-all text-accent hover:underline">
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
