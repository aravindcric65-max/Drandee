'use strict';

/**
 * Secrets & Sensitive Literal Guard (D6)
 *
 * Scans backend code, frontend source, and (when present) frontend/build bundles
 * for accidentally committed private keys, Supabase service keys, or hardcoded signing fallbacks.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const SCAN_DIRS = [
  path.join(ROOT, 'backend', 'routes'),
  path.join(ROOT, 'backend', 'utils'),
  path.join(ROOT, 'backend', 'models'),
  path.join(ROOT, 'backend', 'middleware'),
  path.join(ROOT, 'backend', 'lib'),
  path.join(ROOT, 'frontend', 'src'),
];

const PATTERNS = [
  { name: 'PRIVATE_KEY_BLOCK', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'SUPABASE_SECRET_LITERAL', re: /sb_secret_[A-Za-z0-9_-]{16,}/ },
  { name: 'HARDCODED_FALLBACK_SECRET', re: /process\.env\.\w+\s*\|\|\s*['"`](?:default-secret|changeme|dev-secret|supersecret)['"`]/i },
  { name: 'STRIPE_LIVE_KEY', re: /sk_live_[A-Za-z0-9]{16,}/ },
];

const CLIENT_FORBIDDEN_PATTERNS = [
  { name: 'BACKEND_ENV_IN_CLIENT', re: /\b(?:SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|DATABASE_URL|EXPORT_SECRET|WEBHOOK_PAYMENT_SECRET)\b/ },
];

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walkFiles(full, out);
    } else if (/\.(js|jsx|ts|tsx|json)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function runSecretsScan() {
  const violations = [];
  const clientDir = path.join(ROOT, 'frontend', 'src');
  const buildDir = path.join(ROOT, 'frontend', 'build', 'static', 'js');

  for (const dir of [...SCAN_DIRS, ...(fs.existsSync(buildDir) ? [buildDir] : [])]) {
    const isClient = dir.startsWith(clientDir) || dir.startsWith(buildDir);
    for (const file of walkFiles(dir)) {
      const rel = path.relative(ROOT, file);
      if (file.endsWith('.test.js') || file.endsWith('.test.jsx') || file.includes('check_secrets_guard')) continue;
      const content = fs.readFileSync(file, 'utf8');
      for (const p of PATTERNS) {
        if (p.re.test(content)) {
          violations.push(`${rel}: matched ${p.name}`);
        }
      }
      if (isClient) {
        for (const cp of CLIENT_FORBIDDEN_PATTERNS) {
          if (cp.re.test(content)) {
            violations.push(`${rel}: matched ${cp.name}`);
          }
        }
      }
    }
  }
  return violations;
}

if (require.main === module) {
  const violations = runSecretsScan();
  if (violations.length > 0) {
    console.error('❌ SECRETS GUARD VIOLATIONS FOUND:');
    for (const v of violations) console.error('  ' + v);
    process.exit(1);
  }
  console.log('PASS check_secrets_guard: zero hardcoded secrets or leaked backend env keys found.');
  process.exit(0);
}

module.exports = { runSecretsScan };
