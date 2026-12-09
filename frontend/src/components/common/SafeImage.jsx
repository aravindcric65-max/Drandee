import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ImageOff } from 'lucide-react';
import { resolveImage, resolveMediaUrl, isMediaFailed, markMediaFailed } from '../../utils/mediaUrl';

/**
 * SafeImage — renders an image with unified URL normalization, failed-URL caching
 * (prevents retry loops or console spam), loading skeleton, and a theme-aware fallback tile.
 */
export function SafeImage({
  src,
  alt = '',
  width,
  height,
  transformWidth = 640,
  className = '',
  containerClassName = '',
  fallbackClassName = '',
  style,
  loading,
  decoding = 'async',
  fetchPriority,
  draggable = false,
  showSkeleton = true,
  fallback = 'tile',
  fallbackText = 'Media not available',
  onLoad,
  onError,
}) {
  const resolvedSrc = useMemo(() => {
    if (!src) return null;
    return transformWidth ? resolveImage(src, transformWidth) : resolveMediaUrl(src);
  }, [src, transformWidth]);

  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(() => !resolvedSrc || isMediaFailed(resolvedSrc));

  useEffect(() => {
    if (!resolvedSrc || isMediaFailed(resolvedSrc)) {
      setHasError(true);
      setIsLoaded(true);
      return;
    }
    setHasError(false);
    setIsLoaded(false);
  }, [resolvedSrc]);

  const handleLoad = useCallback(
    (e) => {
      setIsLoaded(true);
      onLoad?.(e);
    },
    [onLoad]
  );

  const handleError = useCallback(
    (e) => {
      if (resolvedSrc) markMediaFailed(resolvedSrc);
      setHasError(true);
      setIsLoaded(true);
      onError?.(e);
    },
    [resolvedSrc, onError]
  );

  if (hasError || !resolvedSrc) {
    if (fallback === 'none') return null;
    if (React.isValidElement(fallback)) return fallback;
    return (
      <div
        className={`relative w-full h-full flex flex-col items-center justify-center bg-[var(--bg-secondary)] text-[var(--text-muted)] gap-2 p-4 text-center ${containerClassName} ${fallbackClassName}`}
        aria-label={fallbackText}
      >
        <ImageOff size={28} strokeWidth={1.6} className="opacity-60" aria-hidden="true" />
        {fallbackText && (
          <span className="text-[12px] sm:text-[13px] font-medium opacity-80">{fallbackText}</span>
        )}
      </div>
    );
  }

  return (
    <div className={`relative w-full h-full ${containerClassName}`}>
      {showSkeleton && !isLoaded && (
        <div
          className="absolute inset-0 bg-[var(--bg-secondary)] animate-pulse flex items-center justify-center"
          aria-label="Loading image"
        >
          <div className="w-7 h-7 border-2 border-[var(--border)] border-t-[var(--primary)] rounded-full animate-spin" />
        </div>
      )}
      <img
        src={resolvedSrc}
        alt={alt}
        width={width}
        height={height}
        loading={loading}
        fetchPriority={fetchPriority}
        decoding={decoding}
        draggable={draggable}
        style={style}
        onLoad={handleLoad}
        onError={handleError}
        className={`transition-opacity duration-300 ease-in-out ${
          showSkeleton ? (isLoaded ? 'opacity-100' : 'opacity-0') : 'opacity-100'
        } ${className}`}
      />
    </div>
  );
}

export default SafeImage;
