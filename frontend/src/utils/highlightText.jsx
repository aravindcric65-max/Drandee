import React from "react";

const decodeBasicEntities = (str) =>
  String(str ?? "")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");

/**
 * Safely renders backend-escaped <mark>...</mark> snippets as React JSX nodes.
 */
export function HighlightText({ highlight, fallback = "" }) {
  const raw = typeof highlight === "string" && highlight.length > 0 ? highlight : fallback;
  if (!raw) return null;

  const parts = String(raw).split(/(<mark>[\s\S]*?<\/mark>)/gi);
  return (
    <>
      {parts.map((part, idx) => {
        if (/^<mark>[\s\S]*<\/mark>$/i.test(part)) {
          const inner = part.slice(6, -7);
          return (
            <mark
              key={idx}
              style={{
                backgroundColor: "rgba(255, 7, 58, 0.2)",
                color: "inherit",
                borderRadius: 2,
                padding: "0 2px",
              }}
            >
              {decodeBasicEntities(inner)}
            </mark>
          );
        }
        return <span key={idx}>{decodeBasicEntities(part)}</span>;
      })}
    </>
  );
}
