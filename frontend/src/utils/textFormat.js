const URL_REGEX = /(https?:\/\/[^\s<>()]+)/gi;
const HASHTAG_OR_MENTION_OR_URL_REGEX = /(https?:\/\/[^\s<>()]+|#[A-Za-z0-9_]{1,40}|@[A-Za-z0-9_]{1,40})/gi;

export function extractUrls(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(URL_REGEX) || [];
  return matches.map((u) => u.replace(/[.,!?;:)\]]+$/, ''));
}

export function extractHashtags(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/#[A-Za-z0-9_]{1,40}/g) || [];
  const seen = new Set();
  const out = [];
  for (const tag of matches) {
    const clean = tag.slice(1).toLowerCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Splits a plain segment for inline entities (#hashtag, @mention, url) while preserving spaces.
 */
function tokenizeEntities(raw, keyPrefix) {
  if (!raw) return [];
  const tokens = [];
  let lastIndex = 0;
  HASHTAG_OR_MENTION_OR_URL_REGEX.lastIndex = 0;
  let match;
  let idx = 0;
  while ((match = HASHTAG_OR_MENTION_OR_URL_REGEX.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: raw.slice(lastIndex, match.index), key: `${keyPrefix}-t-${idx++}` });
    }
    const token = match[0];
    if (/^https?:\/\//i.test(token)) {
      const cleaned = token.replace(/[.,!?;:)\]]+$/, '');
      const trailing = token.slice(cleaned.length);
      tokens.push({ type: 'url', text: cleaned, key: `${keyPrefix}-u-${idx++}` });
      if (trailing) tokens.push({ type: 'text', text: trailing, key: `${keyPrefix}-t-${idx++}` });
    } else if (token.startsWith('#')) {
      tokens.push({ type: 'hashtag', text: token, tag: token.slice(1), key: `${keyPrefix}-h-${idx++}` });
    } else if (token.startsWith('@')) {
      tokens.push({ type: 'mention', text: token, key: `${keyPrefix}-m-${idx++}` });
    }
    lastIndex = HASHTAG_OR_MENTION_OR_URL_REGEX.lastIndex;
  }
  if (lastIndex < raw.length) {
    tokens.push({ type: 'text', text: raw.slice(lastIndex), key: `${keyPrefix}-t-${idx++}` });
  }
  return tokens;
}

/**
 * Parses **bold**, _italic_, URLs, #hashtags, and @mentions inside a line.
 */
export function parseInlineTokens(line, lineKey = 'l0') {
  if (!line) return [];
  const pattern = /(\*\*[^*\n]+\*\*|_[^_\n]+_)/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  let idx = 0;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(...tokenizeEntities(line.slice(lastIndex, match.index), `${lineKey}-p-${idx++}`));
    }
    const chunk = match[0];
    if (chunk.startsWith('**') && chunk.endsWith('**')) {
      parts.push({
        type: 'bold',
        children: tokenizeEntities(chunk.slice(2, -2), `${lineKey}-b-${idx++}`),
        key: `${lineKey}-b-${idx++}`,
      });
    } else if (chunk.startsWith('_') && chunk.endsWith('_')) {
      parts.push({
        type: 'italic',
        children: tokenizeEntities(chunk.slice(1, -1), `${lineKey}-i-${idx++}`),
        key: `${lineKey}-i-${idx++}`,
      });
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < line.length) {
    parts.push(...tokenizeEntities(line.slice(lastIndex), `${lineKey}-p-${idx++}`));
  }
  return parts;
}

/**
 * Parses the exact 5 markdown-lite rules per line/block:
 *  - **bold**
 *  - _italic_
 *  - "- " bullet list
 *  - "1. " numbered list
 *  - "> " quote block
 */
export function parseMarkdownLiteBlocks(text) {
  if (!text || typeof text !== 'string') return [];
  const lines = text.split('\n');
  const blocks = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (/^>\s+/.test(raw)) {
      const content = raw.replace(/^>\s+/, '');
      blocks.push({ type: 'quote', tokens: parseInlineTokens(content, `q-${i}`), key: `blk-${i}` });
      continue;
    }
    if (/^-\s+/.test(raw)) {
      const items = [{ tokens: parseInlineTokens(raw.replace(/^-\s+/, ''), `ul-${i}`), key: `li-${i}` }];
      while (i + 1 < lines.length && /^-\s+/.test(lines[i + 1])) {
        i += 1;
        items.push({ tokens: parseInlineTokens(lines[i].replace(/^-\s+/, ''), `ul-${i}`), key: `li-${i}` });
      }
      blocks.push({ type: 'ul', items, key: `ulblk-${i}` });
      continue;
    }
    if (/^\d+\.\s+/.test(raw)) {
      const items = [{ tokens: parseInlineTokens(raw.replace(/^\d+\.\s+/, ''), `ol-${i}`), key: `oli-${i}` }];
      while (i + 1 < lines.length && /^\d+\.\s+/.test(lines[i + 1])) {
        i += 1;
        items.push({ tokens: parseInlineTokens(lines[i].replace(/^\d+\.\s+/, ''), `ol-${i}`), key: `oli-${i}` });
      }
      blocks.push({ type: 'ol', items, key: `olblk-${i}` });
      continue;
    }
    if (raw.trim() === '') {
      blocks.push({ type: 'spacer', key: `sp-${i}` });
    } else {
      blocks.push({ type: 'paragraph', tokens: parseInlineTokens(raw, `p-${i}`), key: `pblk-${i}` });
    }
  }
  return blocks;
}

export function renderInlineNodes(tokens, { onTagClick } = {}) {
  return tokens.map((tok) => {
    if (tok.type === 'bold') {
      return <strong key={tok.key} className="font-bold">{renderInlineNodes(tok.children, { onTagClick })}</strong>;
    }
    if (tok.type === 'italic') {
      return <em key={tok.key} className="italic">{renderInlineNodes(tok.children, { onTagClick })}</em>;
    }
    if (tok.type === 'hashtag') {
      return (
        <button
          key={tok.key}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTagClick?.(tok.tag);
          }}
          className="inline font-semibold hover:underline bg-transparent border-none p-0 cursor-pointer"
          style={{ color: '#FF073A' }}
        >
          {tok.text}
        </button>
      );
    }
    if (tok.type === 'url') {
      return (
        <a
          key={tok.key}
          href={tok.text}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="underline decoration-1 underline-offset-2 text-[var(--text-primary)] hover:opacity-80 break-all"
        >
          {tok.text}
        </a>
      );
    }
    if (tok.type === 'mention') {
      return <span key={tok.key}>{tok.text}</span>;
    }
    return <span key={tok.key}>{tok.text}</span>;
  });
}

export function renderMarkdownLiteBody(text, { onTagClick } = {}) {
  const blocks = parseMarkdownLiteBlocks(text);
  return blocks.map((blk) => {
    if (blk.type === 'spacer') {
      return <div key={blk.key} className="h-2" aria-hidden="true" />;
    }
    if (blk.type === 'quote') {
      return (
        <blockquote
          key={blk.key}
          className="my-1.5 pl-3 py-0.5 text-[var(--text-secondary)] italic"
          style={{ borderLeft: '2px solid #FF073A' }}
        >
          {renderInlineNodes(blk.tokens, { onTagClick })}
        </blockquote>
      );
    }
    if (blk.type === 'ul') {
      return (
        <ul key={blk.key} className="list-disc pl-5 my-1 space-y-1">
          {blk.items.map((item) => (
            <li key={item.key}>{renderInlineNodes(item.tokens, { onTagClick })}</li>
          ))}
        </ul>
      );
    }
    if (blk.type === 'ol') {
      return (
        <ol key={blk.key} className="list-decimal pl-5 my-1 space-y-1">
          {blk.items.map((item) => (
            <li key={item.key}>{renderInlineNodes(item.tokens, { onTagClick })}</li>
          ))}
        </ol>
      );
    }
    return (
      <p key={blk.key} className="m-0">
        {renderInlineNodes(blk.tokens, { onTagClick })}
      </p>
    );
  });
}
