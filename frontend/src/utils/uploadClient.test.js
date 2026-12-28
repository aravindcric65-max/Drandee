import {
  CHUNK_RETRY_DELAYS_MS,
  MAX_VIDEO_BYTES,
  computeSampledChecksum,
  uploadChunk,
  uploadVideoFileChunked,
  validateVideoFile,
} from './uploadClient';
import {
  MAX_RESUME_SESSIONS,
  UPLOAD_RESUME_PREFIX,
  loadUploadResume,
  saveUploadResume,
} from './uploadResume';

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

function createFakeLargeFile({
  name = 'clip.mp4',
  type = 'video/mp4',
  size = 12 * 1024 * 1024,
  lastModified = 1700000000000,
  headByte = 0x11,
  tailByte = 0x22,
} = {}) {
  const sliceCalls = [];
  return {
    name,
    type,
    size,
    lastModified,
    sliceCalls,
    slice(start = 0, end = size) {
      const s = Math.max(0, start);
      const e = Math.min(size, end);
      sliceCalls.push([s, e]);
      const bytes = new Uint8Array(Math.max(0, e - s));
      if (bytes.length > 0) {
        if (s === 0) bytes[0] = headByte;
        if (e === size) bytes[bytes.length - 1] = tailByte;
      }
      return {
        size: bytes.length,
        async arrayBuffer() {
          return bytes.buffer;
        },
      };
    },
  };
}

describe('uploadClient & uploadResume', () => {
  test('computeSampledChecksum is stable and samples only first/last 4MB + size', async () => {
    const fileA = createFakeLargeFile({ size: 20 * 1024 * 1024, headByte: 0x1a, tailByte: 0x9b });
    const fileB = createFakeLargeFile({ size: 20 * 1024 * 1024, headByte: 0x1a, tailByte: 0x9b });
    const fileDiffTail = createFakeLargeFile({ size: 20 * 1024 * 1024, headByte: 0x1a, tailByte: 0x9c });

    const hashA1 = await computeSampledChecksum(fileA);
    const hashA2 = await computeSampledChecksum(fileA);
    const hashB = await computeSampledChecksum(fileB);
    const hashDiff = await computeSampledChecksum(fileDiffTail);

    expect(hashA1).toMatch(/^[a-f0-9]{64}$/);
    expect(hashA1).toBe(hashA2);
    expect(hashA1).toBe(hashB);
    expect(hashDiff).not.toBe(hashA1);
    // Only 2 slices (first 4MB and last 4MB) are ever read per file
    expect(fileB.sliceCalls).toEqual([
      [0, 4 * 1024 * 1024],
      [16 * 1024 * 1024, 20 * 1024 * 1024],
    ]);
  });

  test('uploadResume discards keys on sizeBytes mismatch, lastModified mismatch, expiry, and caps at 2 sessions', () => {
    const storage = createMemoryStorage();
    const now = 1000000;

    saveUploadResume(
      {
        publicId: 'pub-1',
        fileName: 'a.mp4',
        sizeBytes: 5000,
        lastModified: 111,
        mimeType: 'video/mp4',
        checksum: 'chk1',
        chunkSize: 1024,
        chunksTotal: 5,
        chunksDone: [0, 1],
        createdAt: now - 300,
        expiresAt: new Date(now + 60000).toISOString(),
      },
      { now: now - 300, storage }
    );

    expect(loadUploadResume({ checksum: 'chk1', sizeBytes: 5000, lastModified: 111, now, storage })).not.toBeNull();
    // Size mismatch discards stored resume key
    expect(loadUploadResume({ checksum: 'chk1', sizeBytes: 9999, lastModified: 111, now, storage })).toBeNull();
    expect(storage.getItem(`${UPLOAD_RESUME_PREFIX}chk1`)).toBeNull();

    saveUploadResume(
      {
        publicId: 'pub-2',
        fileName: 'b.mp4',
        sizeBytes: 6000,
        lastModified: 222,
        mimeType: 'video/mp4',
        checksum: 'chk2',
        chunkSize: 1024,
        chunksTotal: 6,
        chunksDone: [0],
        createdAt: now - 200,
        expiresAt: new Date(now + 60000).toISOString(),
      },
      { now: now - 200, storage }
    );

    // lastModified mismatch discards
    expect(loadUploadResume({ checksum: 'chk2', sizeBytes: 6000, lastModified: 333, now, storage })).toBeNull();

    // Re-add 3 valid sessions to verify max 2 cap keeps newest 2
    for (let i = 1; i <= 3; i += 1) {
      saveUploadResume(
        {
          publicId: `pub-cap-${i}`,
          fileName: `cap${i}.mp4`,
          sizeBytes: 1000 * i,
          lastModified: i,
          mimeType: 'video/mp4',
          checksum: `cap${i}`,
          chunkSize: 512,
          chunksTotal: 2,
          chunksDone: [],
          createdAt: now + i * 10,
          expiresAt: new Date(now + 60000).toISOString(),
        },
        { now: now + i * 10, storage }
      );
    }

    const keys = [];
    for (let i = 0; i < storage.length; i += 1) keys.push(storage.key(i));
    expect(keys.filter((k) => k.startsWith(UPLOAD_RESUME_PREFIX))).toHaveLength(MAX_RESUME_SESSIONS);
    expect(storage.getItem(`${UPLOAD_RESUME_PREFIX}cap1`)).toBeNull();
    expect(storage.getItem(`${UPLOAD_RESUME_PREFIX}cap2`)).not.toBeNull();
    expect(storage.getItem(`${UPLOAD_RESUME_PREFIX}cap3`)).not.toBeNull();

    // Expiry discards
    expect(loadUploadResume({ checksum: 'cap2', sizeBytes: 2000, lastModified: 2, now: now + 120000, storage })).toBeNull();
  });

  test('validateVideoFile enforces 50MB, 90s cap, MIME type, and 25MB mobile-data warning', () => {
    expect(MAX_VIDEO_BYTES).toBe(52428800);
    expect(
      validateVideoFile({ size: MAX_VIDEO_BYTES + 1, type: 'video/mp4' })
    ).toEqual({
      ok: false,
      code: 'FILE_TOO_LARGE',
      error: 'Video too large (max 50MB)',
    });

    expect(
      validateVideoFile({ size: 1024, type: 'image/png' }).ok
    ).toBe(false);

    expect(
      validateVideoFile({ size: 10 * 1024 * 1024, type: 'video/mp4' }, 90001)
    ).toEqual({
      ok: false,
      code: 'DURATION_TOO_LONG',
      error: 'Max 90 seconds',
    });

    const largeMobile = validateVideoFile({ size: 40 * 1024 * 1024, type: 'video/mp4' }, 60000);
    expect(largeMobile).toEqual({
      ok: true,
      warning: '~40MB on mobile data. Continue?',
    });
  });

  test('uploadChunk retries on failure with backoff and succeeds on 2nd attempt', async () => {
    const sleepCalls = [];
    const sleepImpl = jest.fn(async (ms) => {
      sleepCalls.push(ms);
    });
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ error: 'Temporary outage' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, chunksDone: 1, chunksTotal: 3 }),
      });

    const blob = new Uint8Array([1, 2, 3, 4]);
    const resp = await uploadChunk('pub-retry', 0, blob, {
      fetchImpl,
      apiBase: 'https://api.example.com',
      retryDelaysMs: CHUNK_RETRY_DELAYS_MS,
      sleepImpl,
    });

    expect(resp).toEqual({ ok: true, chunksDone: 1, chunksTotal: 3 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleepCalls).toEqual([1000]);
  });

  test('uploadVideoFileChunked emits monotonic progress and trusts server chunksDone on resume', async () => {
    const storage = createMemoryStorage();
    const size = 15 * 1024 * 1024; // 3 x 5MB chunks
    const file = createFakeLargeFile({ size, lastModified: 4242 });
    const checksum = 'fixedchecksum123';

    saveUploadResume(
      {
        publicId: 'pub-resumed',
        fileName: 'clip.mp4',
        sizeBytes: size,
        lastModified: 4242,
        mimeType: 'video/mp4',
        checksum,
        chunkSize: 5 * 1024 * 1024,
        chunksTotal: 3,
        // Deliberately lower local chunksDone=[0] to prove server status (chunksDone: 2) wins
        chunksDone: [0],
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      },
      { now: Date.now(), storage }
    );

    const calledUrls = [];
    const fetchImpl = jest.fn(async (url, opts) => {
      calledUrls.push(`${opts?.method || 'GET'} ${url}`);
      if (url.endsWith('/api/upload/pub-resumed/status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            publicId: 'pub-resumed',
            status: 'open',
            chunksDone: 2,
            chunksTotal: 3,
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          }),
        };
      }
      if (url.includes('/api/upload/pub-resumed/chunk?index=2')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, chunksDone: 3, chunksTotal: 3 }),
        };
      }
      if (url.endsWith('/api/upload/pub-resumed/complete')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ mediaId: 'media-1', videoUrl: 'https://cdn.example.com/v.mp4' }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const percents = [];
    const resumedPercents = [];
    const stages = [];

    const result = await uploadVideoFileChunked({
      file,
      fetchImpl,
      apiBase: 'https://api.example.com',
      storage,
      checksumFn: async () => checksum,
      probeFn: async () => ({
        durationMs: 12000,
        width: 720,
        height: 1280,
        thumbnailDataUrl: 'data:image/jpeg;base64,abc',
      }),
      sleepImpl: async () => {},
      onStageChange: (stage) => stages.push(stage),
      onResumed: (pct) => resumedPercents.push(pct),
      onProgress: (p) => percents.push(p.percent),
    });

    expect(result).toEqual({ mediaId: 'media-1', videoUrl: 'https://cdn.example.com/v.mp4' });
    expect(resumedPercents).toEqual([67]);
    expect(stages).toEqual(['uploading', 'processing', 'done']);
    expect(percents.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < percents.length; i += 1) {
      expect(percents[i]).toBeGreaterThanOrEqual(percents[i - 1]);
    }
    expect(percents[percents.length - 1]).toBe(100);
    // Chunk 0 and 1 were skipped because server returned chunksDone: 2
    expect(calledUrls.some((u) => u.includes('/chunk?index=0'))).toBe(false);
    expect(calledUrls.some((u) => u.includes('/chunk?index=1'))).toBe(false);
    expect(calledUrls.some((u) => u.includes('/chunk?index=2'))).toBe(true);
    // LocalStorage entry cleaned up after completion
    expect(storage.getItem(`${UPLOAD_RESUME_PREFIX}${checksum}`)).toBeNull();
  });
});
