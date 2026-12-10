import { lazy } from 'react';

const CHUNK_ERR_RE =
  /loading (?:css )?chunk .* failed|failed to fetch dynamically imported module|importing a module script failed|unexpected token '<'/i;

export function isChunkLoadError(error) {
  if (!error) return false;
  if (error.name === 'ChunkLoadError') return true;
  return CHUNK_ERR_RE.test(String(error.message || error));
}

/**
 * Wraps React.lazy with one automatic retry when a dynamic chunk import fails.
 * If the single retry also rejects, the error propagates to ErrorBoundary.
 */
export function lazyWithRetry(importer) {
  return lazy(() =>
    importer().catch((err) => {
      if (!isChunkLoadError(err)) {
        throw err;
      }
      return importer();
    })
  );
}

export function lazyNamedWithRetry(importer, exportName) {
  return lazyWithRetry(() =>
    importer().then((mod) => ({ default: mod[exportName] }))
  );
}
