'use strict';
/**
 * schema_column_check.js
 *
 * Phase 1 — Scans backend route files and app.js for forbidden column references
 *            that do not exist in the production schema or represent incorrect
 *            visibility logic.
 *
 * Phase 2 — Extracts SQL template literals from target source files and verifies
 *            that qualified column references (alias.column) match the schema
 *            fixture for the aliased table.
 *
 * Exit 0 — PASS (both phases pass)
 * Exit 1 — FAIL (one or more violations found; file:line printed per hit)
 */

const fs   = require('fs');
const path = require('path');

// ── Directories / files to scan (Phase 1) ───────────────────────────────────
const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCAN_DIRS    = [
  path.join(BACKEND_ROOT, 'routes'),
];
const EXTRA_FILES  = [
  path.join(BACKEND_ROOT, 'app.js'),
];

// ── Forbidden patterns (Phase 1) ────────────────────────────────────────────
const FORBIDDEN = [
  { label: 'u.is_deleted (users has no is_deleted col)',              pattern: /\bu\.is_deleted\b/ },
  { label: 'u.is_banned (users has no is_banned col)',                pattern: /\bu\.is_banned\b/ },
  { label: 'u.deleted_at (users has no deleted_at col)',              pattern: /\bu\.deleted_at\b/ },
  { label: 'users.is_deleted (users has no is_deleted col)',          pattern: /\busers\.is_deleted\b/ },
  { label: 'p.audio_id (posts has no audio_id col)',                  pattern: /\bp\.audio_id\b/ },
  { label: 'p.audio_name (posts has no audio_name col)',              pattern: /\bp\.audio_name\b/ },
  { label: 'p.audio_url (posts has no audio_url col)',                pattern: /\bp\.audio_url\b/ },
  { label: 'creator_deleted (not a real column; use account_status)', pattern: /creator_deleted/ },
  { label: "account_status = 'BANNED' (use = 'ACTIVE')",             pattern: /account_status\s*=\s*['"]BANNED['"]/ },
  { label: "account_status != 'BANNED' (use IS NULL OR = 'ACTIVE')", pattern: /account_status\s*!=\s*['"]BANNED['"]/ },
  { label: "account_status <> 'BANNED' (use IS NULL OR = 'ACTIVE')", pattern: /account_status\s*<>\s*['"]BANNED['"]/ },
  { label: "=== 'BANNED' in JS (use account_status !== 'ACTIVE')",   pattern: /===\s*['"]BANNED['"]/ },
  { label: "!== 'BANNED' should be: != null && !== 'ACTIVE'",        pattern: /!==\s*['"]BANNED['"]/ },
];

// ── File collection ──────────────────────────────────────────────────────────
function collectJsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectJsFiles(full));
    } else if (entry.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
}

const filesToScan = [
  ...EXTRA_FILES.filter(f => fs.existsSync(f)),
  ...SCAN_DIRS.flatMap(collectJsFiles),
];

// ═══════════════════════════════════════════════════════════════════════════════
// PHASE 1 — forbidden pattern scan
// ═══════════════════════════════════════════════════════════════════════════════

let phase1Hits = 0;

for (const filePath of filesToScan) {
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  const relPath = path.relative(BACKEND_ROOT, filePath);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Strip single-line comments before testing patterns.
    const codeOnly = line.replace(/\/\/.*$/, '');
    for (const { label, pattern } of FORBIDDEN) {
      if (pattern.test(codeOnly)) {
        console.log(`FAIL  ${relPath}:${i + 1}  [${label}]`);
        console.log(`      ${line.trim()}`);
        phase1Hits++;
      }
    }
  }
}

if (phase1Hits === 0) {
  console.log('PASS  phase1 — forbidden pattern scan: no violations found.');
} else {
  console.log(`\nFAIL  phase1 — ${phase1Hits} forbidden reference(s) found.`);
}

// ═══════════════════════════════════════════════════════════════════════════════
// PHASE 2 — SQL column extraction scan
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Load the schema fixture so we know what columns each table actually has.
 */
const FIXTURE_PATH = path.join(__dirname, 'schema_fixture.json');
const FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
// Build a Set per table for O(1) lookup.
const SCHEMA = {};
for (const [tbl, cols] of Object.entries(FIXTURE)) {
  SCHEMA[tbl] = new Set(cols);
}

/**
 * Target files for SQL extraction (Phase 2).
 */
const SQL_SCAN_FILES = [
  path.join(BACKEND_ROOT, 'app.js'),
  path.join(BACKEND_ROOT, 'routes', 'audio.js'),
  path.join(BACKEND_ROOT, 'routes', 'user.js'),
  path.join(BACKEND_ROOT, 'routes', 'hashtags.js'),
  path.join(BACKEND_ROOT, 'utils', 'imagekitSignature.js'),
  path.join(BACKEND_ROOT, 'routes', 'settingsActivity.js'),
].filter(f => fs.existsSync(f));

/**
 * Aliases we know are NOT table aliases — they are subquery aliases, CTE refs,
 * or join-condition helpers. Skip qualified refs on these entirely.
 */
const SKIP_ALIASES = new Set([
  'ub', 'ub2', 'um', 'um2', 'f', 'f_priv', 'f_priv2', 'f_priv_u',
  'sp', 'r', 'c', 'cl', 'sub', 'sq',
]);

/**
 * Strip SQL comments:
 *   -- to end of line
 *   /* ... * /  (block comments)
 */
function stripSqlComments(sql) {
  // block comments first (non-greedy)
  sql = sql.replace(/\/\*[\s\S]*?\*\//g, ' ');
  // line comments
  sql = sql.replace(/--[^\n]*/g, ' ');
  return sql;
}

/**
 * Extract all backtick template literals from a JS source string.
 * Returns array of { content, startLine } objects.
 * startLine is 1-based, computed from the character offset in the source.
 */
function extractTemplateLiterals(source) {
  const results = [];
  // We need to handle nested expressions (${ ... }) by tracking depth.
  let i = 0;
  const lines = source.split('\n');
  // Build a char-offset → line-number lookup (1-based)
  const lineStarts = [0];
  for (let li = 0; li < lines.length; li++) {
    lineStarts.push(lineStarts[li] + lines[li].length + 1);
  }
  function offsetToLine(off) {
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= off) lo = mid; else hi = mid - 1;
    }
    return lo + 1; // 1-based
  }

  while (i < source.length) {
    // Skip single-quoted strings
    if (source[i] === "'") {
      i++;
      while (i < source.length && source[i] !== "'") {
        if (source[i] === '\\') i++;
        i++;
      }
      i++;
      continue;
    }
    // Skip double-quoted strings
    if (source[i] === '"') {
      i++;
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\') i++;
        i++;
      }
      i++;
      continue;
    }
    // Skip line comments
    if (source[i] === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    // Skip block comments
    if (source[i] === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // Template literal
    if (source[i] === '`') {
      const startOffset = i;
      const startLine = offsetToLine(startOffset);
      i++;
      let content = '';
      let depth = 0;
      while (i < source.length) {
        if (source[i] === '\\') {
          content += source[i + 1] || '';
          i += 2;
          continue;
        }
        if (depth === 0 && source[i] === '`') {
          i++;
          break;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          depth++;
          content += ' '; // replace expression with space — we don't need the value
          i += 2;
          continue;
        }
        if (depth > 0 && source[i] === '}') {
          depth--;
          i++;
          continue;
        }
        if (depth === 0) {
          content += source[i];
        }
        i++;
      }
      results.push({ content, startLine });
      continue;
    }
    i++;
  }
  return results;
}

/**
 * Decide whether a template literal looks like SQL.
 * We require at least one SQL keyword to avoid false positives.
 */
const SQL_KEYWORD_RE = /\b(SELECT|FROM|WHERE|JOIN|INSERT|UPDATE|DELETE)\b/i;
function looksLikeSql(content) {
  return SQL_KEYWORD_RE.test(content);
}

/**
 * Build an alias → table map from a SQL string.
 * Handles: FROM tableName, FROM tableName alias, JOIN tableName alias
 * Also handles: FROM tableName AS alias, JOIN tableName AS alias
 */
function buildAliasMap(sql) {
  const map = {}; // alias → tableName
  // Match: (FROM|JOIN) tableName (AS)? alias?
  const re = /\b(?:FROM|JOIN)\s+(\w+)(?:\s+AS\s+(\w+)|\s+(\w+)(?!\s*\())?/gi;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const tbl = m[1].toLowerCase();
    const alias = (m[2] || m[3] || '').toLowerCase();
    // Map the table name to itself (for unaliased references like users.col)
    if (SCHEMA[tbl]) {
      map[tbl] = tbl;
    }
    if (alias && alias !== tbl) {
      map[alias] = tbl;
    }
  }
  return map;
}

/**
 * Extract qualified column references: alias.column
 * Returns array of { alias, column }
 */
function extractQualifiedRefs(sql) {
  const refs = [];
  // Match word.word but skip things like schema::type casts and 'table'.'col' patterns
  const re = /\b([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)\b/gi;
  let m;
  while ((m = re.exec(sql)) !== null) {
    refs.push({ alias: m[1].toLowerCase(), column: m[2].toLowerCase() });
  }
  return refs;
}

/**
 * Columns that are valid but appear in the form COALESCE(p.user_id, p.creator_id).
 * Both user_id and creator_id exist on posts — explicitly whitelist the COALESCE pattern.
 * We skip this by just checking the fixture; both columns are in FIXTURE.posts so this
 * will naturally pass without special-casing.
 */

let phase2Hits = 0;

for (const filePath of SQL_SCAN_FILES) {
  const source = fs.readFileSync(filePath, 'utf8');
  const relPath = path.relative(BACKEND_ROOT, filePath);
  const literals = extractTemplateLiterals(source);

  for (const { content, startLine } of literals) {
    if (!looksLikeSql(content)) continue;

    const cleanSql = stripSqlComments(content);
    const aliasMap = buildAliasMap(cleanSql);
    const refs = extractQualifiedRefs(cleanSql);

    for (const { alias, column } of refs) {
      // Skip known non-table aliases
      if (SKIP_ALIASES.has(alias)) continue;

      const tbl = aliasMap[alias];
      if (!tbl) continue; // alias not in this query's FROM/JOIN — skip

      const knownCols = SCHEMA[tbl];
      if (!knownCols) continue; // table not in fixture — skip (not our concern here)

      if (!knownCols.has(column)) {
        console.log(`FAIL  ${relPath}:~${startLine}  [${alias}.${column} — column '${column}' not in fixture for table '${tbl}']`);
        phase2Hits++;
      }
    }
  }
}

if (phase2Hits === 0) {
  console.log('PASS  phase2 — SQL column extraction scan: no unknown column references found.');
} else {
  console.log(`\nFAIL  phase2 — ${phase2Hits} unknown column reference(s) found.`);
}

// ═══════════════════════════════════════════════════════════════════════════════
// Final result
// ═══════════════════════════════════════════════════════════════════════════════

const totalHits = phase1Hits + phase2Hits;
if (totalHits === 0) {
  console.log('\nPASS  schema_column_check: all checks passed.');
  process.exit(0);
} else {
  console.log(`\nFAIL  schema_column_check: ${totalHits} total violation(s). See above.`);
  process.exit(1);
}
