import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Upload, { getDefaultPublishDestination } from './Upload';
import FeedItem from '../components/home/FeedItem';
import { isTheatreEligiblePost } from '../components/home/VideoPost';
import { openPostFromGrid, resolveGridPostTarget } from '../utils/postNavigation';
import PublishToast from '../components/common/PublishToast';
import { PublishToastProvider, publishToast } from '../context/PublishToastContext';
import { UserContext } from '../context/UserContext';
import { mapUploadErrorMessage, MAX_VIDEO_BYTES } from '../utils/uploadClient';
import { getDraftStorageKey } from '../utils/uploadDraft';
import { isReelsEligibleOrientation } from '../utils/feedMediaRatio';

function makeFakeFile({
  name = 'demo.mp4',
  type = 'video/mp4',
  size = 5 * 1024 * 1024,
  lastModified = 1700000001000,
} = {}) {
  const f = new File([new Uint8Array(64)], name, { type, lastModified });
  Object.defineProperty(f, 'size', { configurable: true, value: size });
  f.slice = (start = 0, end = size) => {
    const len = Math.max(0, Math.min(size, end) - Math.max(0, start));
    const bytes = new Uint8Array(Math.min(len, 64));
    return {
      size: len,
      async arrayBuffer() {
        return bytes.buffer;
      },
    };
  };
  return f;
}

const SAMPLE_FRAMES = [
  { index: 0, timeSec: 1, dataUrl: 'data:image/jpeg;base64,frame0' },
  { index: 1, timeSec: 3, dataUrl: 'data:image/jpeg;base64,frame1' },
  { index: 2, timeSec: 5, dataUrl: 'data:image/jpeg;base64,frame2' },
  { index: 3, timeSec: 7, dataUrl: 'data:image/jpeg;base64,frame3' },
  { index: 4, timeSec: 9, dataUrl: 'data:image/jpeg;base64,frame4' },
  { index: 5, timeSec: 11, dataUrl: 'data:image/jpeg;base64,frame5' },
];

function LocationSpy() {
  const loc = useLocation();
  return <div data-testid="location-spy">{loc.pathname}{loc.search}</div>;
}

function setupMockMediaDevices() {
  const stopTrack = jest.fn();
  const mockStream = {
    getTracks: () => [{ stop: stopTrack }],
    getVideoTracks: () => [{ stop: stopTrack, applyConstraints: jest.fn() }],
  };
  const getUserMedia = jest.fn().mockResolvedValue(mockStream);
  Object.defineProperty(global.navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });

  const recorderInstances = [];
  class MockMediaRecorder {
    static isTypeSupported(t) {
      return t === 'video/webm';
    }
    constructor(stream, opts = {}) {
      this.stream = stream;
      this.mimeType = opts.mimeType || 'video/webm';
      this.state = 'inactive';
      recorderInstances.push(this);
    }
    start() {
      this.state = 'recording';
      this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/webm' }) });
    }
    stop() {
      this.state = 'inactive';
      this.onstop?.();
    }
  }
  global.MediaRecorder = MockMediaRecorder;

  return { getUserMedia, recorderInstances, stopTrack };
}

function renderUploadPage(props = {}) {
  return render(
    <MemoryRouter initialEntries={['/upload']}>
      <UserContext.Provider value={{ user: { id: 10, username: 'aarav', ai_tags: ['skate'] }, unreadCount: 0 }}>
        <Routes>
          <Route
            path="/upload"
            element={
              <Upload
                checksumFn={async () => 'checksum_v2_123'}
                probeVideoFn={async () => ({
                  durationMs: 12000,
                  width: 720,
                  height: 1280,
                  thumbnailDataUrl: 'data:image/jpeg;base64,frame0',
                })}
                probePhotoFn={async () => ({
                  width: 1080,
                  height: 1350,
                  dataUrl: 'data:image/jpeg;base64,photodata',
                })}
                extractFramesFn={async () => SAMPLE_FRAMES}
                renderCoverTextFn={async (base, txt) => `${base}|text:${txt}`}
                {...props}
              />
            }
          />
          <Route path="/feed" element={<LocationSpy />} />
        </Routes>
      </UserContext.Provider>
    </MemoryRouter>
  );
}

describe('Upload Page v2 (TikTok-style 2-step Camera -> Details)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setupMockMediaDevices();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('opening /upload requests the back camera immediately', async () => {
    const { getUserMedia } = setupMockMediaDevices();
    renderUploadPage();

    expect(await screen.findByTestId('camera-stage', {}, { timeout: 4000 })).toBeInTheDocument();
    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          video: expect.objectContaining({ facingMode: 'environment' }),
          audio: true,
        })
      );
    });
  });

  test('short tap shows "Hold to record", long-press starts and releases to stop recording -> Details', async () => {
    jest.useFakeTimers();
    setupMockMediaDevices();
    renderUploadPage();

    // Flush camera async mount
    await act(async () => {
      await Promise.resolve();
    });

    const recordBtn = screen.getByTestId('record-button');

    // Short tap (<120ms)
    fireEvent.pointerDown(recordBtn, { clientX: 190, button: 0 });
    act(() => {
      jest.advanceTimersByTime(50);
    });
    fireEvent.pointerUp(recordBtn, { clientX: 190 });
    expect(screen.getByText('Hold to record')).toBeInTheDocument();

    // Long press (>=120ms) starts recording; release stops and opens Details
    fireEvent.pointerDown(recordBtn, { clientX: 190, button: 0 });
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(screen.getByTestId('recording-timer-chip')).toBeInTheDocument();

    fireEvent.pointerUp(recordBtn, { clientX: 190 });

    expect(await screen.findByLabelText('Caption')).toBeInTheDocument();
    expect(screen.getByTestId('publish-dest-reel')).toHaveAttribute('aria-pressed', 'true');
  });

  test('recording auto-stops at 90s', async () => {
    jest.useFakeTimers();
    const { recorderInstances } = setupMockMediaDevices();
    renderUploadPage();

    await act(async () => {
      await Promise.resolve();
    });

    const recordBtn = screen.getByTestId('record-button');
    fireEvent.pointerDown(recordBtn, { clientX: 190, button: 0 });
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(recorderInstances[0].state).toBe('recording');

    await act(async () => {
      jest.advanceTimersByTime(90 * 1000);
      await Promise.resolve();
    });

    expect(recorderInstances[0].state).toBe('inactive');
    expect(await screen.findByLabelText('Caption')).toBeInTheDocument();
  });

  test('gallery tabs filter strictly (Photos never shows videos) and photo opens Details in photo mode', async () => {
    const videoFile = makeFakeFile({ name: 'clip1.mp4', type: 'video/mp4' });
    const photoFile = makeFakeFile({ name: 'snap1.jpg', type: 'image/jpeg', size: 102400 });

    renderUploadPage({
      initialGalleryItems: [
        { id: 'vid-1', kind: 'video', name: 'Skate Clip', durationSec: 14, file: videoFile },
        { id: 'img-1', kind: 'photo', name: 'Sunset Photo', file: photoFile },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
    expect(screen.getByTestId('gallery-item-vid-1')).toBeInTheDocument();
    expect(screen.queryByTestId('gallery-item-img-1')).not.toBeInTheDocument();

    // Switch to Photos tab -> ONLY photo shown, never videos
    fireEvent.click(screen.getByRole('tab', { name: 'Photos' }));
    expect(screen.getByTestId('gallery-item-img-1')).toBeInTheDocument();
    expect(screen.queryByTestId('gallery-item-vid-1')).not.toBeInTheDocument();

    // Switch to All tab -> both shown
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    expect(screen.getByTestId('gallery-item-vid-1')).toBeInTheDocument();
    expect(screen.getByTestId('gallery-item-img-1')).toBeInTheDocument();

    // Pick photo -> goes to Details in photo mode
    fireEvent.click(screen.getByRole('tab', { name: 'Photos' }));
    fireEvent.click(screen.getByTestId('gallery-item-img-1'));

    expect(await screen.findByTestId('details-photo-preview')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Trim start/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('publish-destination-control')).not.toBeInTheDocument();
  });

  test('rejects >50MB and >90s with exact error messages and confirms >25MB mobile data', async () => {
    const probeVideoFn = jest.fn(async () => ({
      durationMs: 91000,
      width: 720,
      height: 1280,
      thumbnailDataUrl: 'data:image/jpeg;base64,frame0',
    }));

    renderUploadPage({ probeVideoFn });
    fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
    const fileInput = screen.getByTestId('gallery-file-input');

    // >50MB
    fireEvent.change(fileInput, {
      target: { files: [makeFakeFile({ size: MAX_VIDEO_BYTES + 1 })] },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Video too large (max 50MB)');

    // >90s
    fireEvent.change(fileInput, {
      target: { files: [makeFakeFile({ size: 10 * 1024 * 1024 })] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Max 90 seconds');

    // >25MB valid duration confirms before Details
    probeVideoFn.mockResolvedValueOnce({
      durationMs: 12000,
      width: 1920,
      height: 1080,
      thumbnailDataUrl: 'data:image/jpeg;base64,frame0',
    });
    fireEvent.change(fileInput, {
      target: { files: [makeFakeFile({ size: 40 * 1024 * 1024 })] },
    });
    expect(screen.getByText('~40MB on mobile data. Continue?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByLabelText('Caption')).toBeInTheDocument();
    // Landscape video selects Long-form / Theatre by default (not Reels)
    expect(screen.getByTestId('publish-dest-long_form')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('publish-dest-reel')).toHaveAttribute('aria-pressed', 'false');

    // User can still choose Reels manually -> non-blocking landscape warning appears
    fireEvent.click(screen.getByTestId('publish-dest-reel'));
    expect(screen.getByTestId('publish-dest-reel')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('reels-landscape-warning')).toHaveTextContent(
      'This is landscape. It will still post, but Reels is portrait.'
    );
    expect(screen.getByRole('button', { name: 'Post' })).not.toBeDisabled();
  });

  test('publish shows progress inside sticky bar, keeps draft on failure with Retry, and posts cleanly on retry', async () => {
    let failCompleteOnce = true;
    let releaseUpload = null;
    const checksumFn = async () => 'sticky_chk_v2';

    const fetchImpl = jest.fn((url) => {
      if (url.endsWith('/api/niches/scores')) {
        return Promise.resolve({ ok: true, json: async () => ({ niches: [] }) });
      }
      if (url.endsWith('/api/upload/init')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            publicId: 'pub-v2-1',
            chunkSize: 5 * 1024 * 1024,
            chunksTotal: 1,
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          }),
        });
      }
      if (url.endsWith('/api/upload/pub-v2-1/status')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            publicId: 'pub-v2-1',
            status: 'open',
            chunksDone: failCompleteOnce ? 1 : 0,
            chunksTotal: 1,
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          }),
        });
      }
      if (url.includes('/api/upload/pub-v2-1/chunk')) {
        return new Promise((resolve) => {
          releaseUpload = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true, chunksDone: 1 }) });
        });
      }
      if (url.endsWith('/api/upload/pub-v2-1/complete')) {
        if (failCompleteOnce) {
          failCompleteOnce = false;
          return Promise.resolve({
            ok: false,
            status: 502,
            json: async () => ({ code: 'STORAGE_UPLOAD_FAILED', reason: 'PERMISSION_DENIED', error: 'Storage failed' }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            mediaId: 'media-v2-1',
            videoUrl: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/videos/u/v.mp4',
            thumbnailUrl: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/thumbs/u/v.jpg',
          }),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    });

    const createPostFn = jest.fn(async (payload) => ({ id: 801, ...payload }));
    const videoFile = makeFakeFile({ name: 'portrait.mp4', type: 'video/mp4' });

    renderUploadPage({
      checksumFn,
      createPostFn,
      initialGalleryItems: [{ id: 'v1', kind: 'video', name: 'Portrait', durationSec: 12, file: videoFile }],
      uploadHookOptions: {
        fetchImpl,
        apiBase: 'https://api.example.com',
        retryDelaysMs: [],
        sleepImpl: async () => {},
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
    fireEvent.click(screen.getByTestId('gallery-item-v1'));

    const captionBox = await screen.findByLabelText('Caption');
    fireEvent.change(captionBox, { target: { value: 'Camera first!' } });
    // Portrait <= 90s selects Reels by default
    expect(screen.getByTestId('publish-dest-reel')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));

    // Progress bar renders INSIDE the sticky bottom bar
    const stickyBar = screen.getByTestId('details-sticky-bar');
    await waitFor(() => {
      expect(releaseUpload).not.toBeNull();
    });
    const progressBar = screen.getByRole('progressbar');
    expect(stickyBar).toContainElement(progressBar);

    // Finish chunk -> /complete returns 502 PERMISSION_DENIED -> draft preserved, Retry inside sticky bar
    await act(async () => {
      releaseUpload();
    });
    const retryBtn = await screen.findByRole('button', { name: 'Retry' });
    expect(stickyBar).toContainElement(retryBtn);
    expect(window.localStorage.getItem(getDraftStorageKey('sticky_chk_v2'))).not.toBeNull();

    // Retry -> completes and renders Posted screen
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(releaseUpload).not.toBeNull();
    });
    await act(async () => {
      releaseUpload();
    });

    expect(await screen.findByText('Posted')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'See in reels' })).toBeInTheDocument();
    expect(window.localStorage.getItem(getDraftStorageKey('sticky_chk_v2'))).toBeNull();
  });

  test('orientation & destination routing trusts user-chosen content_type and uses duration/ratio as hints only', () => {
    expect(getDefaultPublishDestination({ width: 720, height: 1280, durationMs: 20000 })).toBe('reel');
    expect(getDefaultPublishDestination({ width: 1920, height: 1080, durationMs: 180000 })).toBe('long_form');
    expect(getDefaultPublishDestination({ width: 1080, height: 1080, durationMs: 30000 })).toBe('home');
    expect(getDefaultPublishDestination({ width: 720, height: 1280, durationMs: 120000 })).toBe('home');

    // User-chosen content_type='reel' ALWAYS wins (vertical 3-min OR landscape!)
    expect(isReelsEligibleOrientation({ width: 720, height: 1280, duration: 180, content_type: 'reel' })).toBe(true);
    expect(isReelsEligibleOrientation({ width: 1920, height: 1080, duration: 20, content_type: 'reel' })).toBe(true);
    expect(isReelsEligibleOrientation({ width: 720, height: 1280, duration: 20 })).toBe(true);
    expect(isReelsEligibleOrientation({ aspectRatio: 0.8, duration: 45 })).toBe(true);
    expect(isReelsEligibleOrientation({ width: 1080, height: 1080 })).toBe(false);
    expect(isReelsEligibleOrientation({ width: 1920, height: 1080 })).toBe(false);
    expect(isReelsEligibleOrientation({ width: 720, height: 1280, shareToReels: false })).toBe(false);
    expect(isReelsEligibleOrientation({ width: 720, height: 1280, content_type: 'long_form' })).toBe(false);

    // Explicit content_type wins over ratio/duration in Theatre eligibility and grid routing
    expect(isTheatreEligiblePost({ content_type: 'long_form', width: 720, height: 1280 })).toBe(true);
    expect(isTheatreEligiblePost({ content_type: 'long_form', width: 1920, height: 1080, duration: 20 })).toBe(true);
    expect(isTheatreEligiblePost({ content_type: 'reel', width: 1920, height: 1080 })).toBe(false);
    expect(resolveGridPostTarget({ id: 501, content_type: 'long_form', width: 720, height: 1280, videoUrl: 'https://x.mp4' })).toEqual({
      kind: 'theatre',
      path: '/theatre?post=501',
    });
    expect(resolveGridPostTarget({ id: 502, content_type: 'reel', width: 720, height: 1280, duration: 180, videoUrl: 'https://x.mp4' })).toEqual({
      kind: 'reels',
      path: '/reels?post=502',
    });

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const nav = jest.fn();
    openPostFromGrid(
      { id: 503, content_type: 'reel', width: 1920, height: 1080, videoUrl: 'https://x.mp4' },
      { navigate: nav }
    );
    expect(nav).toHaveBeenCalledWith('/reels?post=503', expect.any(Object));
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  test('maps backend storage errors cleanly and surfaces 503 STORAGE_NOT_READY on upload failure', async () => {
    expect(mapUploadErrorMessage({ reason: 'STORAGE_NOT_READY', status: 503 })).toBe(
      'Uploads are temporarily unavailable.'
    );
    expect(mapUploadErrorMessage({ reason: 'PERMISSION_DENIED', status: 502 })).toBe(
      'Server storage permission error. Contact support.'
    );
    expect(mapUploadErrorMessage({ code: 'FILE_TOO_LARGE', status: 413 })).toBe(
      'This video is too large (max 50MB).'
    );

    const fetchImpl = jest.fn((url) => {
      if (url.endsWith('/api/niches/scores')) {
        return Promise.resolve({ ok: true, json: async () => ({ niches: [] }) });
      }
      if (url.endsWith('/api/upload/init')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ publicId: 'pub-503', chunkSize: 5 * 1024 * 1024, chunksTotal: 1, expiresAt: new Date(Date.now() + 60000).toISOString() }),
        });
      }
      if (url.includes('/api/upload/pub-503/chunk')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, chunksDone: 1 }) });
      }
      if (url.endsWith('/api/upload/pub-503/complete')) {
        return Promise.resolve({
          ok: false,
          status: 503,
          json: async () => ({ code: 'STORAGE_NOT_READY', reason: 'STORAGE_NOT_READY', error: 'raw detail' }),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    });

    const videoFile = makeFakeFile({ name: 'test503.mp4', type: 'video/mp4' });
    renderUploadPage({
      initialGalleryItems: [{ id: 'v503', kind: 'video', name: 'Clip 503', durationSec: 10, file: videoFile }],
      uploadHookOptions: { fetchImpl, apiBase: 'https://api.example.com', retryDelaysMs: [], sleepImpl: async () => {} },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
    fireEvent.click(screen.getByTestId('gallery-item-v503'));
    fireEvent.click(await screen.findByRole('button', { name: 'Post' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Uploads are temporarily unavailable.');
  });

  test('GallerySheet shows permission denied banner, validates >4 photos, and supports multi-photo upload', async () => {
    const queryMock = jest.fn().mockResolvedValue({ state: 'denied' });
    Object.defineProperty(global.navigator, 'permissions', {
      configurable: true,
      value: { query: queryMock },
    });

    const createPostFn = jest.fn(async (payload) => ({ id: 902, ...payload }));
    renderUploadPage({ createPostFn });

    fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
    expect(await screen.findByTestId('gallery-permission-banner')).toHaveTextContent(
      'Allow photo access in your browser settings to pick files.'
    );

    const fileInput = screen.getByTestId('gallery-file-input');
    const fivePhotos = Array.from({ length: 5 }, (_, idx) =>
      makeFakeFile({ name: `pic-${idx}.jpg`, type: 'image/jpeg', size: 120000 })
    );
    fireEvent.change(fileInput, { target: { files: fivePhotos } });

    expect(await screen.findByTestId('gallery-inline-error')).toHaveTextContent('Select up to 4 photos');
    expect(await screen.findByTestId('details-photo-preview')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => {
      expect(createPostFn).toHaveBeenCalledWith(
        expect.objectContaining({
          post_type: 'photo',
          imageDataUrls: expect.arrayContaining([expect.any(String)]),
        })
      );
    });
    expect(createPostFn.mock.calls[0][0].imageDataUrls.length).toBe(4);
  });

  test('Details sends normalized caption, merged #tags, AI suggest tags, and PostSettingsSheet values', async () => {
    const createPostFn = jest.fn(async (payload) => ({ id: 905, ...payload }));
    const fetchImpl = jest.fn((url) => {
      if (url.endsWith('/api/ai-caption/generate')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ success: true, caption: 'AI cap', hashtags: ['#Cinema', 'nightlife'] }),
        });
      }
      if (url.endsWith('/api/niches/scores')) {
        return Promise.resolve({ ok: true, json: async () => ({ niches: [] }) });
      }
      if (url.endsWith('/api/upload/init')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            dedupe: true,
            mediaId: 'med-dedupe-1',
            videoUrl: 'https://mockproj.supabase.co/storage/v1/object/public/drandee-media/videos/u/a.mp4',
            thumbnailUrl: 'https://mockproj.supabase.co/storage/v1/object/public/drandee-media/thumbs/u/a.jpg',
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    const origFetch = window.fetch;
    window.fetch = fetchImpl;
    try {
      const videoFile = makeFakeFile({ name: 'settings-clip.mp4', type: 'video/mp4' });
      renderUploadPage({
        createPostFn,
        initialGalleryItems: [{ id: 'v-set', kind: 'video', name: 'Set Clip', durationSec: 12, file: videoFile }],
        uploadHookOptions: { fetchImpl, apiBase: 'https://api.example.com', retryDelaysMs: [], sleepImpl: async () => {} },
      });

      fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
      fireEvent.click(screen.getByTestId('gallery-item-v-set'));

      const captionBox = await screen.findByLabelText('Caption');
      fireEvent.change(captionBox, { target: { value: 'Night walk #Mumbai #Cinema ' } });

      fireEvent.click(screen.getByRole('button', { name: 'AI suggest tags' }));
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '#nightlife' })).toHaveAttribute('aria-pressed', 'true');
      });

      // Open Instagram-style Post Settings sheet
      fireEvent.click(screen.getByTestId('open-post-settings'));
      expect(await screen.findByTestId('post-settings-sheet')).toBeInTheDocument();
      expect(screen.getByText('WHO CAN SEE')).toBeInTheDocument();
      expect(screen.getByText('INTERACTIONS')).toBeInTheDocument();
      expect(screen.getByText('DETAILS')).toBeInTheDocument();
      expect(screen.getByText('ADVANCED')).toBeInTheDocument();

      fireEvent.click(screen.getByLabelText('Private'));
      fireEvent.click(screen.getByLabelText('Hide like count'));
      fireEvent.click(screen.getByLabelText('Also add to Portfolio'));
      fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Marine Drive' } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));

      fireEvent.click(screen.getByRole('button', { name: 'Post' }));
      await waitFor(() => {
        expect(createPostFn).toHaveBeenCalledWith(
          expect.objectContaining({
            post_type: 'video',
            caption: 'Night walk #Mumbai #Cinema',
            tags: ['cinema', 'nightlife', 'mumbai'],
            visibility: 'private',
            hide_like_count: true,
            portfolio: true,
            location: 'Marine Drive',
          })
        );
      });
    } finally {
      window.fetch = origFetch;
    }
  });

  test('FeedItem shows Processing… badge while processing and Failed + Retry only for owner', () => {
    const onRetryPublish = jest.fn();
    const basePost = {
      id: 777,
      type: 'image',
      content_type: 'image',
      creatorId: 10,
      creator: { id: 10, username: 'aarav', displayName: 'Aarav' },
      content: { imageUrl: 'https://example.com/a.jpg', thumbnailUrl: 'https://example.com/a.jpg', caption: 'Hi' },
      stats: { respects: 1, comments: 0, shares: 0, saves: 0, views: 1 },
      privacy: {},
      status: 'processing',
    };

    const { rerender } = render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 10 } }}>
          <FeedItem post={basePost} index={0} onRetryPublish={onRetryPublish} />
        </UserContext.Provider>
      </MemoryRouter>
    );
    expect(screen.getByTestId('post-processing-badge-777')).toHaveTextContent('Processing…');

    rerender(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 10 } }}>
          <FeedItem post={{ ...basePost, status: 'failed' }} index={0} onRetryPublish={onRetryPublish} />
        </UserContext.Provider>
      </MemoryRouter>
    );
    const retryBtn = screen.getByRole('button', { name: 'Retry' });
    fireEvent.click(retryBtn);
    expect(onRetryPublish).toHaveBeenCalledWith(777);

    // Non-owner never sees Failed badge or Retry button
    rerender(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 999 } }}>
          <FeedItem post={{ ...basePost, status: 'failed' }} index={0} onRetryPublish={onRetryPublish} />
        </UserContext.Provider>
      </MemoryRouter>
    );
    expect(screen.queryByTestId('post-failed-badge-777')).not.toBeInTheDocument();
  });

  test('Details enables body scroll, caches 6 cover frames, and 30s processing timeout shows Retry for owner', async () => {
    jest.useFakeTimers();
    const extractFramesFn = jest.fn().mockResolvedValue(SAMPLE_FRAMES);
    const videoFile = makeFakeFile({ name: 'scroll-check.mp4', type: 'video/mp4' });
    const createPostFn = jest.fn(async () => ({ id: 888, status: 'processing', creatorId: 10 }));

    const origFetch = window.fetch;
    window.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/posts/888')) {
        return { ok: true, status: 200, json: async () => ({ success: true, post: { id: 888, status: 'processing', creatorId: 10 } }) };
      }
      if (String(url).endsWith('/api/upload/init')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            dedupe: true,
            mediaId: 'm888',
            videoUrl: 'https://cdn.example.com/v888.mp4',
            thumbnailUrl: 'https://cdn.example.com/t888.jpg',
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ niches: [] }) };
    });

    try {
      renderUploadPage({
        extractFramesFn,
        createPostFn,
        initialGalleryItems: [{ id: 'v888', kind: 'video', name: 'Clip 888', durationSec: 12, file: videoFile }],
        uploadHookOptions: { fetchImpl: window.fetch, apiBase: 'https://api.example.com', retryDelaysMs: [], sleepImpl: async () => {} },
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(document.body.classList.contains('upload-camera-locked')).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
      fireEvent.click(screen.getByTestId('gallery-item-v888'));
      expect(await screen.findByLabelText('Caption')).toBeInTheDocument();
      expect(document.body.classList.contains('upload-scroll-enabled')).toBe(true);
      expect(extractFramesFn).toHaveBeenCalledTimes(1);

      // Opening settings locks body scroll while modal is open
      fireEvent.click(screen.getByTestId('open-post-settings'));
      await waitFor(() => {
        expect(document.body.classList.contains('upload-camera-locked')).toBe(true);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => {
        expect(document.body.classList.contains('upload-scroll-enabled')).toBe(true);
      });

      fireEvent.click(screen.getByRole('button', { name: 'Post' }));
      expect(await screen.findByText('Processing…')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Go home' })).toBeInTheDocument();

      await act(async () => {
        jest.advanceTimersByTime(30000);
        await Promise.resolve();
      });

      expect(await screen.findByText("Still processing — we'll notify you when it's live")).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    } finally {
      window.fetch = origFetch;
      jest.useRealTimers();
    }
  });

  test('PublishToast displays success/error states, dispatches notification event, and auto-dismisses at 4s', () => {
    jest.useFakeTimers();
    const notifEvents = [];
    const listener = (e) => notifEvents.push(e.detail);
    window.addEventListener('publish_notification', listener);
    try {
      render(
        <MemoryRouter>
          <PublishToastProvider>
            <PublishToast />
          </PublishToastProvider>
        </MemoryRouter>
      );

      act(() => {
        publishToast.show({ type: 'success', title: 'Posted · Your video is live', postId: 501 });
      });
      expect(screen.getByTestId('publish-toast-success')).toHaveTextContent('Posted · Your video is live');
      expect(screen.getByRole('button', { name: 'View' })).toBeInTheDocument();
      expect(notifEvents).toHaveLength(1);

      act(() => {
        jest.advanceTimersByTime(4000);
      });
      expect(screen.queryByTestId('publish-toast-success')).not.toBeInTheDocument();

      const retrySpy = jest.fn();
      act(() => {
        publishToast.show({ type: 'error', title: "Couldn't publish. Tap to retry.", action: { onClick: retrySpy } });
      });
      const errToast = screen.getByTestId('publish-toast-error');
      expect(errToast).toHaveTextContent("Couldn't publish. Tap to retry.");
      fireEvent.click(errToast);
      expect(retrySpy).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('publish_notification', listener);
      jest.useRealTimers();
    }
  });

  test('CameraStage 4 mode tabs, swipe cycling, persistence, gallery tab default, and long-form uncapped recording', async () => {
    jest.useFakeTimers();
    const vibrateMock = jest.fn();
    Object.defineProperty(global.navigator, 'vibrate', { configurable: true, value: vibrateMock });
    const { recorderInstances } = setupMockMediaDevices();
    const videoFile = makeFakeFile({ name: 'clip1.mp4', type: 'video/mp4' });
    const photoFile = makeFakeFile({ name: 'snap1.jpg', type: 'image/jpeg', size: 102400 });

    renderUploadPage({
      initialGalleryItems: [
        { id: 'vid-1', kind: 'video', name: 'Skate Clip', durationSec: 14, file: videoFile },
        { id: 'img-1', kind: 'photo', name: 'Sunset Photo', file: photoFile },
      ],
    });

    await act(async () => {
      await Promise.resolve();
    });

    // Default active tab is Reels with 'Hold for reel' label
    expect(screen.getByTestId('camera-mode-reel')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('camera-record-label')).toHaveTextContent('Hold for reel');

    // Swipe left on bottom bar -> cycles Reels -> Long-form -> Photo -> Text -> Reels
    const bottomBar = screen.getByTestId('camera-bottom-bar');
    fireEvent.touchStart(bottomBar, { touches: [{ clientX: 260 }] });
    fireEvent.touchEnd(bottomBar, { changedTouches: [{ clientX: 180 }] });

    expect(screen.getByTestId('camera-mode-long_form')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('camera-mode-toast')).toHaveTextContent('Long-form');
    expect(screen.getByTestId('camera-record-label')).toHaveTextContent('Hold to record');
    expect(window.localStorage.getItem('drandee_upload_camera_mode')).toBe('long_form');
    expect(vibrateMock).toHaveBeenCalledWith(10);

    // Swipe left again -> Photo (hides record label & defaults Gallery to Photos tab)
    fireEvent.touchStart(bottomBar, { touches: [{ clientX: 260 }] });
    fireEvent.touchEnd(bottomBar, { changedTouches: [{ clientX: 180 }] });
    expect(screen.getByTestId('camera-mode-photo')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('camera-record-label')).toHaveClass('camera-stage__record-label--hidden');

    fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
    expect(screen.getByRole('tab', { name: 'Photos' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('gallery-item-img-1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close gallery' }));

    // Swipe left -> Text, then wrap -> Reels, then switch to Long-form tab for uncapped recording (>90s)
    fireEvent.touchStart(bottomBar, { touches: [{ clientX: 260 }] });
    fireEvent.touchEnd(bottomBar, { changedTouches: [{ clientX: 180 }] });
    expect(screen.getByTestId('camera-mode-text')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('camera-mode-long_form'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const recordBtn = screen.getByTestId('record-button');
    fireEvent.pointerDown(recordBtn, { clientX: 190, button: 0 });
    act(() => {
      jest.advanceTimersByTime(150);
    });
    const activeRecorder = recorderInstances[recorderInstances.length - 1];
    expect(activeRecorder.state).toBe('recording');

    // Beyond 90s does NOT auto-stop in Long-form mode
    act(() => {
      jest.advanceTimersByTime(95 * 1000);
    });
    expect(activeRecorder.state).toBe('recording');

    fireEvent.pointerUp(recordBtn, { clientX: 190 });
    expect(await screen.findByLabelText('Caption')).toBeInTheDocument();
    expect(screen.getByTestId('publish-dest-long_form')).toHaveAttribute('aria-pressed', 'true');
  });
});
