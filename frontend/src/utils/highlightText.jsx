import React from "react";

const decodeBasicEntities = (str) =>
  String(str ?? "")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Safely renders backend-escaped <mark>...</mark> snippets OR client-side text/query matches as React JSX nodes.
 */
export function HighlightText({ highlight, fallback = "", text, query }) {
  const markStyle = {
    backgroundColor: "rgba(255, 7, 58, 0.2)",
    color: "inherit",
    borderRadius: 2,
    padding: "0 2px",
  };

  if (typeof text === "string" || typeof fallback === "string") {
    const resolvedText = typeof highlight === "string" && highlight.length > 0
      ? highlight
      : (typeof text === "string" && text.length > 0 ? text : fallback);

    if (!resolvedText) return null;

    // Backend <mark>...</mark> mode takes precedence when highlight string is provided
    if (typeof highlight === "string" && highlight.length > 0) {
      const parts = String(resolvedText).split(/(<mark>[\s\S]*?<\/mark>)/gi);
      return (
        <>
          {parts.map((part, idx) => {
            if (/^<mark>[\s\S]*<\/mark>$/i.test(part)) {
              const inner = part.slice(6, -7);
              return (
                <mark key={idx} style={markStyle}>
                  {decodeBasicEntities(inner)}
                </mark>
              );
            }
            return <span key={idx}>{decodeBasicEntities(part)}</span>;
          })}
        </>
      );
    }

    const q = String(query || "").trim();
    if (!q) {
      return <span>{resolvedText}</span>;
    }

    const pattern = new RegExp(`(${escapeRegExp(q)})`, "gi");
    const chunks = String(resolvedText).split(pattern);
    return (
      <>
        {chunks.map((chunk, idx) => {
          if (!chunk) return null;
          if (chunk.toLowerCase() === q.toLowerCase()) {
            return (
              <mark key={idx} style={markStyle}>
                {chunk}
              </mark>
            );
          }
          return <span key={idx}>{chunk}</span>;
        })}
      </>
    );
  }

  return null;
}
