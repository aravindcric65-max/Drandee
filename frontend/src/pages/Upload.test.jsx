import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Upload from './Upload';
import Navbar from '../components/Navbar';
import { UserContext } from '../context/UserContext';
import { MAX_VIDEO_BYTES } from '../utils/uploadClient';
import { saveUploadResume, UPLOAD_RESUME_PREFIX } from '../utils/uploadResume';
import { getDraftStorageKey } from '../utils/uploadDraft';

jest.mock('../hooks/useMediaQuery', () => ({
  useMediaQuery: jest.fn(() => false),
}));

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
  return (
    <div data-testid="location-spy">
      {loc.pathname}
      {loc.search}
      {loc.state?.theatrePost ? `|theatre:${loc.state.theatrePost.id}` : ''}
    </div>
  );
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
                checksumFn={async () => 'checksum_abc123'}
                probeVideoFn={async () => ({
                  durationMs: 12000,
                  width: 720,
                  height: 1280,
                  thumbnailDataUrl: 'data:image/jpeg;base64,frame0',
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

describe('Upload Page (Phase 1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.restoreAllMocks();
  });

  test('rejects >50MB and >90s with exact error messages', async () => {
    const probeVideoFn = jest.fn(async () => ({
      durationMs: 91000,
      width: 720,
      height: 1280,
      thumbnailDataUrl: 'data:image/jpeg;base64,frame0',
    }));
    renderUploadPage({ probeVideoFn });

    const input = screen.getByTestId('choose-video-input');

    // >50MB
    const tooBigFile = makeFakeFile({ size: MAX_VIDEO_BYTES + 1 });
    fireEvent.change(input, { target: { files: [tooBigFile] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Video too large (max 50MB)');

    // >90s
    const tooLongFile = makeFakeFile({ size: 10 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [tooLongFile] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Max 90 seconds');
  });

  test('>25MB shows mobile-data confirmation and proceeds on Continue', async () => {
    renderUploadPage();
    const input = screen.getByTestId('choose-video-input');
    const largeMobileFile = makeFakeFile({ size: 40 * 1024 * 1024 });

    fireEvent.change(input, { target: { files: [largeMobileFile] } });
    expect(screen.getByRole('alert')).toHaveTextContent('~40MB on mobile data. Continue?');

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByLabelText('Caption')).toBeInTheDocument();
  });

  test('thumbnail frame selection and optional cover text update the preview', async () => {
    renderUploadPage();
    const input = screen.getByTestId('choose-video-input');
    fireEvent.change(input, { target: { files: [makeFakeFile()] } });

    const preview = await screen.findByLabelText('Selected video preview');
    expect(preview).toHaveAttribute('poster', 'data:image/jpeg;base64,frame0');

    fireEvent.click(screen.getByRole('button', { name: 'Select cover frame 4' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Selected video preview')).toHaveAttribute(
        'poster',
        'data:image/jpeg;base64,frame3'
      );
    });

    fireEvent.change(screen.getByLabelText('Cover text (optional)'), {
      target: { value: 'Big Flip' },
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Selected video preview')).toHaveAttribute(
        'poster',
        'data:image/jpeg;base64,frame3|text:Big Flip'
      );
    });
  });

  test('auto-saves draft every 10s and restores draft on return with toast', async () => {
    jest.useFakeTimers();
    const checksumFn = async () => 'draft_chk_1';
    const { unmount } = renderUploadPage({ checksumFn });

    fireEvent.change(screen.getByTestId('choose-video-input'), {
      target: { files: [makeFakeFile()] },
    });

    const captionInput = await screen.findByLabelText('Caption');
    fireEvent.change(captionInput, { target: { value: 'My saved skate line' } });
    fireEvent.click(screen.getByRole('button', { name: 'Select cover frame 3' }));
    fireEvent.click(screen.getByLabelText('Friends'));

    // Trigger 10s auto-save interval
    act(() => {
      jest.advanceTimersByTime(10000);
    });

    const storedRaw = window.localStorage.getItem(getDraftStorageKey('draft_chk_1'));
    expect(storedRaw).not.toBeNull();
    expect(JSON.parse(storedRaw)).toMatchObject({
      caption: 'My saved skate line',
      visibility: 'friends',
      selectedFrameIndex: 2,
    });

    unmount();
    jest.useRealTimers();

    // Return and re-select matching file -> restores draft + displays toast
    renderUploadPage({ checksumFn });
    fireEvent.change(screen.getByTestId('choose-video-input'), {
      target: { files: [makeFakeFile()] },
    });

    expect(await screen.findByText('Draft restored')).toBeInTheDocument();
    expect(screen.getByLabelText('Caption')).toHaveValue('My saved skate line');
    expect(screen.getByLabelText('Friends')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Select cover frame 3' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  test('publish failure keeps draft and shows Retry, then retry succeeds to live screen', async () => {
    let failCompleteOnce = true;
    let capturedCompleteBody = null;
    const checksumFn = async () => 'pub_chk_fail_then_ok';

    const fetchImpl = jest.fn(async (url, opts) => {
      if (url.endsWith('/api/niches/scores')) {
        return { ok: true, json: async () => ({ niches: [] }) };
      }
      if (url.endsWith('/api/upload/init')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            publicId: 'pub-sess-1',
            chunkSize: 5 * 1024 * 1024,
            chunksTotal: 1,
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          }),
        };
      }
      if (url.endsWith('/api/upload/pub-sess-1/status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            publicId: 'pub-sess-1',
            status: 'open',
            chunksDone: failCompleteOnce ? 1 : 0,
            chunksTotal: 1,
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          }),
        };
      }
      if (url.includes('/api/upload/pub-sess-1/chunk')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, chunksDone: 1, chunksTotal: 1 }) };
      }
      if (url.endsWith('/api/upload/pub-sess-1/complete')) {
        if (failCompleteOnce) {
          failCompleteOnce = false;
          return { ok: false, status: 502, json: async () => ({ error: 'Storage temporarily down' }) };
        }
        capturedCompleteBody = JSON.parse(opts.body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            mediaId: 'media-99',
            videoUrl: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/videos/u/m.mp4',
            thumbnailUrl: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/thumbs/u/m.jpg',
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const createPostFn = jest.fn(async (payload) => ({
      id: 901,
      ...payload,
    }));

    renderUploadPage({
      checksumFn,
      createPostFn,
      uploadHookOptions: {
        fetchImpl,
        apiBase: 'https://api.example.com',
        retryDelaysMs: [],
        sleepImpl: async () => {},
      },
    });

    fireEvent.change(screen.getByTestId('choose-video-input'), {
      target: { files: [makeFakeFile()] },
    });

    const captionInput = await screen.findByLabelText('Caption');
    fireEvent.change(captionInput, { target: { value: 'Sunset clip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Select cover frame 2' }));

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    // Failure keeps draft and shows Retry
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(window.localStorage.getItem(getDraftStorageKey('pub_chk_fail_then_ok'))).not.toBeNull();

    // Retry succeeds -> creates post & renders live screen
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Your video is live')).toBeInTheDocument();
    expect(screen.getByTestId('upload-share-card')).toBeInTheDocument();
    expect(capturedCompleteBody.thumbnailDataUrl).toBe('data:image/jpeg;base64,frame1');
    // Trim fields kept out of /complete request when backend doesn't persist trim
    expect(capturedCompleteBody.trimStartMs).toBeUndefined();
    expect(capturedCompleteBody.trimEndMs).toBeUndefined();

    expect(createPostFn).toHaveBeenCalledWith(
      expect.objectContaining({
        video_url: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/videos/u/m.mp4',
        thumbnail_url: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/thumbs/u/m.jpg',
        caption: 'Sunset clip',
      })
    );

    // Draft cleaned up after successful publish
    expect(window.localStorage.getItem(getDraftStorageKey('pub_chk_fail_then_ok'))).toBeNull();

    // See in theatre navigates cleanly with post state
    fireEvent.click(screen.getByRole('button', { name: 'See in theatre' }));
    expect(await screen.findByTestId('location-spy')).toHaveTextContent('/feed?theatre=901|theatre:901');
  });

  test('renders resumable session banner "Continue your upload (47%)" and discards on click', () => {
    saveUploadResume({
      publicId: 'pub-res-47',
      fileName: 'unfinished.mp4',
      sizeBytes: 15 * 1024 * 1024,
      lastModified: 1700000002000,
      mimeType: 'video/mp4',
      checksum: 'resume_47_chk',
      chunkSize: 1024,
      chunksTotal: 15,
      chunksDone: [0, 1, 2, 3, 4, 5, 6], // 7/15 -> 47%
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    });

    renderUploadPage();
    expect(screen.getByText('Continue your upload (47%)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByText('Continue your upload (47%)')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(`${UPLOAD_RESUME_PREFIX}resume_47_chk`)).toBeNull();
  });

  test('Navbar "+" button navigates directly to /upload', () => {
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <UserContext.Provider value={{ user: { id: 1 }, unreadCount: 0 }}>
          <Navbar />
          <LocationSpy />
        </UserContext.Provider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Create post' }));
    expect(screen.getByTestId('location-spy')).toHaveTextContent('/upload');
  });
});
