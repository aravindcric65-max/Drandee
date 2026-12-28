import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import UploadProgress from './UploadProgress';
import { useChunkedUpload } from '../../hooks/useChunkedUpload';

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

function createFakeVideoFile(size = 10 * 1024 * 1024) {
  return {
    name: 'reel.mp4',
    type: 'video/mp4',
    size,
    lastModified: 1700000001234,
    slice(start = 0, end = size) {
      const len = Math.max(0, Math.min(size, end) - Math.max(0, start));
      const bytes = new Uint8Array(Math.min(len, 64));
      return {
        size: len,
        async arrayBuffer() {
          return bytes.buffer;
        },
      };
    },
  };
}

function Harness({ file, hookOptions }) {
  const upload = useChunkedUpload(hookOptions);
  return (
    <div>
      <button type="button" onClick={() => upload.startUpload(file)}>
        Start Upload
      </button>
      <UploadProgress
        state={upload.state}
        progress={upload.progress}
        paused={upload.paused}
        warning={upload.warning}
        resumedFromPercent={upload.resumedFromPercent}
        error={upload.error}
        fileName={upload.fileMeta?.fileName || file.name}
        onConfirmWarning={upload.confirmWarningAndUpload}
        onPause={upload.pauseUpload}
        onResume={upload.resumeUpload}
        onRetry={upload.retryUpload}
        onCancel={upload.cancelUpload}
      />
    </div>
  );
}

describe('UploadProgress & useChunkedUpload', () => {
  test('renders all upload states cleanly with accessible progressbar', () => {
    const { rerender } = render(
      <UploadProgress state="idle" fileName="demo.mp4" />
    );
    expect(screen.getByText('Ready to upload')).toBeInTheDocument();

    rerender(
      <UploadProgress
        state="uploading"
        fileName="demo.mp4"
        resumedFromPercent={47}
        progress={{ uploadedBytes: 5000000, totalBytes: 10000000, percent: 50, bytesPerSec: 2 * 1024 * 1024, etaSeconds: 5 }}
      />
    );
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText('Resumed from 47%')).toBeInTheDocument();
    expect(screen.getByText('2.0 MB/s')).toBeInTheDocument();
    expect(screen.getByText('5s left')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    rerender(
      <UploadProgress
        state="processing"
        fileName="demo.mp4"
        progress={{ uploadedBytes: 10000000, totalBytes: 10000000, percent: 99, bytesPerSec: 0, etaSeconds: 0 }}
      />
    );
    expect(screen.getByText('Finalizing upload...')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '99');

    rerender(<UploadProgress state="done" fileName="demo.mp4" />);
    expect(screen.getByText('Upload complete')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');

    rerender(
      <UploadProgress
        state="failed"
        fileName="demo.mp4"
        error="Network dropped"
        progress={{ percent: 50 }}
      />
    );
    expect(screen.getByText('Network dropped')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  test('warns above 25MB and confirms, supports pause/resume, and retries after error', async () => {
    const storage = createMemoryStorage();
    const largeFile = createFakeVideoFile(30 * 1024 * 1024); // 6 x 5MB chunks

    let failChunkTwo = true;
    let uploadedChunks = 0;
    let releaseChunkZero = null;

    const fetchImpl = jest.fn((url, opts = {}) => {
      if (url.endsWith('/api/upload/init')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            publicId: 'pub-ui-1',
            chunkSize: 5 * 1024 * 1024,
            chunksTotal: 6,
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          }),
        });
      }

      if (url.endsWith('/api/upload/pub-ui-1/status')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            publicId: 'pub-ui-1',
            status: 'open',
            chunksDone: uploadedChunks,
            chunksTotal: 6,
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          }),
        });
      }

      if (url.includes('/api/upload/pub-ui-1/chunk?index=')) {
        const idx = Number(new URL(url).searchParams.get('index'));
        if (idx === 0) {
          uploadedChunks = 1;
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ ok: true, chunksDone: 1, chunksTotal: 6 }),
          });
        }
        if (idx === 1 && !releaseChunkZero) {
          return new Promise((resolve, reject) => {
            releaseChunkZero = resolve;
            opts.signal?.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          });
        }
        if (idx === 2 && failChunkTwo) {
          failChunkTwo = false;
          return Promise.resolve({
            ok: false,
            status: 500,
            json: async () => ({ error: 'Server error' }),
          });
        }
        uploadedChunks = idx + 1;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, chunksDone: uploadedChunks, chunksTotal: 6 }),
        });
      }

      if (url.endsWith('/api/upload/pub-ui-1/complete')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ mediaId: 'media-ui-1', videoUrl: 'https://cdn.example.com/ui.mp4' }),
        });
      }

      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    });

    render(
      <Harness
        file={largeFile}
        hookOptions={{
          fetchImpl,
          apiBase: 'https://api.example.com',
          storage,
          checksumFn: async () => 'uichecksum123',
          probeFn: async () => ({
            durationMs: 15000,
            width: 720,
            height: 1280,
            thumbnailDataUrl: 'data:image/jpeg;base64,thumb',
          }),
          retryDelaysMs: [],
          sleepImpl: async () => {},
        }}
      />
    );

    // 1) Selecting >25MB file triggers mobile data confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Start Upload' }));
    expect(screen.getByText('~30MB on mobile data. Continue?')).toBeInTheDocument();
    expect(fetchImpl).not.toHaveBeenCalled();

    // 2) Continue starts upload; chunk 1 stays open so we can pause
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => {
      expect(releaseChunkZero).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(await screen.findByText('Paused')).toBeInTheDocument();

    // 3) Resume restarts from server chunksDone=1 (~17%), then fails on chunk 2
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(await screen.findByText('Resumed from 17%')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();

    // 4) Retry finishes remaining chunks through completion
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Upload complete')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });
});
