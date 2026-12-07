import React from 'react';

/**
 * Shared ErrorBoundary for top-level app shell and individual routes.
 * Keeps crashes contained with a dark (#080808) recovery UI instead of a blank screen.
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
    this.handleReload = this.handleReload.bind(this);
    this.handleReset = this.handleReset.bind(this);
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    const label = this.props.variant === 'app' ? '[AppErrorBoundary]' : '[RouteErrorBoundary]';
    console.error(label, error, info?.componentStack);
  }

  handleReload() {
    window.location.reload();
  }

  handleReset() {
    this.setState({ hasError: false });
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
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>
          {isAppLevel ? 'Something went wrong' : 'This page could not load'}
        </h1>
        <p style={{ fontSize: '14px', color: 'var(--text-muted)', maxWidth: '360px', margin: 0, lineHeight: 1.5 }}>
          {isAppLevel
            ? 'An unexpected error occurred. Reloading usually resolves this.'
            : 'Please try again or return to the home page.'}
        </p>
        <div style={{ display: 'flex', gap: '12px', marginTop: '6px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            onClick={isAppLevel ? this.handleReload : this.handleReset}
            style={{
              padding: '10px 20px',
              borderRadius: '10px',
              background: 'var(--primary)',
              color: '#ffffff',
              fontSize: '14px',
              fontWeight: 600,
              border: 'none',
              cursor: 'pointer',
              minHeight: '44px',
            }}
          >
            {isAppLevel ? 'Reload page' : 'Try again'}
          </button>
          <a
            href="/"
            style={{
              padding: '10px 20px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.2)',
              color: '#ffffff',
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
