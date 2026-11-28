/**
 * Generate Drandee brand image assets from frontend/public/brand-source/drandee-logo.svg.
 *
 * Run from frontend/:
 *   node scripts/generate-brand-assets.js
 *
 * Outputs into frontend/public/:
 *   - logo192.png         (192x192, transparent, ~10% padding)
 *   - logo512.png         (512x512, transparent, ~10% padding)
 *   - apple-touch-icon.png (180x180, opaque #080808, ~15% padding)
 *   - favicon-32.png      (32x32, transparent)
 *   - favicon.svg         (copied from brand-source/drandee-logo.svg)
 *   - og-image.png        (1200x630, opaque #080808, < 300 KB)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const PUBLIC_DIR = path.resolve(__dirname, '../public');
const SVG_SOURCE = path.join(PUBLIC_DIR, 'brand-source', 'drandee-logo.svg');

const BG_DARK = '#080808';

/**
 * Extract the inner markup from drandee-logo.svg and optionally apply a
 * light-on-dark color scheme so the dark "D" and outer echo stay high-contrast
 * against #080808 backgrounds.
 */
function buildLogoSvg({ size, marginFraction = 0.1, darkBackground = false }) {
  const raw = fs.readFileSync(SVG_SOURCE, 'utf8');

  // Extract content inside <svg ...>...</svg>
  const match = raw.match(/<svg[^>]*>([\s\S]*?)<\/svg>/i);
  if (!match) {
    throw new Error(`Invalid SVG structure in ${SVG_SOURCE}`);
  }
  let inner = match[1];

  if (darkBackground) {
    // Swap monochrome dark strokes/fills to high-contrast light colors on #080808,
    // keeping the signature #00F0FF -> #8A2BE2 gradient untouched.
    inner = inner
      .replace(/stroke="#444"/gi, 'stroke="#A1A1AA"')
      .replace(/fill="#222"/gi, 'fill="#FFFFFF"')
      .replace(/stroke="#111"/gi, 'stroke="#A1A1AA"')
      .replace(/fill="#111"/gi, 'fill="#FFFFFF"');
  }

  // Compute viewBox with padding around the original 0..100 coordinate system
  const contentRatio = Math.max(0.1, 1 - 2 * marginFraction);
  const totalUnits = 100 / contentRatio;
  const padUnits = (totalUnits - 100) / 2;
  const viewBox = `${(-padUnits).toFixed(2)} ${(-padUnits).toFixed(2)} ${totalUnits.toFixed(2)} ${totalUnits.toFixed(2)}`;

  return [
    `<svg viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" fill="none">`,
    inner.trim(),
    '</svg>',
  ].join('\n');
}

/**
 * Build a 1200x630 Open Graph SVG card with all key content inside a safe
 * center zone (well inside 60px margins on all sides).
 */
function buildOgSvg() {
  const raw = fs.readFileSync(SVG_SOURCE, 'utf8');
  const match = raw.match(/<svg[^>]*>([\s\S]*?)<\/svg>/i);
  if (!match) {
    throw new Error(`Invalid SVG structure in ${SVG_SOURCE}`);
  }

  // Light-on-dark logo shapes with unique gradient ID to avoid conflicts
  let logoInner = match[1]
    .replace(/id="drandeeGrad"/g, 'id="ogLogoGrad"')
    .replace(/url\(#drandeeGrad\)/g, 'url(#ogLogoGrad)')
    .replace(/stroke="#444"/gi, 'stroke="#A1A1AA"')
    .replace(/fill="#222"/gi, 'fill="#FFFFFF"')
    .replace(/stroke="#111"/gi, 'stroke="#A1A1AA"')
    .replace(/fill="#111"/gi, 'fill="#FFFFFF"');

  // Strip <defs> from logoInner and merge into root <defs>
  let logoDefs = '';
  logoInner = logoInner.replace(/<defs>([\s\S]*?)<\/defs>/i, (_, d) => {
    logoDefs = d.trim();
    return '';
  });

  // 160x160 logo centered horizontally at x=600 (left=520, top=125)
  const logoSize = 160;
  const logoX = (1200 - logoSize) / 2;
  const logoY = 115;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    ${logoDefs}
    <linearGradient id="ogWordmarkGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#00F0FF" />
      <stop offset="100%" stop-color="#8A2BE2" />
    </linearGradient>
    <radialGradient id="ogGlow" cx="50%" cy="42%" r="55%">
      <stop offset="0%" stop-color="#8A2BE2" stop-opacity="0.16" />
      <stop offset="55%" stop-color="#00F0FF" stop-opacity="0.06" />
      <stop offset="100%" stop-color="#080808" stop-opacity="0" />
    </radialGradient>
  </defs>

  <!-- Solid #080808 background + subtle atmospheric glow -->
  <rect width="1200" height="630" fill="${BG_DARK}" />
  <rect width="1200" height="630" fill="url(#ogGlow)" />

  <!-- Centered Drandee Logo (160x160) -->
  <svg x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" viewBox="0 0 100 100" fill="none">
    ${logoInner.trim()}
  </svg>

  <!-- Wordmark in Drandee style -->
  <text
    x="600"
    y="372"
    text-anchor="middle"
    font-family="Inter, Segoe UI, Arial, Helvetica, sans-serif"
    font-size="82"
    font-weight="800"
    letter-spacing="-2"
    fill="#FFFFFF"
  >Drandee</text>

  <!-- Gradient accent rule -->
  <rect x="520" y="402" width="160" height="5" rx="2.5" fill="url(#ogWordmarkGrad)" />

  <!-- Tagline inside centered safe zone -->
  <text
    x="600"
    y="468"
    text-anchor="middle"
    font-family="Inter, Segoe UI, Arial, Helvetica, sans-serif"
    font-size="32"
    font-weight="500"
    letter-spacing="0.2"
    fill="#E4E4E7"
  >Discover Talent. Not Just Followers.</text>
</svg>`;
}

async function generate() {
  if (!fs.existsSync(SVG_SOURCE)) {
    throw new Error(`Missing SVG source: ${SVG_SOURCE}`);
  }

  console.log(`Using SVG source: ${SVG_SOURCE}`);

  // 1. logo192.png (192x192, transparent, ~10% margin)
  const svg192 = buildLogoSvg({ size: 192, marginFraction: 0.1, darkBackground: false });
  await sharp(Buffer.from(svg192))
    .png({ compressionLevel: 9 })
    .toFile(path.join(PUBLIC_DIR, 'logo192.png'));

  // 2. logo512.png (512x512, transparent, ~10% margin)
  const svg512 = buildLogoSvg({ size: 512, marginFraction: 0.1, darkBackground: false });
  await sharp(Buffer.from(svg512))
    .png({ compressionLevel: 9 })
    .toFile(path.join(PUBLIC_DIR, 'logo512.png'));

  // 3. apple-touch-icon.png (180x180, OPAQUE #080808, ~15% margin)
  const svgApple = buildLogoSvg({ size: 180, marginFraction: 0.15, darkBackground: true });
  await sharp(Buffer.from(svgApple))
    .flatten({ background: BG_DARK })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(path.join(PUBLIC_DIR, 'apple-touch-icon.png'));

  // 4. favicon-32.png (32x32, transparent, tight margin so detail stays crisp)
  const svgFav32 = buildLogoSvg({ size: 32, marginFraction: 0.04, darkBackground: false });
  await sharp(Buffer.from(svgFav32))
    .png({ compressionLevel: 9 })
    .toFile(path.join(PUBLIC_DIR, 'favicon-32.png'));

  // 5. favicon.svg (copy of drandee-logo.svg)
  fs.copyFileSync(SVG_SOURCE, path.join(PUBLIC_DIR, 'favicon.svg'));

  // 6. og-image.png (1200x630, opaque #080808, under 300 KB)
  const svgOg = buildOgSvg();
  await sharp(Buffer.from(svgOg))
    .flatten({ background: BG_DARK })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(path.join(PUBLIC_DIR, 'og-image.png'));

  // Verify dimensions, channels, and byte sizes
  const outputs = [
    'logo192.png',
    'logo512.png',
    'apple-touch-icon.png',
    'favicon-32.png',
    'favicon.svg',
    'og-image.png',
  ];

  console.log('\nGenerated assets:');
  for (const file of outputs) {
    const full = path.join(PUBLIC_DIR, file);
    const stat = fs.statSync(full);
    if (file.endsWith('.png')) {
      const meta = await sharp(full).metadata();
      console.log(
        `  ${file.padEnd(22)} ${meta.width}x${meta.height}  channels=${meta.channels} hasAlpha=${meta.hasAlpha}  ${(stat.size / 1024).toFixed(1)} KB`
      );
    } else {
      console.log(`  ${file.padEnd(22)} SVG       ${(stat.size / 1024).toFixed(1)} KB`);
    }
  }
}

generate().catch((err) => {
  console.error('Asset generation failed:', err);
  process.exit(1);
});
