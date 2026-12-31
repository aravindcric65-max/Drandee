'use strict';

/**
 * IndexNow submission script for Drandee.
 *
 * Reads INDEXNOW_KEY (falling back to the 32-char lowercase alphanumeric key
 * file in frontend/public/<key>.txt), fetches ${SITE_URL}/sitemap.xml,
 * extracts every <loc> URL, chunks into batches of 500, and POSTs each batch
 * to https://api.indexnow.org/indexnow.
 *
 * Usage (from C:\dev\Drandee\backend):
 *   node scripts/submit_indexnow.js [--dry-run]
 */

const fs = require('fs');
const path = require('path');

try {
  require('dotenv').config({ path: path.join(__dirname, '../.env') });
} catch (_) {}

const SITE_URL = (process.env.SITE_URL || 'https://drandee.in').trim().replace(/\/+$/, '');
const BATCH_SIZE = 500;
const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

function resolveIndexNowKey() {
  const fromEnv = String(process.env.INDEXNOW_KEY || '').trim();
  if (/^[a-z0-9]{32}$/.test(fromEnv)) {
    return fromEnv;
  }

  const publicDir = path.join(__dirname, '../../frontend/public');
  if (fs.existsSync(publicDir)) {
    const files = fs.readdirSync(publicDir);
    for (const file of files) {
      const m = file.match(/^([a-z0-9]{32})\.txt$/);
      if (!m) continue;
      const stem = m[1];
      const content = fs.readFileSync(path.join(publicDir, file), 'utf8').trim();
      if (content === stem) {
        return stem;
      }
    }
  }

  throw new Error(
    'INDEXNOW_KEY is not set and no matching 32-char <key>.txt exists in frontend/public/'
  );
}

function extractLocsFromXml(xml) {
  const locs = [];
  const seen = new Set();
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let match;
  while ((match = re.exec(xml)) !== null) {
    const url = match[1].replace(/&amp;/g, '&').trim();
    if (url && !seen.has(url)) {
      seen.add(url);
      locs.push(url);
    }
  }
  return locs;
}

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

async function run() {
  const dryRun = process.argv.includes('--dry-run');
  const key = resolveIndexNowKey();
  const parsedSite = new URL(SITE_URL);
  const host = parsedSite.host;
  const keyLocation = `${SITE_URL}/${key}.txt`;
  const sitemapUrl = `${SITE_URL}/sitemap.xml`;

  console.log(`Fetching sitemap: ${sitemapUrl}`);
  const sitemapRes = await fetch(sitemapUrl, {
    headers: { 'User-Agent': 'DrandeeIndexNowSubmitter/1.0' },
  });
  if (!sitemapRes.ok) {
    throw new Error(`Failed to fetch sitemap (${sitemapRes.status} ${sitemapRes.statusText})`);
  }

  const xml = await sitemapRes.text();
  const urls = extractLocsFromXml(xml);
  if (urls.length === 0) {
    throw new Error('No <loc> URLs found in sitemap.xml');
  }

  const batches = chunkArray(urls, BATCH_SIZE);
  console.log(`Host=${host} KeyLocation=${keyLocation} URLs=${urls.length} Batches=${batches.length}`);

  let allOk = true;
  for (let idx = 0; idx < batches.length; idx++) {
    const batch = batches[idx];
    const payload = {
      host,
      key,
      keyLocation,
      urlList: batch,
    };

    if (dryRun) {
      console.log(`[Batch ${idx + 1}/${batches.length}] DRY-RUN count=${batch.length}`);
      continue;
    }

    const postRes = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(payload),
    });
    const bodyText = await postRes.text().catch(() => '');
    console.log(
      `[Batch ${idx + 1}/${batches.length}] HTTP ${postRes.status} (${batch.length} URLs)${bodyText ? ` — ${bodyText.slice(0, 120)}` : ''}`
    );
    if (postRes.status !== 200 && postRes.status !== 202) {
      allOk = false;
    }
  }

  if (!allOk) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error('submit_indexnow failed:', err.message);
  process.exit(1);
});
