import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LEVELS } from '../utils/badgeSystem';
import { applySeoHead } from '../utils/seoHead';
import { safeJson } from '../utils/safeFetch';
import { SITE_URL } from '../config/seo';

// Rank ladder — names only, top-to-bottom reversed so Legend is at top
const RANK_NAMES = [...LEVELS].reverse().map((l) => l.title);

const styles = {
  root: {
    minHeight: '100dvh',
    height: '100dvh',
    overflowY: 'auto',
    WebkitOverflowScrolling: 'touch',
    background: 'var(--bg-primary)',
    color: 'var(--text-primary)',
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    display: 'flex',
    flexDirection: 'column',
  },
  main: {
    flex: 1,
    maxWidth: 1120,
    width: '100%',
    margin: '0 auto',
    padding: '0 24px',
    boxSizing: 'border-box',
  },
  hero: {
    display: 'grid',
    gridTemplateColumns: '1fr',
    gap: 48,
    paddingTop: 72,
    paddingBottom: 64,
  },
  heroLeft: {},
  h1: {
    fontFamily: "Georgia, 'Times New Roman', Times, serif",
    fontSize: 'clamp(2rem, 5vw, 3.5rem)',
    fontWeight: 700,
    lineHeight: 1.1,
    letterSpacing: '-0.02em',
    margin: '0 0 24px 0',
    color: 'var(--text-primary)',
  },
  lead: {
    fontSize: 'clamp(1rem, 2vw, 1.125rem)',
    lineHeight: 1.7,
    color: 'var(--text-secondary)',
    margin: '0 0 36px 0',
    maxWidth: 540,
  },
  ctaRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 12,
    alignItems: 'center',
  },
  btnPrimary: {
    display: 'inline-block',
    padding: '14px 28px',
    background: 'var(--primary-btn, var(--primary))',
    color: '#fff',
    borderRadius: 10,
    fontWeight: 600,
    fontSize: 15,
    textDecoration: 'none',
    border: 'none',
    cursor: 'pointer',
    transition: 'transform 120ms ease, background 120ms ease',
    minHeight: 44,
    minWidth: 44,
  },
  btnSecondary: {
    display: 'inline-block',
    padding: '14px 28px',
    background: 'transparent',
    color: 'var(--text-secondary)',
    borderRadius: 10,
    fontWeight: 500,
    fontSize: 15,
    textDecoration: 'none',
    border: '1px solid var(--border)',
    cursor: 'pointer',
    transition: 'transform 120ms ease, border-color 120ms ease',
    minHeight: 44,
    minWidth: 44,
  },
  separator: {
    border: 'none',
    borderTop: '1px solid var(--border)',
    margin: '0',
  },
  section: {
    paddingTop: 44,
    paddingBottom: 44,
  },
  h2: {
    fontFamily: "Georgia, 'Times New Roman', Times, serif",
    fontSize: 'clamp(1.4rem, 3vw, 2rem)',
    fontWeight: 700,
    lineHeight: 1.2,
    margin: '0 0 20px 0',
    color: 'var(--text-primary)',
  },
  bodyText: {
    fontSize: 15,
    lineHeight: 1.75,
    color: 'var(--text-secondary)',
    margin: '0 0 16px 0',
  },
  orderedList: {
    paddingLeft: 0,
    listStyle: 'none',
    margin: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  numberedItem: {
    display: 'flex',
    gap: 16,
    alignItems: 'flex-start',
  },
  numberedIndex: {
    flexShrink: 0,
    width: 28,
    height: 28,
    borderRadius: '50%',
    border: '1px solid color-mix(in srgb, var(--primary) 50%, transparent)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--primary)',
    marginTop: 2,
  },
  rankLadder: {
    display: 'flex',
    flexDirection: 'column',
    gap: 0,
    position: 'relative',
    paddingLeft: 20,
  },
  rankLine: {
    position: 'absolute',
    left: 6,
    top: 10,
    bottom: 10,
    width: 1,
    background: 'var(--border)',
  },
  rankItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 10,
    position: 'relative',
  },
  rankDot: {
    width: 13,
    height: 13,
    borderRadius: '50%',
    flexShrink: 0,
    marginLeft: -6,
    border: '2px solid var(--bg-primary)',
  },
  rankLabel: {
    fontSize: 14,
    color: 'var(--text-secondary)',
    lineHeight: 1.4,
  },
  footer: {
    borderTop: '1px solid var(--border)',
    padding: '28px 24px',
    maxWidth: 1120,
    width: '100%',
    margin: '0 auto',
    boxSizing: 'border-box',
    display: 'flex',
    flexWrap: 'wrap',
    gap: 20,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  footerBrand: {
    fontSize: 15,
    fontWeight: 700,
    color: 'var(--text-primary)',
    letterSpacing: '-0.01em',
  },
  footerLinks: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px 20px',
    listStyle: 'none',
    margin: 0,
    padding: 0,
  },
  footerLink: {
    color: 'var(--text-muted)',
    textDecoration: 'none',
    fontSize: 13,
    padding: '6px 2px',
    display: 'inline-block',
  },
};

// Rank dot colors — amber/red/white/grey approved brand hierarchy matching badgeSystem
const LANDING_RANK_COLOR_MAP = {
  Legend: '#F59E0B',
  Icon: '#FFFFFF',
  Master: '#FFFFFF',
  Expert: '#9CA3AF',
  Pro: '#9CA3AF',
  Advanced: '#FF073A',
  Intermediate: '#F59E0B',
  Beginner: '#9CA3AF',
  Novice: '#9CA3AF',
  Newcomer: '#52525B',
};
const RANK_COLORS = [...LEVELS].reverse().map((l) => LANDING_RANK_COLOR_MAP[l.title] || '#9CA3AF');

const DISCOVER_CARDS = [
  {
    to: '/explore',
    title: 'Explore',
    body: 'Browse trending Reels, widescreen Theatre films, and rising topics ranked by Respects.',
  },
  {
    to: '/creators',
    title: 'For Creators',
    body: 'Publish without follower minimums and grow through authentic community appreciation.',
  },
  {
    to: '/for-brands',
    title: 'For Brands',
    body: 'Discover credible voices by verified Respects and niche craft early.',
  },
];

const LANDING_FOOTER_LINKS = [
  { to: '/explore', label: 'Explore' },
  { to: '/creators', label: 'For Creators' },
  { to: '/for-brands', label: 'For Brands' },
  { to: '/how-it-works', label: 'How It Works' },
  { to: '/about', label: 'About' },
  { to: '/creator-guidelines', label: 'Guidelines' },
  { to: '/faq', label: 'FAQ' },
  { to: '/terms', label: 'Terms' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/grievance', label: 'Grievance' },
  { to: '/support', label: 'Support' },
];

const DEFAULT_TRENDING_TAGS = ['தமிழ்', 'filmmaking', 'music', 'design', 'storytelling', 'cinema'];

const Landing = () => {
  const navigate = useNavigate();
  const [trendingTags, setTrendingTags] = useState(DEFAULT_TRENDING_TAGS);

  useEffect(() => {
    const baseUrl = (SITE_URL || 'https://drandee.in').replace(/\/+$/, '');
    applySeoHead({
      title: 'Drandee — Creator Discovery Without Algorithmic Clutter',
      description:
        'Discover authentic voices and original creators without algorithmic clutter. Rank by genuine respect on Drandee — from Emerging Voice to Legend.',
      canonicalPath: '/',
      type: 'website',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: 'Drandee',
          url: `${baseUrl}/`,
          logo: `${baseUrl}/logo192.png?v=3`,
        },
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: 'Drandee',
          url: `${baseUrl}/`,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${baseUrl}/search?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
      ],
    });
  }, []);

  useEffect(() => {
    if (typeof fetch !== 'function') return undefined;
    let cancelled = false;
    fetch('/api/search/trending')
      .then((r) => (r.ok ? safeJson(r, null) : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.trending) && data.trending.length > 0) {
          setTrendingTags(
            data.trending
              .map((t) => String(t?.q || '').replace(/^#+/, '').trim())
              .filter(Boolean)
              .slice(0, 6)
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleBtnHover = (e, enter) => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    e.currentTarget.style.transform = enter ? 'scale(0.98)' : 'scale(1)';
  };

  const goToLogin = (e) => {
    e.preventDefault();
    navigate('/login');
  };

  const goToHowItWorks = (e) => {
    e.preventDefault();
    navigate('/how-it-works');
  };

  return (
    <div style={styles.root}>
      <main style={styles.main} role="main">
        {/* ── HERO ─────────────────────────────────────────── */}
        <section
          style={{ ...styles.hero, gridTemplateColumns: 'auto' }}
          className="landing-hero-grid"
          aria-labelledby="hero-heading"
        >
          <div style={styles.heroLeft}>
            <h1 id="hero-heading" style={styles.h1} className="landing-hero-h1">
              Discover Talent.<br />Not Just Followers.
            </h1>
            <p style={styles.lead} className="landing-hero-lead">
              Drandee is a creator discovery platform built around skill and consistency.
              Your rank is determined by the respect your work earns — not by how early
              you signed up or how large your following already is.
            </p>
            <div style={styles.ctaRow}>
              <a
                href="/login"
                style={styles.btnPrimary}
                onClick={goToLogin}
                onMouseEnter={(e) => handleBtnHover(e, true)}
                onMouseLeave={(e) => handleBtnHover(e, false)}
                aria-label="Join Drandee as a creator"
              >
                Join as a Creator
              </a>
              <a
                href="/how-it-works"
                style={styles.btnSecondary}
                onClick={goToHowItWorks}
                onMouseEnter={(e) => handleBtnHover(e, true)}
                onMouseLeave={(e) => handleBtnHover(e, false)}
                aria-label="Learn how Drandee works"
              >
                Learn how Drandee works
              </a>
            </div>
          </div>

          {/* Rank ladder — right column on wide screens via CSS */}
          <aside aria-label="Creator rank ladder" className="landing-rank-aside">
            <p style={{ ...styles.bodyText, marginBottom: 16, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
              Creator ranks
            </p>
            <div style={styles.rankLadder} role="list">
              <div style={styles.rankLine} aria-hidden="true" />
              {RANK_NAMES.map((name, i) => (
                <div key={name} style={styles.rankItem} role="listitem">
                  <div
                    style={{ ...styles.rankDot, background: RANK_COLORS[i] }}
                    aria-hidden="true"
                  />
                  <span style={styles.rankLabel}>{name}</span>
                </div>
              ))}
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '8px 0 0 0', lineHeight: 1.5 }}>
              10 lifetime ranks · New creators start at Newcomer.
            </p>
          </aside>
        </section>

        <hr style={styles.separator} aria-hidden="true" />

        {/* ── HOW DISCOVERY WORKS ───────────────────────────── */}
        <section style={styles.section} aria-labelledby="how-heading">
          <h2 id="how-heading" style={styles.h2}>How discovery works</h2>
          <ol style={styles.orderedList} aria-label="Three steps explaining how discovery works on Drandee">
            {[
              {
                n: '1',
                title: 'Post your work.',
                body: 'Upload short videos, images, or text posts. There are no follower minimums or approval gates.',
              },
              {
                n: '2',
                title: 'Earn respects.',
                body: 'Other creators and viewers give respects to posts they value. Respects measure genuine creative appreciation and guide feed discovery without ads.',
              },
              {
                n: '3',
                title: 'Rise through the ranks.',
                body: 'As your cumulative respects grow, your creator rank rises from Newcomer to Legend. Higher ranks increase your visibility in the discovery feed.',
              },
            ].map(({ n, title, body }) => (
              <li key={n} style={styles.numberedItem}>
                <div style={styles.numberedIndex} aria-hidden="true">{n}</div>
                <p style={{ ...styles.bodyText, margin: 0 }}>
                  <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{title}</strong>{' '}
                  {body}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <hr style={styles.separator} aria-hidden="true" />

        {/* ── WHO IT IS FOR ─────────────────────────────────── */}
        <section style={styles.section} aria-labelledby="who-heading">
          <h2 id="who-heading" style={styles.h2}>Who it is for</h2>
          <p style={styles.bodyText}>
            Drandee is built for independent creators who want their work seen on its own merits.
            If you post consistently and your audience respects what you create, the platform
            amplifies you — regardless of your starting point.
          </p>
          <p style={{ ...styles.bodyText, marginBottom: 0 }}>
            It is also for people who want to discover creators worth following before they are famous.
            The rank system surfaces talent early, so viewers find genuine work before it reaches
            the mainstream.
          </p>
        </section>

        <hr style={styles.separator} aria-hidden="true" />

        {/* ── DISCOVER & TRENDING TAGS ──────────────────────── */}
        <section style={styles.section} aria-labelledby="discover-heading">
          <h2 id="discover-heading" style={styles.h2}>Discover</h2>
          <p style={styles.bodyText}>
            Share vertical Reels, widescreen Theatre films, photo carousels, and long-form Text posts.
            Search seamlessly in Tamil, Hindi, English, and mixed scripts without algorithmic clutter.
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 14,
              marginTop: 16,
            }}
          >
            {DISCOVER_CARDS.map((card) => (
              <Link
                key={card.to}
                to={card.to}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: '18px 20px',
                  borderRadius: 12,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-secondary, var(--bg-primary))',
                  color: 'var(--text-primary)',
                  textDecoration: 'none',
                }}
              >
                <span style={{ fontSize: 16, fontWeight: 700, color: '#FF073A' }}>{card.title}</span>
                <span style={{ fontSize: 14, lineHeight: 1.55, color: 'var(--text-secondary)' }}>{card.body}</span>
              </Link>
            ))}
          </div>
          {trendingTags.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <p style={{ ...styles.bodyText, fontSize: 13, marginBottom: 10, color: 'var(--text-muted)' }}>
                Trending topics on Drandee
              </p>
              <ul style={{ display: 'flex', flexWrap: 'wrap', gap: 8, listStyle: 'none', margin: 0, padding: 0 }}>
                {trendingTags.slice(0, 6).map((tag) => (
                  <li key={tag}>
                    <Link
                      to={`/tag/${encodeURIComponent(tag)}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        minHeight: 38,
                        padding: '0 14px',
                        borderRadius: 9999,
                        border: '1px solid var(--border)',
                        color: 'var(--text-primary)',
                        textDecoration: 'none',
                        fontSize: 13,
                        fontWeight: 500,
                      }}
                    >
                      #{tag}
                    </Link>{' '}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <hr style={styles.separator} aria-hidden="true" />

        {/* ── CLOSING CTA ───────────────────────────────────── */}
        <section style={{ ...styles.section, paddingBottom: 48 }} aria-labelledby="cta-heading">
          <h2 id="cta-heading" style={{ ...styles.h2, maxWidth: 480 }}>
            Start building your rank.
          </h2>
          <p style={{ ...styles.bodyText, maxWidth: 480, marginBottom: 28 }}>
            Join with your creator handle and post your first piece of work today.
            Your rank starts at Newcomer and grows with every respect your work earns.
          </p>
          <a
            href="/login"
            style={styles.btnPrimary}
            onClick={goToLogin}
            onMouseEnter={(e) => handleBtnHover(e, true)}
            onMouseLeave={(e) => handleBtnHover(e, false)}
            aria-label="Join Drandee as a creator"
          >
            Join as a Creator
          </a>
        </section>

        {/* Founder section */}
        <section style={{ padding: '36px 0 28px', borderTop: '1px solid var(--border)' }}>
          <div style={{ maxWidth: 1120, margin: '0 auto' }}>
            <h2 style={{ fontFamily: "Georgia,'Times New Roman',Times,serif", fontSize: 'clamp(1.1rem,2.5vw,1.4rem)', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 12px 0' }}>
              Built by a creator, for creators.
            </h2>
            <p style={{ fontSize: 15, lineHeight: 1.72, color: 'var(--text-secondary)', margin: 0, maxWidth: 540 }}>
              Drandee was built on a simple belief: talent should be discoverable. Not just followers.
            </p>
          </div>
        </section>
      </main>

      {/* ── FOOTER ────────────────────────────────────────── */}
      <footer style={{ borderTop: '1px solid var(--border)', padding: '20px 24px calc(24px + env(safe-area-inset-bottom))', textAlign: 'center' }}>
        <nav aria-label="Footer navigation" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', justifyContent: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
          {LANDING_FOOTER_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="landing-footer-link"
              style={{ color: 'var(--text-muted)', textDecoration: 'none' }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <p style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>
          Trust &amp; Community Safety: Every creator rank is earned through verified community respect ·{' '}
          <Link to="/creator-guidelines" className="landing-footer-link" style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}>Guidelines</Link> ·{' '}
          <Link to="/privacy" className="landing-footer-link" style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}>Privacy Policy</Link>
        </p>
        <p style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>© {new Date().getFullYear()} Drandee. All rights reserved.</p>
      </footer>

      {/* ── RESPONSIVE GRID: two-column at ≥900px ─────────── */}
      <style>{`
        .landing-footer-link {
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          padding: 0 6px;
        }
        @media (min-width: 900px) {
          .landing-hero-grid {
            grid-template-columns: 1fr 220px !important;
            align-items: start;
          }
          .landing-rank-aside {
            padding-top: 8px;
          }
        }
        @media (max-width: 899px) {
          .landing-hero-grid {
            padding-top: 24px !important;
            padding-bottom: 24px !important;
            gap: 20px !important;
          }
          .landing-hero-h1 {
            margin-bottom: 12px !important;
          }
          .landing-hero-lead {
            margin-bottom: 20px !important;
            line-height: 1.55 !important;
          }
          .landing-rank-aside {
            border-top: 1px solid var(--border);
            padding-top: 20px;
            margin-top: 0;
          }
        }
        a:focus-visible, button:focus-visible {
          outline: 2px solid var(--primary);
          outline-offset: 3px;
          border-radius: 6px;
        }
      `}</style>
    </div>
  );
};

export default Landing;
