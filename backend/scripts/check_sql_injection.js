'use strict';

/**
 * Static SQL Injection Guard (D3)
 *
 * Scans backend/routes, backend/models, and backend/utils for:
 *  1) Direct string concatenation with SQL keywords or request inputs
 *  2) Unsafe `${...}` template interpolations inside `.query(...)` calls unless
 *     matching known safe parameterized placeholders (`$${idx}`, `$${params.length + 1}`)
 *     or explicit allowlisted SQL predicate builders.
 */

const fs = require('fs');
const path = require('path');

const TARGET_DIRS = [
  path.resolve(__dirname, '../routes'),
  path.resolve(__dirname, '../models'),
  path.resolve(__dirname, '../utils'),
];

const SAFE_EXACT_INTERPS = new Set([
  'visPredicate',
  'visibilityPredicate',
  'orderBy',
  'sortExpr',
  'dateWhere',
  'durationWhere',
  'tabWhere',
  'whereClause',
  'whereSql',
  'extraWhere',
  'filterSql',
  'cursorSql',
  'limitClause',
  'placeholder',
  'placeholders',
  'inPlaceholders',
  'setClause',
  'TAG_MATCH',
  'POST_SELECT_COLUMNS',
  'FEED_POST_COLUMNS',
  'feedSelect',
  'MEDIA_JOIN',
  'userAlias',
  'postAlias',
  'viewerParam',
  'v',
  'direction',
  'modePredicate',
  'rankExpr',
  'timeFilter',
]);

const DANGEROUS_SQL_CONCAT_RE = /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[\s\S]{0,120}\+\s*(?:req\.(?:body|query|params)|body\.|query\.|params\.)/i;
const DANGEROUS_SQL_USER_INTERP_RE = /\b(?:SELECT|INSERT|UPDATE|DELETE|WHERE|AND|OR|ORDER BY|GROUP BY|SET|VALUES|INTO|FROM)\b[\s\S]{0,160}\$\{\s*(?!params\.length)(?:req\.(?:body|query|params)|body\.|query\.|params\.)/i;

function isSafeSqlInterp(sqlText, matchOffset, expr) {
  // Parameterized placeholder slot: $${idx++}, $${paramIndex + 1}, $${params.length + 1}
  const precededByDollar = matchOffset > 0 && sqlText[matchOffset - 1] === '$';
  if (
    precededByDollar &&
    /^(?:[a-zA-Z_]\w*(?:\+\+)?|[a-zA-Z_]\w*\s*\+\s*\d+|\(?params\.length\s*\+\s*\d+\)?)$/.test(expr)
  ) {
    return true;
  }
  if (/^\$?(?:params|values)\.length\s*\+\s*\d+$/.test(expr)) return true;
  if (SAFE_EXACT_INTERPS.has(expr)) return true;
  if (/^[A-Z0-9_]+$/.test(expr)) return true;
  if (/^(?:updates|updateFields|setClauses|columns|clauses|conditions|placeholders)\.join\(/i.test(expr)) return true;
  if (/^getSafetyWhereClause\(/i.test(expr)) return true;
  if (/(?:Predicate|Where|Clause|Columns|OrderBy|Placeholders|Alias|Expr|Join)$/i.test(expr)) return true;
  return false;
}

function scanFile(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const violations = [];
  const rel = path.relative(path.resolve(__dirname, '../..'), filePath);

  if (DANGEROUS_SQL_USER_INTERP_RE.test(src)) {
    const lines = src.split('\n');
    lines.forEach((line, idx) => {
      if (DANGEROUS_SQL_USER_INTERP_RE.test(line)) {
        violations.push(`${rel}:${idx + 1}: Direct req/body/query/params interpolation in SQL: ${line.trim()}`);
      }
    });
  }

  if (DANGEROUS_SQL_CONCAT_RE.test(src)) {
    const lines = src.split('\n');
    lines.forEach((line, idx) => {
      if (DANGEROUS_SQL_CONCAT_RE.test(line)) {
        violations.push(`${rel}:${idx + 1}: SQL string concatenation with request input: ${line.trim()}`);
      }
    });
  }

  const queryBacktickRe = /\.query\(\s*`([\s\S]*?)`\s*(?:,|\))/g;
  let match;
  while ((match = queryBacktickRe.exec(src)) !== null) {
    const sqlText = match[1];
    const interpRe = /\$\{([^}]+)\}/g;
    let im;
    while ((im = interpRe.exec(sqlText)) !== null) {
      const expr = im[1].trim();
      if (isSafeSqlInterp(sqlText, im.index, expr)) continue;
      const prefixLine = src.slice(0, match.index + im.index).split('\n').length;
      violations.push(`${rel}:${prefixLine}: Unrecognized SQL template interpolation \${${expr}} inside .query()`);
    }
  }

  return violations;
}

function runCheck() {
  const allViolations = [];
  for (const dir of TARGET_DIRS) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.js')) continue;
      allViolations.push(...scanFile(path.join(dir, file)));
    }
  }
  return allViolations;
}

if (require.main === module) {
  const violations = runCheck();
  if (violations.length > 0) {
    console.error('❌ SQL INJECTION GUARD VIOLATIONS FOUND:');
    for (const v of violations) console.error('  ' + v);
    process.exit(1);
  }
  console.log('PASS check_sql_injection: zero unsafe SQL concatenations or interpolations found.');
  process.exit(0);
}

module.exports = { scanFile, runCheck };
