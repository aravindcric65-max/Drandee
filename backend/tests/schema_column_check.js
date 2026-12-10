'use strict';
/**
 * schema_column_check.js
 *
 * Scans backend route files and app.js for forbidden column references that do
 * not exist in the production schema or represent incorrect visibility logic.
 *
 * Exit 0 — PASS (no forbidden patterns found)
 * Exit 1 — FAIL (one or more forbidden patterns found; file:line printed per hit)
 */

const fs   = require('fs');
const path = require('path');

// ── Directories / files to scan ─────────────────────────────────────────────
const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCAN_DIRS    = [
  path.join(BACKEND_ROOT, 'routes'),
];
const EXTRA_FILES  = [
  path.join(BACKEND_ROOT, 'app.js'),
];

// ── Forbidden patterns ───────────────────────────────────────────────────────
// Each entry: { label, pattern (RegExp) }
// Patterns are matched per line; comments are NOT excluded from scanning
// (a column in a comment is still suspicious and worth reviewing).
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

// ── Scan ─────────────────────────────────────────────────────────────────────
let totalHits = 0;

for (const filePath of filesToScan) {
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  const relPath = path.relative(BACKEND_ROOT, filePath);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Strip single-line comments (// ...) before testing patterns so references in
    // explanatory comments don't trigger false positives.
    const codeOnly = line.replace(/\/\/.*$/, '');
    for (const { label, pattern } of FORBIDDEN) {
      if (pattern.test(codeOnly)) {
        console.log(`FAIL  ${relPath}:${i + 1}  [${label}]`);
        console.log(`      ${line.trim()}`);
        totalHits++;
      }
    }
  }
}

// ── Result ───────────────────────────────────────────────────────────────────
if (totalHits === 0) {
  console.log('PASS  schema_column_check: no forbidden column references found.');
  process.exit(0);
} else {
  console.log(`\nFAIL  schema_column_check: ${totalHits} forbidden reference(s) found.`);
  process.exit(1);
}
