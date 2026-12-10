import React from 'react';
import { isChunkLoadError } from '../utils/lazyWithRetry';
import DrandeeLogo from './brand/DrandeeLogo';

const CHUNK_RETRY_STORAGE_PREFIX = 'drandee_chunk_retry:';

/**
 * Shared ErrorBoundary for top-level app shell and individual routes.
 * Retries transient React.lazy chunk failures once before showing recovery UI.
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, isChunkError: false, retriedChunk: false };
    this.handleReload = this.handleReload.bind(this);
    this.handleReset = this.handleReset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error, info) {
    const label = this.props.variant === 'app' ? '[AppErrorBoundary]' : '[RouteErrorBoundary]';
    console.error(label, error, info?.componentStack);

    if (isChunkLoadError(error) && !this.state.retriedChunk) {
      const retryKey =
        typeof window !== 'undefined'
          ? `${CHUNK_RETRY_STORAGE_PREFIX}${window.location.pathname}`
          : null;
      try {
        if (retryKey && !window.sessionStorage.getItem(retryKey)) {
          window.sessionStorage.setItem(retryKey, '1');
          this.setState({ hasError: false, isChunkError: false, retriedChunk: true });
        } else if (!retryKey) {
          this.setState({ hasError: false, isChunkError: false, retriedChunk: true });
        }
      } catch (_) {
        this.setState({ hasError: false, isChunkError: false, retriedChunk: true });
      }
    }
  }

  handleReload() {
    window.location.reload();
  }

  handleReset() {
    this.setState({ hasError: false, isChunkError: false });
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isAppLevel = this.props.variant === 'app';

    return (
      <div
        role="alert"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '100dvh',
          background: 'var(--bg-primary)',
          color: 'var(--text-primary)',
          padding: '24px',
          textAlign: 'center',
          gap: '14px',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        }}
      >
        <DrandeeLogo style={{ width: 40, height: 40, color: 'var(--text-primary)' }} />
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>
          {this.state.isChunkError
            ? 'New version available'
            : isAppLevel
            ? 'Something went wrong'
            : 'This page could not load'}
        </h1>
        <p style={{ fontSize: '14px', color: 'var(--text-muted)', maxWidth: '360px', margin: 0, lineHeight: 1.5 }}>
          {this.state.isChunkError
            ? 'A page module failed to download. Reload to fetch the latest version.'
            : isAppLevel
            ? 'An unexpected error occurred. Reloading usually resolves this.'
            : 'Please try again or return to the home page.'}
        </p>
        <div style={{ display: 'flex', gap: '12px', marginTop: '6px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            onClick={isAppLevel || this.state.isChunkError ? this.handleReload : this.handleReset}
            style={{
              padding: '10px 20px',
              borderRadius: '10px',
              background: 'var(--primary-btn, var(--primary))',
              color: '#ffffff',
              fontSize: '14px',
              fontWeight: 600,
              border: 'none',
              cursor: 'pointer',
              minHeight: '44px',
            }}
          >
            {isAppLevel || this.state.isChunkError ? 'Reload page' : 'Try again'}
          </button>
          <a
            href="/"
            style={{
              padding: '10px 20px',
              borderRadius: '10px',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
              fontSize: '14px',
              fontWeight: 500,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              minHeight: '44px',
            }}
          >
            Go home
          </a>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
