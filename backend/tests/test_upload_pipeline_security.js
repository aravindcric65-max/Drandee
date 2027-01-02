'use strict';

/**
 * D4 Media Upload Pipeline, Polyglot/SVG Rejection, EXIF Stripping & Download Isolation Tests
 */

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

function buildMinimalPng({ width = 10, height = 10, extraText = null } = {}) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.alloc(13, 0);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // RGB
  const mkChunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    return Buffer.concat([len, Buffer.from(type, 'ascii'), data, Buffer.alloc(4, 0)]);
  };
  const chunks = [sig, mkChunk('IHDR', ihdrData)];
  if (extraText) {
    chunks.push(mkChunk('tEXt', Buffer.from(`Software\0${extraText}`, 'ascii')));
  }
  chunks.push(mkChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

function buildMinimalJpegWithExif() {
  const soi = Buffer.from([0xff, 0xd8]);
  // APP1 EXIF segment containing fake GPS secret marker
  const exifPayload = Buffer.from('Exif\0\0SECRET_GPS_LAT_LON', 'ascii');
  const app1Len = Buffer.alloc(2);
  app1Len.writeUInt16BE(exifPayload.length + 2, 0);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), app1Len, exifPayload]);
  // SOF0 16x16
  const sof0 = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00]);
  // SOS + EOI
  const tail = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0xff, 0xd9]);
  return Buffer.concat([soi, app1, sof0, tail]);
}

(async () => {
  const { verifyImageBuffer, verifyVideoFileMagic } = require('../utils/magicBytes');

  // 1. SVG explicitly blocked by MIME and content
  const svgRes = verifyImageBuffer(Buffer.from('<svg onload="alert(1)"></svg>'), 'image/svg+xml');
  assert.strictEqual(svgRes.ok, false);
  assert.strictEqual(svgRes.reason, 'SVG_FORBIDDEN');

  const disguisedSvg = verifyImageBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'image/png');
  assert.strictEqual(disguisedSvg.ok, false);

  // 2. Polyglot JPEG+HTML blocked
  const polyJpeg = Buffer.concat([buildMinimalJpegWithExif(), Buffer.from('<html><script>alert(1)</script></html>')]);
  const polyRes = verifyImageBuffer(polyJpeg, 'image/jpeg');
  assert.strictEqual(polyRes.ok, false);
  assert.strictEqual(polyRes.reason, 'POLYGLOT_DETECTED');

  // 3. Oversized dimensions (> 8192) blocked
  const giantPng = buildMinimalPng({ width: 12000, height: 100 });
  const dimRes = verifyImageBuffer(giantPng, 'image/png');
  assert.strictEqual(dimRes.ok, false);
  assert.strictEqual(dimRes.reason, 'INVALID_DIMENSIONS');

  // 4. EXIF / PNG tEXt metadata stripped cleanly
  const jpgWithExif = buildMinimalJpegWithExif();
  assert(jpgWithExif.includes(Buffer.from('SECRET_GPS_LAT_LON')));
  const cleanJpgRes = verifyImageBuffer(jpgWithExif, 'image/jpeg', { stripExif: true });
  assert.strictEqual(cleanJpgRes.ok, true);
  assert.strictEqual(cleanJpgRes.width, 16);
  assert.strictEqual(cleanJpgRes.height, 16);
  assert(!cleanJpgRes.cleanBuffer.includes(Buffer.from('SECRET_GPS_LAT_LON')), 'EXIF APP1 must be stripped');

  const pngWithMeta = buildMinimalPng({ width: 64, height: 64, extraText: 'CameraSerialNumber999' });
  const cleanPngRes = verifyImageBuffer(pngWithMeta, 'image/png', { stripExif: true });
  assert.strictEqual(cleanPngRes.ok, true);
  assert(!cleanPngRes.cleanBuffer.includes(Buffer.from('CameraSerialNumber999')), 'PNG text metadata must be stripped');

  // 5. Video polyglot tail rejected
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'drandee-d4-'));
  try {
    const polyMp4Path = path.join(tmpDir, 'poly.mp4');
    const mp4Hdr = Buffer.alloc(32, 0);
    mp4Hdr.writeUInt32BE(24, 0);
    mp4Hdr.write('ftypisom', 4, 'ascii');
    await fs.promises.writeFile(polyMp4Path, Buffer.concat([mp4Hdr, Buffer.alloc(64, 0), Buffer.from('<script>evil()</script>')]));
    const vPoly = await verifyVideoFileMagic(polyMp4Path, 'video/mp4');
    assert.strictEqual(vPoly.ok, false);
    assert.strictEqual(vPoly.reason, 'POLYGLOT_DETECTED');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  // 6. Verify no hardcoded "default-secret" remains in exports.js & static isolation headers on /uploads
  const exportsSrc = await fs.promises.readFile(path.resolve(__dirname, '../routes/exports.js'), 'utf8');
  assert(!exportsSrc.includes('default-secret'), 'Hardcoded default-secret fallback must be removed from exports.js');

  const uploadsDir = path.resolve(__dirname, '../uploads');
  await fs.promises.mkdir(uploadsDir, { recursive: true });
  const probeSvg = path.join(uploadsDir, 'd4-test-xss.svg');
  const probeTxt = path.join(uploadsDir, 'd4-test-file.txt');
  await fs.promises.writeFile(probeSvg, '<svg onload="alert(1)"/>');
  await fs.promises.writeFile(probeTxt, 'hello download');

  try {
    const app = require('../app');
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const port = server.address().port;
      const get = (p) => new Promise((resolve, reject) => {
        http.get({ hostname: '127.0.0.1', port, path: p }, (res) => {
          res.resume();
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
        }).on('error', reject);
      });
      const rSvg = await get('/uploads/d4-test-xss.svg');
      assert.strictEqual(rSvg.status, 404, '/uploads/*.svg must return 404');
      const rTxt = await get('/uploads/d4-test-file.txt');
      assert.strictEqual(rTxt.status, 200);
      assert.strictEqual(rTxt.headers['x-content-type-options'], 'nosniff');
      assert(String(rTxt.headers['content-disposition'] || '').includes('attachment'), '/uploads downloads must send attachment disposition');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.promises.unlink(probeSvg).catch(() => {});
    await fs.promises.unlink(probeTxt).catch(() => {});
  }

  console.log('ALL D4 UPLOAD PIPELINE, POLYGLOT/SVG & EXIF STRIPPING TESTS PASSED ✅');
  process.exit(0);
})().catch((err) => {
  console.error('D4 UPLOAD SECURITY TEST FAILED:', err);
  process.exit(1);
});
