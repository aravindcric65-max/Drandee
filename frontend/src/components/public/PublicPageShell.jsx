/**
 * PublicPageShell — shared layout wrapper for all public content pages.
 *
 * Provides:
 *  - <header> with logo + breadcrumb nav (BreadcrumbList JSON-LD)
 *  - <main> slot for page content + <noscript> fallback
 *  - <footer> with cross-links to homepage and all 4 public pages
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { SITE_URL } from '../../config/seo';

const C = {
  bg:        'var(--bg-primary)',
  text:      'var(--text-primary)',
  muted:     'var(--text-secondary)',
  faint:     'var(--text-muted)',
  border:    'var(--border)',
  primary:   'var(--primary)',
  font:      "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
  serif:     "Georgia,'Times New Roman',Times,serif",
};

const S = {
  root: {
    minHeight: '100dvh',
    height: '100dvh',
    overflowY: 'auto',
    WebkitOverflowScrolling: 'touch',
    background: C.bg,
    color: C.text,
    fontFamily: C.font,
    display: 'flex',
    flexDirection: 'column',
  },
  header: {
    borderBottom: `1px solid ${C.border}`,
    padding: '0 24px',
  },
  headerInner: {
    maxWidth: 800,
    margin: '0 auto',
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    minHeight: 52,
    flexWrap: 'wrap',
  },
  brand: {
    fontWeight: 700,
    fontSize: 15,
    color: C.text,
    textDecoration: 'none',
    letterSpacing: '-0.01em',
    flexShrink: 0,
    padding: '8px 4px',
  },
  breadcrumbSep: {
    color: C.faint,
    fontSize: 13,
    userSelect: 'none',
    flexShrink: 0,
  },
  breadcrumbLink: {
    color: C.muted,
    textDecoration: 'none',
    fontSize: 13,
    padding: '8px 4px',
  },
  breadcrumbCurrent: {
    color: C.muted,
    fontSize: 13,
  },
  main: {
    flex: 1,
    maxWidth: 800,
    width: '100%',
    margin: '0 auto',
    padding: '48px 24px 80px',
    boxSizing: 'border-box',
  },
  footer: {
    borderTop: `1px solid ${C.border}`,
    padding: '24px 24px',
  },
  footerInner: {
    maxWidth: 800,
    margin: '0 auto',
    display: 'flex',
    flexWrap: 'wrap',
    gap: '12px 24px',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  footerBrand: {
    fontWeight: 700,
    fontSize: 14,
    color: C.text,
    textDecoration: 'none',
  },
  footerLinks: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px 16px',
    listStyle: 'none',
    margin: 0,
    padding: 0,
  },
  footerLink: {
    color: C.faint,
    textDecoration: 'none',
    fontSize: 13,
    padding: '6px 2px',
    display: 'inline-block',
  },
  noscript: {
    background: 'rgba(255,255,255,0.04)',
    border: `1px solid ${C.border}`,
    borderRadius: 8,
    padding: '20px 24px',
    marginBottom: 32,
    fontSize: 14,
    lineHeight: 1.6,
    color: C.muted,
  },
};

const FOOTER_LINKS = [
  { label: 'Home',               path: '/' },
  { label: 'Explore',            path: '/explore' },
  { label: 'About',              path: '/about' },
  { label: 'How it works',       path: '/how-it-works' },
  { label: 'Creators',           path: '/creators' },
  { label: 'For Brands',         path: '/for-brands' },
  { label: 'Creator guidelines', path: '/creator-guidelines' },
  { label: 'FAQ',                path: '/faq' },
  { label: 'Terms',              path: '/terms' },
  { label: 'Privacy',            path: '/privacy' },
  { label: 'Grievance Officer',  path: '/grievance' },
  { label: 'Support',            path: '/support' },
];

function buildBreadcrumbJsonLd(breadcrumbs) {
  const items = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
    ...breadcrumbs.map((b, i) => ({
      '@type': 'ListItem',
      position: i + 2,
      name: b.label,
      ...(b.path ? { item: `${SITE_URL}${b.path}` } : {}),
    })),
  ];
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items,
  }).replace(/</g, '\\u003c');
}

export default function PublicPageShell({ breadcrumbs = [], noscriptH1 = '', noscriptSummary = '', children }) {
  const jsonLd = buildBreadcrumbJsonLd(breadcrumbs);

  return (
    <div style={S.root}>
      {/* BreadcrumbList JSON-LD */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd }}
      />

      {/* ── HEADER / BREADCRUMB ──────────────────────────────────── */}
      <header style={S.header} role="banner">
        <nav style={S.headerInner} aria-label="Breadcrumb">
          <Link to="/" style={S.brand} aria-label="Drandee home">Drandee</Link>
          {breadcrumbs.map((b, i) => {
            const isLast = i === breadcrumbs.length - 1;
            return (
              <React.Fragment key={b.path || b.label}>
                <span style={S.breadcrumbSep} aria-hidden="true">›</span>
                {isLast
                  ? <span style={S.breadcrumbCurrent} aria-current="page">{b.label}</span>
                  : <Link to={b.path} style={S.breadcrumbLink}>{b.label}</Link>
                }
              </React.Fragment>
            );
          })}
        </nav>
      </header>

      {/* ── MAIN ─────────────────────────────────────────────────── */}
      <main style={S.main} role="main">
        {(noscriptH1 || noscriptSummary) && (
          <noscript>
            <div style={S.noscript}>
              {noscriptH1 && <h1 style={{ margin: '0 0 8px 0', fontSize: 22, color: C.text }}>{noscriptH1}</h1>}
              {noscriptSummary && <p style={{ margin: 0 }}>{noscriptSummary}</p>}
              <p style={{ marginTop: 12, marginBottom: 0 }}>
                Navigate:{' '}
                {FOOTER_LINKS.map((l, i) => (
                  <span key={l.path}>
                    <a href={l.path} style={{ color: C.primary }}>{l.label}</a>
                    {i < FOOTER_LINKS.length - 1 ? ' · ' : ''}
                  </span>
                ))}
              </p>
            </div>
          </noscript>
        )}

        {children}
      </main>

      {/* ── FOOTER ───────────────────────────────────────────────── */}
      <footer style={S.footer} role="contentinfo">
        <div style={S.footerInner}>
          <Link to="/" style={S.footerBrand}>Drandee</Link>
          <nav aria-label="Footer navigation">
            <ul style={S.footerLinks}>
              {FOOTER_LINKS.map(l => (
                <li key={l.path}>
                  <Link to={l.path} style={S.footerLink}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </footer>

      <style>{`
        a:focus-visible, button:focus-visible {
          outline: 2px solid var(--primary);
          outline-offset: 3px;
          border-radius: 4px;
        }
      `}</style>
    </div>
  );
}
