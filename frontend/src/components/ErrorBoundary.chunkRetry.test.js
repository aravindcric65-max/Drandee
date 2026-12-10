import React, { Suspense } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import ErrorBoundary from './ErrorBoundary';
import { lazyWithRetry } from '../utils/lazyWithRetry';

describe('lazyWithRetry & ErrorBoundary chunk retry', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  test('retries a failed React.lazy chunk import once and renders on recovery', async () => {
    let attempts = 0;
    const RecoverableComponent = () => <div>Recovered Lazy Module</div>;
    const LazyComp = lazyWithRetry(() => {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error('Loading chunk 42 failed.');
        err.name = 'ChunkLoadError';
        return Promise.reject(err);
      }
      return Promise.resolve({ default: RecoverableComponent });
    });

    render(
      <ErrorBoundary variant="route">
        <Suspense fallback={<div>Loading...</div>}>
          <LazyComp />
        </Suspense>
      </ErrorBoundary>
    );

    await waitFor(() => {
      expect(screen.getByText('Recovered Lazy Module')).toBeInTheDocument();
    });
    expect(attempts).toBe(2);
  });

  test('ErrorBoundary allows one retry and shows fallback alert UI on persistent ChunkLoadError', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    let renders = 0;
    const BrokenChunk = () => {
      renders += 1;
      const err = new Error('Loading chunk 99 failed.');
      err.name = 'ChunkLoadError';
      throw err;
    };

    render(
      <ErrorBoundary variant="route">
        <BrokenChunk />
      </ErrorBoundary>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('New version available')).toBeInTheDocument();
    });
    // One automatic retry was recorded and further throws settle in fallback UI (no infinite loop)
    expect(window.sessionStorage.getItem('drandee_chunk_retry:/')).toBe('1');
    const settledRenders = renders;
    expect(settledRenders).toBeGreaterThanOrEqual(2);
    expect(settledRenders).toBeLessThanOrEqual(6);
    spy.mockRestore();
  });
});
