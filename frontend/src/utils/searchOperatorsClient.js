const KNOWN_OP_KEYS = new Set(['from', 'tag', 'type', 'before', 'after', 'min', 'max']);

export function extractOperatorChips(rawQuery) {
  const raw = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (!raw) return [];
  const chips = [];
  const tokenRegex = /"([^"]*)"|(\S+)/g;
  let match;
  while ((match = tokenRegex.exec(raw)) !== null) {
    if (match[1] !== undefined) continue;
    const tok = match[2];
    const colonIdx = tok.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = tok.slice(0, colonIdx).toLowerCase();
    const val = tok.slice(colonIdx + 1).trim();
    if (!KNOWN_OP_KEYS.has(key) || !val) continue;
    chips.push({
      id: `${key}-${val}-${chips.length}`,
      key,
      rawToken: tok,
      label: `${key}:${val}`,
    });
  }
  return chips;
}

export function removeOperatorToken(rawQuery, rawToken) {
  const raw = typeof rawQuery === 'string' ? rawQuery : '';
  if (!rawToken) return raw.trim();
  const escaped = rawToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return raw
    .replace(new RegExp(`(?:^|\\s)${escaped}(?=\\s|$)`), ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
