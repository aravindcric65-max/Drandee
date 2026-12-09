'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'frontend', 'public');
const BRAND_SOURCE_DIR = path.join(PUBLIC_DIR, 'brand-source');
const TMP_PROFILE = path.join(ROOT_DIR, 'backend', 'scratch', 'chrome_brand_pack');

fs.mkdirSync(BRAND_SOURCE_DIR, { recursive: true });
fs.mkdirSync(TMP_PROFILE, { recursive: true });

function buildMarkSvg({ monochromeColor, withGlow = false, backgroundRect = false, rounded = true, insetScale = 1 }) {
  const gradId = 'drandeeGrad';
  const filterId = 'drandeePlayGlow';
  const pad = ((1 - insetScale) * 50).toFixed(2);
  const innerSize = (100 * insetScale).toFixed(2);

  const innerPaths = `
    <path d="M 32 10 L 48 10 C 72 10 90 27 90 50 C 90 73 72 90 48 90 L 32 90" stroke="${monochromeColor}" stroke-width="4.5" stroke-opacity="0.85" stroke-linecap="round" fill="none"/>
    <path d="M 32 18 L 50 18 C 70 18 82 32 82 50 C 82 68 70 82 50 82 L 32 82 C 20 82 13 74 13 62 L 13 38 C 13 26 20 18 32 18 Z M 36 34 L 48 34 C 58 34 64 41 64 50 C 64 59 58 66 48 66 L 36 66 C 32 66 30 64 30 60 L 30 40 C 30 36 32 34 36 34 Z" fill="${monochromeColor}" fill-rule="evenodd"/>
    <path d="M 23 28 L 23 72" stroke="url(#${gradId})" stroke-width="7" stroke-linecap="round" fill="none"/>
    <path d="M 41 39 L 56 50 L 41 61 Z" fill="#FF073A" stroke="#FF073A" stroke-width="1.5" stroke-linejoin="round"${withGlow ? ` filter="url(#${filterId})"` : ''}/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none">
  <defs>
    <linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="23" y1="28" x2="23" y2="72">
      <stop offset="0%" stop-color="#00F0FF"/>
      <stop offset="100%" stop-color="#8A2BE2"/>
    </linearGradient>${withGlow ? `
    <filter id="${filterId}" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="blurInner"/>
      <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blurOuter"/>
      <feMerge>
        <feMergeNode in="blurOuter"/>
        <feMergeNode in="blurInner"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>` : ''}
  </defs>
  ${backgroundRect ? `<rect width="100" height="100"${rounded ? ' rx="22"' : ''} fill="#121215"/>` : ''}
  ${insetScale < 1 ? `<svg x="${pad}" y="${pad}" width="${innerSize}" height="${innerSize}" viewBox="0 0 100 100" fill="none">${innerPaths}\n  </svg>` : innerPaths}
</svg>`;
}

function buildOgSvg() {
  const logoMarkup = buildMarkSvg({ monochromeColor: '#FFFFFF', withGlow: true, backgroundRect: false, insetScale: 1 })
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>$/, '')
    .replace(/<defs>([\s\S]*?)<\/defs>/, '');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" fill="none">
  <defs>
    <linearGradient id="ogGrad" gradientUnits="userSpaceOnUse" x1="23" y1="28" x2="23" y2="72">
      <stop offset="0%" stop-color="#00F0FF"/>
      <stop offset="100%" stop-color="#8A2BE2"/>
    </linearGradient>
    <linearGradient id="ogLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#00F0FF"/>
      <stop offset="100%" stop-color="#8A2BE2"/>
    </linearGradient>
    <filter id="ogPlayGlow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="blurInner"/>
      <feGaussianBlur in="SourceGraphic" stdDeviation="5.5" result="blurOuter"/>
      <feMerge>
        <feMergeNode in="blurOuter"/>
        <feMergeNode in="blurInner"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
    <radialGradient id="ogBgGlow" cx="50%" cy="38%" r="55%">
      <stop offset="0%" stop-color="#FF073A" stop-opacity="0.14"/>
      <stop offset="45%" stop-color="#8A2BE2" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="#121215" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="#121215"/>
  <rect width="1200" height="630" fill="url(#ogBgGlow)"/>
  <svg x="515" y="105" width="170" height="170" viewBox="0 0 100 100" fill="none">
    ${logoMarkup.replace(/url\(#drandeeGrad\)/g, 'url(#ogGrad)').replace(/url\(#drandeePlayGlow\)/g, 'url(#ogPlayGlow)').trim()}
  </svg>
  <text x="600" y="370" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="82" font-weight="800" letter-spacing="-2" fill="#FFFFFF">Drandee</text>
  <rect x="520" y="400" width="160" height="5" rx="2.5" fill="url(#ogLineGrad)"/>
  <text x="600" y="468" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="32" font-weight="500" fill="#E4E4E7">Discover Talent. Not Just Followers.</text>
</svg>`;
}

function buildIcoFromPngs(pngEntries) {
  // ICO header (6 bytes) + N directory entries (16 bytes each) + PNG payloads
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // 1 = ICON
  header.writeUInt16LE(count, 4);

  const dirBuffers = [];
  let offset = 6 + count * 16;
  for (const entry of pngEntries) {
    const dir = Buffer.alloc(16);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, 0);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, 1);
    dir.writeUInt8(0, 2);
    dir.writeUInt8(0, 3);
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(entry.data.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirBuffers.push(dir);
    offset += entry.data.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...pngEntries.map((e) => e.data)]);
}

class CDP {
  constructor(wsUrl) {
    this.id = 0;
    this.pending = new Map();
    this.ws = new WebSocket(wsUrl);
    this.ready = new Promise((r, j) => {
      this.ws.addEventListener('open', r);
      this.ws.addEventListener('error', j);
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) reject(new Error(m.error.message));
        else resolve(m.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    this.ws.close();
  }
}

async function renderSvgToPng(cdp, svgMarkup, width, height, { transparent = true, outPath }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  if (transparent) {
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  } else {
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 18, g: 18, b: 21, a: 1 } });
  }

  const html = `<!DOCTYPE html><html><head><style>
    html,body{margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden;background:transparent;}
    svg{display:block;width:${width}px;height:${height}px;}
  </style></head><body>${svgMarkup}</body></html>`;

  const tree = await cdp.send('Page.getFrameTree');
  await cdp.send('Page.setDocumentContent', { frameId: tree.frameTree.frame.id, html });
  await new Promise((r) => setTimeout(r, 80));

  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    omitBackground: transparent,
    clip: { x: 0, y: 0, width, height, scale: 1 },
  });

  const buf = Buffer.from(data, 'base64');
  if (outPath) fs.writeFileSync(outPath, buf);
  return buf;
}

(async () => {
  // 1. Write canonical SVG sources in frontend/public/brand-source/
  const svgOnLight = buildMarkSvg({ monochromeColor: '#18181B', withGlow: false, backgroundRect: false, insetScale: 1 });
  const svgOnDark = buildMarkSvg({ monochromeColor: '#FFFFFF', withGlow: true, backgroundRect: false, insetScale: 1 });
  const svgAppIcon = buildMarkSvg({ monochromeColor: '#FFFFFF', withGlow: true, backgroundRect: true, rounded: true, insetScale: 0.82 });
  const svgFavicon = buildMarkSvg({ monochromeColor: '#FFFFFF', withGlow: false, backgroundRect: true, rounded: true, insetScale: 0.82 });
  const svgAppleOpaque = buildMarkSvg({ monochromeColor: '#FFFFFF', withGlow: true, backgroundRect: true, rounded: false, insetScale: 0.78 });
  const svgOg = buildOgSvg();

  fs.writeFileSync(path.join(BRAND_SOURCE_DIR, 'drandee-logo-on-light.svg'), svgOnLight, 'utf8');
  fs.writeFileSync(path.join(BRAND_SOURCE_DIR, 'drandee-logo-on-dark.svg'), svgOnDark, 'utf8');
  fs.writeFileSync(path.join(BRAND_SOURCE_DIR, 'drandee-logo-app-icon.svg'), svgAppIcon, 'utf8');
  fs.writeFileSync(path.join(BRAND_SOURCE_DIR, 'favicon.svg'), svgFavicon, 'utf8');

  // 2. Render all PNG sizes via installed headless Chrome
  fs.rmSync(TMP_PROFILE, { recursive: true, force: true });
  fs.mkdirSync(TMP_PROFILE, { recursive: true });
  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${TMP_PROFILE}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let wsBase = null;
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Chrome startup timeout')), 15000);
    chrome.stderr.on('data', (chunk) => {
      const m = chunk.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(t); wsBase = m[1]; resolve(); }
    });
  });

  const targets = await fetch(wsBase.replace('ws://', 'http://').replace(/\/devtools\/browser.*/, '/json/list')).then((r) => r.json());
  const cdp = new CDP((targets.find((t) => t.type === 'page') || targets[0]).webSocketDebuggerUrl);
  await cdp.send('Page.enable');

  try {
    const pLight1024 = path.join(BRAND_SOURCE_DIR, 'drandee-logo-on-light-1024.png');
    const pDark1024 = path.join(BRAND_SOURCE_DIR, 'drandee-logo-on-dark-1024.png');
    const pIcon1024 = path.join(BRAND_SOURCE_DIR, 'drandee-logo-app-icon-1024.png');
    const p512 = path.join(BRAND_SOURCE_DIR, 'logo512.png');
    const p192 = path.join(BRAND_SOURCE_DIR, 'logo192.png');
    const pApple = path.join(BRAND_SOURCE_DIR, 'apple-touch-icon.png');
    const pFav32 = path.join(BRAND_SOURCE_DIR, 'favicon-32.png');
    const pOg = path.join(BRAND_SOURCE_DIR, 'og-image.png');

    await renderSvgToPng(cdp, svgOnLight, 1024, 1024, { transparent: true, outPath: pLight1024 });
    await renderSvgToPng(cdp, svgOnDark, 1024, 1024, { transparent: true, outPath: pDark1024 });
    await renderSvgToPng(cdp, svgAppIcon, 1024, 1024, { transparent: true, outPath: pIcon1024 });
    await renderSvgToPng(cdp, svgAppIcon, 512, 512, { transparent: true, outPath: p512 });
    await renderSvgToPng(cdp, svgAppIcon, 192, 192, { transparent: true, outPath: p192 });
    await renderSvgToPng(cdp, svgAppleOpaque, 180, 180, { transparent: false, outPath: pApple });
    const fav32Buf = await renderSvgToPng(cdp, svgFavicon, 32, 32, { transparent: true, outPath: pFav32 });
    const fav16Buf = await renderSvgToPng(cdp, svgFavicon, 16, 16, { transparent: true });
    await renderSvgToPng(cdp, svgOg, 1200, 630, { transparent: false, outPath: pOg });

    // 3. Copy runtime brand assets into frontend/public/ (never delete old files)
    fs.copyFileSync(path.join(BRAND_SOURCE_DIR, 'favicon.svg'), path.join(PUBLIC_DIR, 'favicon.svg'));
    fs.copyFileSync(pFav32, path.join(PUBLIC_DIR, 'favicon-32.png'));
    fs.writeFileSync(path.join(PUBLIC_DIR, 'favicon.ico'), buildIcoFromPngs([
      { size: 16, data: fav16Buf },
      { size: 32, data: fav32Buf },
    ]));
    fs.copyFileSync(p192, path.join(PUBLIC_DIR, 'logo192.png'));
    fs.copyFileSync(p512, path.join(PUBLIC_DIR, 'logo512.png'));
    fs.copyFileSync(pApple, path.join(PUBLIC_DIR, 'apple-touch-icon.png'));
    fs.copyFileSync(pOg, path.join(PUBLIC_DIR, 'og-image.png'));

    // 4. Zip pack into frontend/public/brand-source/drandee-logo-pack.zip
    const zipPath = path.join(BRAND_SOURCE_DIR, 'drandee-logo-pack.zip');
    const packFiles = [
      'drandee-logo-on-light.svg',
      'drandee-logo-on-dark.svg',
      'drandee-logo-app-icon.svg',
      'favicon.svg',
      'drandee-logo-on-light-1024.png',
      'drandee-logo-on-dark-1024.png',
      'drandee-logo-app-icon-1024.png',
      'logo512.png',
      'logo192.png',
      'apple-touch-icon.png',
      'favicon-32.png',
      'og-image.png',
    ].map((f) => path.join(BRAND_SOURCE_DIR, f));

    const quotedPaths = packFiles.map((f) => `'${f.replace(/'/g, "''")}'`).join(',');
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path ${quotedPaths} -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
    ], { stdio: 'inherit' });

    // Report exact pixel dimensions and sizes
    console.log('\nGenerated brand pack:');
    for (const f of packFiles) {
      const stat = fs.statSync(f);
      let dim = 'SVG';
      if (f.endsWith('.png')) {
        const b = fs.readFileSync(f);
        dim = `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
      }
      console.log(`  ${path.basename(f).padEnd(32)} ${dim.padEnd(10)} ${stat.size} bytes`);
    }
    console.log(`  ZIP: ${zipPath} (${fs.statSync(zipPath).size} bytes)`);
  } finally {
    try { cdp.close(); } catch (_) {}
    try { chrome.kill('SIGKILL'); } catch (_) {}
    await new Promise((r) => setTimeout(r, 300));
    try { fs.rmSync(TMP_PROFILE, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((err) => {
  console.error('Brand pack generation failed:', err);
  process.exit(1);
});
