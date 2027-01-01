'use strict';

/**
 * Phase A1 Baseline & Post-Optimization Latency Audit
 * Usage:
 *   node scripts/perf_audit.js [--base https://drandee.in] [--runs 5] [--user 59] [--username pattumuthumu_oh4otv] [--post 40]
 */

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const args = {
    base: process.env.PERF_BASE_URL || 'https://drandee.in',
    runs: 5,
    userId: process.env.PERF_USER_ID || '59',
    username: process.env.PERF_USERNAME || 'pattumuthumu_oh4otv',
    postId: process.env.PERF_POST_ID || '40',
    out: null,
    inProcess: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--base' && argv[i + 1]) { args.base = argv[++i]; }
    else if (a === '--in-process' || a === '--local') { args.inProcess = true; }
    else if (a === '--runs' && argv[i + 1]) { args.runs = Math.max(1, parseInt(argv[++i], 10) || 5); }
    else if (a === '--user' && argv[i + 1]) { args.userId = argv[++i]; }
    else if (a === '--username' && argv[i + 1]) { args.username = argv[++i]; }
    else if (a === '--post' && argv[i + 1]) { args.postId = argv[++i]; }
    else if (a === '--out' && argv[i + 1]) { args.out = argv[++i]; }
  }
  args.base = args.base.replace(/\/+$/, '');
  return args;
}

function percentile(sortedNums, p) {
  if (!sortedNums.length) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.ceil((p / 100) * sortedNums.length) - 1));
  return Number(sortedNums[idx].toFixed(1));
}

async function timeRequest(url, headers = {}) {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 15000);
  const t0 = process.hrtime.bigint();
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const buf = await res.arrayBuffer();
    const dtMs = Number(process.hrtime.bigint() - t0) / 1e6;
    return {
      ok: true,
      status: res.status,
      bytes: buf.byteLength,
      encoding: res.headers.get('content-encoding') || '-',
      cache: res.headers.get('x-cache') || res.headers.get('x-vercel-cache') || '-',
      ms: dtMs,
    };
  } catch (err) {
    const dtMs = Number(process.hrtime.bigint() - t0) / 1e6;
    return {
      ok: false,
      status: 0,
      bytes: 0,
      encoding: '-',
      cache: '-',
      error: err?.message || 'fetch failed',
      ms: dtMs,
    };
  } finally {
    clearTimeout(tid);
  }
}

function buildRoutes(cfg) {
  const authHeader = process.env.PERF_AUTH_TOKEN
    ? { Authorization: `Bearer ${process.env.PERF_AUTH_TOKEN}` }
    : {};
  return [
    { name: 'GET /api/health', path: '/api/health', headers: {} },
    { name: 'GET /api/posts/feed?limit=10', path: '/api/posts/feed?limit=10', headers: authHeader },
    { name: 'GET /api/posts/<fixture>', path: `/api/posts/${cfg.postId}`, headers: {} },
    { name: 'GET /api/search/suggest?q=ta', path: '/api/search/suggest?q=ta', headers: {} },
    { name: 'GET /api/search?q=test&tab=all', path: '/api/search?q=test&tab=all', headers: {} },
    { name: 'GET /api/hashtags/tech/summary', path: '/api/hashtags/tech/summary', headers: {} },
    { name: `GET /api/user/${cfg.userId}/posts`, path: `/api/user/${cfg.userId}/posts`, headers: {} },
    { name: `GET /u/${cfg.username} (Googlebot HTML)`, path: `/u/${cfg.username}`, headers: { 'User-Agent': 'Googlebot/2.1' } },
    { name: `GET /v/${cfg.postId} (HTML)`, path: `/v/${cfg.postId}`, headers: { 'User-Agent': 'Googlebot/2.1' } },
  ];
}

async function runAudit(cfg) {
  const routes = buildRoutes(cfg);
  const rows = [];

  for (const r of routes) {
    const samples = [];
    const statuses = new Set();
    let lastBytes = 0;
    let lastEnc = '-';
    let lastErr = null;
    for (let i = 0; i < cfg.runs; i += 1) {
      const res = await timeRequest(`${cfg.base}${r.path}`, r.headers);
      samples.push(res.ms);
      statuses.add(res.status);
      lastBytes = res.bytes;
      lastEnc = res.encoding;
      if (res.error) lastErr = res.error;
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    const statusList = Array.from(statuses).join(',');
    const pass = p95 < 250 && !statuses.has(0) && !statuses.has(500) && !statuses.has(502);
    rows.push({
      route: r.name,
      path: r.path,
      status: statusList,
      p50,
      p95,
      min: Number(sorted[0].toFixed(1)),
      max: Number(sorted[sorted.length - 1].toFixed(1)),
      bytes: lastBytes,
      encoding: lastEnc,
      verdict: pass ? 'PASS' : 'FAIL',
      error: lastErr,
    });
  }

  return rows;
}

if (require.main === module) {
  (async () => {
    const cfg = parseArgs(process.argv);
    let server = null;
    if (cfg.inProcess) {
      require('dotenv').config({ path: path.join(__dirname, '../.env') });
      const app = require('../app');
      server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      cfg.base = `http://127.0.0.1:${server.address().port}`;
      // Warm up connection pool & cold caches before timed runs
      const warmRoutes = buildRoutes(cfg);
      for (const wr of warmRoutes) {
        await timeRequest(`${cfg.base}${wr.path}`, wr.headers);
      }
    }
    try {
      console.log(`\nDrandee Perf Audit | base=${cfg.base} | runs=${cfg.runs}\n`);
      const rows = await runAudit(cfg);

    const pad = (s, w) => String(s).padEnd(w);
    const rpad = (s, w) => String(s).padStart(w);
    console.log(
      `${pad('route', 40)} | ${rpad('status', 7)} | ${rpad('p50(ms)', 8)} | ${rpad('p95(ms)', 8)} | ${pad('enc', 6)} | ${pad('verdict (<250ms)', 16)}`
    );
    console.log('-'.repeat(98));
    for (const row of rows) {
      console.log(
        `${pad(row.route, 40)} | ${rpad(row.status, 7)} | ${rpad(row.p50, 8)} | ${rpad(row.p95, 8)} | ${pad(row.encoding, 6)} | ${pad(row.verdict, 16)}`
      );
      if (row.error) {
        console.log(`  error: ${row.error}`);
      }
    }

    const report = {
      measuredAt: new Date().toISOString(),
      base: cfg.base,
      runs: cfg.runs,
      thresholdMs: 250,
      rows,
    };

    if (cfg.out) {
      fs.writeFileSync(path.resolve(cfg.out), JSON.stringify(report, null, 2) + '\n', 'utf8');
      console.log(`\nSaved JSON report to ${cfg.out}`);
    }

      const failCount = rows.filter((x) => x.verdict !== 'PASS').length;
      console.log(`\nSummary: ${rows.length - failCount}/${rows.length} under 250ms p95.`);
    } finally {
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
      if (cfg.inProcess) {
        const { pool } = require('../config/database');
        await pool.end().catch(() => {});
      }
    }
    process.exit(0);
  })().catch((err) => {
    console.error('perf_audit failed:', err);
    process.exit(1);
  });
}

module.exports = { runAudit, parseArgs, percentile };
