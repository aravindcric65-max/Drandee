import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { isProductionHost } from '../../config/seo';

export default function NotFoundView({
  title = 'Page not found',
  message = "The page you're looking for doesn't exist or has been removed.",
}) {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Not Found | Drandee';
    let meta = document.querySelector('meta[name="robots"]');
    let created = false;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
      created = true;
    }
    const prevRobots = meta.content;
    meta.content = 'noindex, nofollow';
    return () => {
      document.title = prevTitle;
      if (created && meta.parentNode) {
        meta.parentNode.removeChild(meta);
      } else {
        meta.content = isProductionHost() ? (prevRobots || 'index,follow') : 'noindex,nofollow';
      }
    };
  }, []);

  return (
    <main
      role="main"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100dvh',
        background: 'var(--bg-primary)',
        color: 'var(--text-primary)',
        gap: 16,
        padding: '24px',
        textAlign: 'center',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>{title}</h1>
      <p style={{ fontSize: 14, color: 'var(--text-muted)', maxWidth: 420, margin: 0 }}>{message}</p>
      <nav aria-label="Recovery links" style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Link
          to="/explore"
          style={{
            padding: '10px 20px',
            borderRadius: 9999,
            background: '#FF073A',
            color: '#FFFFFF',
            textDecoration: 'none',
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          Explore Drandee
        </Link>
        <Link
          to="/"
          style={{
            padding: '10px 20px',
            borderRadius: 9999,
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
            textDecoration: 'none',
            fontSize: 14,
            fontWeight: 500,
          }}
        >
          Go home
        </Link>
      </nav>
    </main>
  );
}
