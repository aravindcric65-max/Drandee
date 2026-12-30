'use strict';

const VALID_TYPE_MAP = {
  reel: 'reel',
  reels: 'reel',
  theatre: 'long_form',
  long_form: 'long_form',
  photo: 'photo',
  photos: 'photo',
  image: 'photo',
  text: 'text',
  poll: 'text',
};

const TAB_LABELS = {
  all: 'All',
  reels: 'Reels',
  theatre: 'Theatre',
  photos: 'Photos',
  text: 'Text',
  people: 'People',
  tags: 'Tags',
};

const TYPE_LABELS = {
  reel: 'Reel',
  long_form: 'Theatre',
  photo: 'Photo',
  text: 'Text',
};

const TYPE_TO_TAB = {
  reel: 'reels',
  long_form: 'theatre',
  photo: 'photos',
  text: 'text',
};

function isValidIsoDate(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Parses S3 search operators out of raw query text.
 * Supports:
 *   from:<username>
 *   tag:<name>
 *   type:reel|theatre|photo|text
 *   before:YYYY-MM-DD
 *   after:YYYY-MM-DD
 *   min:<seconds>  max:<seconds>
 *   "exact phrase"
 */
function parseSearchQueryOperators(rawInput) {
  const raw = typeof rawInput === 'string' ? rawInput.trim() : '';
  const operators = {
    from: null,
    tags: [],
    type: null,
    typeRaw: null,
    before: null,
    after: null,
    min: null,
    max: null,
  };
  const chips = [];
  const phrases = [];
  const textParts = [];

  // Tokenize preserving quoted phrases as single tokens and key:value operators
  const tokenRegex = /"([^"]*)"|(\S+)/g;
  let match;
  while ((match = tokenRegex.exec(raw)) !== null) {
    if (match[1] !== undefined) {
      const phrase = match[1].trim();
      if (phrase) {
        phrases.push(phrase);
        textParts.push(`"${phrase}"`);
      }
      continue;
    }

    const tok = match[2];
    const colonIdx = tok.indexOf(':');
    if (colonIdx > 0) {
      const key = tok.slice(0, colonIdx).toLowerCase();
      const val = tok.slice(colonIdx + 1);

      if (key === 'from') {
        const cleanUser = val.replace(/^@+/, '').trim();
        if (!cleanUser || !/^[a-zA-Z0-9_.-]{1,64}$/.test(cleanUser)) {
          return { error: `Invalid username in from:${val}` };
        }
        operators.from = cleanUser.toLowerCase();
        chips.push({ key: 'from', value: cleanUser, raw: tok, label: `from:${cleanUser}` });
        continue;
      }

      if (key === 'tag') {
        const cleanTag = val.replace(/^#+/, '').trim();
        if (!cleanTag) {
          return { error: `Invalid hashtag in tag:${val}` };
        }
        operators.tags.push(cleanTag.toLowerCase());
        chips.push({ key: 'tag', value: cleanTag, raw: tok, label: `tag:${cleanTag}` });
        continue;
      }

      if (key === 'type') {
        const normType = val.trim().toLowerCase();
        const mapped = VALID_TYPE_MAP[normType];
        if (!mapped) {
          return { error: `Invalid type "${val}". Use reel, theatre, photo, or text.` };
        }
        operators.type = mapped;
        operators.typeRaw = normType;
        chips.push({ key: 'type', value: mapped, raw: tok, label: `type:${normType}` });
        continue;
      }

      if (key === 'before' || key === 'after') {
        const dateStr = val.trim();
        if (!isValidIsoDate(dateStr)) {
          return { error: `Invalid date in ${key}:${val}. Use YYYY-MM-DD.` };
        }
        operators[key] = dateStr;
        chips.push({ key, value: dateStr, raw: tok, label: `${key}:${dateStr}` });
        continue;
      }

      if (key === 'min' || key === 'max') {
        const trimmed = val.trim();
        if (!/^\d+$/.test(trimmed)) {
          return { error: `Invalid duration seconds in ${key}:${val}.` };
        }
        const sec = parseInt(trimmed, 10);
        if (!Number.isFinite(sec) || sec < 0 || sec > 86400) {
          return { error: `Duration out of range in ${key}:${val}.` };
        }
        operators[key] = sec;
        chips.push({ key, value: sec, raw: tok, label: `${key}:${sec}` });
        continue;
      }
    }

    textParts.push(tok);
  }

  if (operators.before && operators.after && operators.after > operators.before) {
    return { error: 'Invalid date bounds: after date must not be after before date.' };
  }
  if (operators.min != null && operators.max != null && operators.min > operators.max) {
    return { error: 'Invalid duration bounds: min must be <= max.' };
  }

  const textQuery = textParts.join(' ').replace(/\s+/g, ' ').trim();
  const hasOperators = chips.length > 0;

  return {
    raw,
    textQuery,
    phrases,
    operators,
    chips,
    hasOperators,
    error: null,
  };
}

function resolveTabTypeConflict(requestedTab, operatorType) {
  if (!operatorType || !requestedTab || requestedTab === 'all') {
    return { effectiveTab: requestedTab || 'all', tabNote: null, switchedTab: false };
  }
  const matchingTab = TYPE_TO_TAB[operatorType];
  if (matchingTab && matchingTab === requestedTab) {
    return { effectiveTab: requestedTab, tabNote: null, switchedTab: false };
  }
  const typeLabel = TYPE_LABELS[operatorType] || operatorType;
  const tabLabel = TAB_LABELS[requestedTab] || requestedTab;
  return {
    effectiveTab: 'all',
    tabNote: `${typeLabel} results are not in ${tabLabel}. Showing All instead.`,
    switchedTab: true,
  };
}

module.exports = {
  parseSearchQueryOperators,
  resolveTabTypeConflict,
  isValidIsoDate,
  TYPE_TO_TAB,
};
