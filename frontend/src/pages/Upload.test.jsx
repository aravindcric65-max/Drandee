import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Upload from './Upload';
import { UserContext } from '../context/UserContext';
import { MAX_VIDEO_BYTES } from '../utils/uploadClient';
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

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          video: expect.objectContaining({ facingMode: 'environment' }),
          audio: true,
        })
      );
    });
    expect(screen.getByTestId('camera-stage')).toBeInTheDocument();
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
    expect(screen.getByLabelText('Also share to Reels')).toBeChecked();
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
    expect(screen.getByLabelText('Also share to Reels')).not.toBeChecked();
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
    // Landscape video sets "Also share to Reels" OFF by default
    expect(screen.getByLabelText('Also share to Reels')).not.toBeChecked();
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
    // Portrait sets "Also share to Reels" ON by default
    expect(screen.getByLabelText('Also share to Reels')).toBeChecked();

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
    expect(screen.getByRole('button', { name: 'See in feed' })).toBeInTheDocument();
    expect(window.localStorage.getItem(getDraftStorageKey('sticky_chk_v2'))).toBeNull();
  });

  test('orientation routing helper keeps portrait on Reels and excludes square & landscape', () => {
    expect(isReelsEligibleOrientation({ width: 720, height: 1280 })).toBe(true);
    expect(isReelsEligibleOrientation({ aspectRatio: 0.8 })).toBe(true);
    expect(isReelsEligibleOrientation({ width: 1080, height: 1080 })).toBe(false);
    expect(isReelsEligibleOrientation({ width: 1920, height: 1080 })).toBe(false);
    expect(isReelsEligibleOrientation({ width: 720, height: 1280, shareToReels: false })).toBe(false);
  });
});
