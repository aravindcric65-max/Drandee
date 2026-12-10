import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LEVELS } from '../utils/badgeSystem';
import { applySeoHead } from '../utils/seoHead';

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
    paddingTop: 56,
    paddingBottom: 56,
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
    paddingBottom: 12,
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

// Rank dot colors — map level index (0 = Legend at top) to level color
const RANK_COLORS = [...LEVELS].reverse().map((l) => l.color);

const Landing = () => {
  const navigate = useNavigate();

  useEffect(() => {
    applySeoHead({
      title: 'Drandee — Creator Discovery Without Algorithmic Clutter',
      description:
        'Discover authentic voices and original creators without algorithmic clutter. Rank by genuine respect on Drandee — from Emerging Voice to Legend.',
      canonicalPath: '/',
      type: 'website',
    });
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
            <h1 id="hero-heading" style={styles.h1}>
              Discover Talent.<br />Not Just Followers.
            </h1>
            <p style={styles.lead}>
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
            <p style={{ ...styles.bodyText, marginBottom: 20, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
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
                body: 'Other creators and viewers give respects to posts they value. Respects are the signal the feed ranking uses — not likes, shares, or ad spend.',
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

        {/* ── CLOSING CTA ───────────────────────────────────── */}
        <section style={{ ...styles.section, paddingBottom: 80 }} aria-labelledby="cta-heading">
          <h2 id="cta-heading" style={{ ...styles.h2, maxWidth: 480 }}>
            Start building your rank.
          </h2>
          <p style={{ ...styles.bodyText, maxWidth: 480, marginBottom: 32 }}>
            Create a free account and post your first piece of work today.
            Your rank starts at Newcomer and grows with every respect you earn.
          </p>
          <a
            href="/login"
            style={styles.btnPrimary}
            onClick={goToLogin}
            onMouseEnter={(e) => handleBtnHover(e, true)}
            onMouseLeave={(e) => handleBtnHover(e, false)}
            aria-label="Create a free account on Drandee"
          >
            Create a free account
          </a>
        </section>

        {/* TODO: Add creator showcase once platform has active creators — do not feature low-activity accounts */}

        {/* Founder section — TODO: Add real founder details */}
        <section style={{ padding: '48px 0 32px', borderTop: '1px solid var(--border)', marginTop: 48 }}>
          <div style={{ maxWidth: 1120, margin: '0 auto', padding: '0 24px' }}>
            <h2 style={{ fontFamily: "Georgia,'Times New Roman',Times,serif", fontSize: 'clamp(1.1rem,2.5vw,1.4rem)', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 12px 0' }}>
              Built by a creator, for creators.
            </h2>
            <p style={{ fontSize: 15, lineHeight: 1.72, color: 'var(--text-secondary)', margin: '0 0 16px 0', maxWidth: 540 }}>
              Drandee was built on a simple belief: talent should be discoverable. Not just followers.
            </p>
            {/* TODO: founder to provide LinkedIn URL — replace href="#" */}
            {/* TODO: founder to provide X (Twitter) URL — replace href="#" */}
            {/* TODO: founder to provide Instagram handle — replace @drandeeapp */}
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              {/* Uncomment and fill in real links when ready: */}
              {/* <a href="https://linkedin.com/in/TODO" style={{ color: 'var(--text-link)', marginRight: 16 }}>LinkedIn</a> */}
              {/* <a href="https://x.com/TODO" style={{ color: 'var(--text-link)', marginRight: 16 }}>X / Twitter</a> */}
              {/* <a href="https://instagram.com/drandeeapp" style={{ color: 'var(--text-link)' }}>Instagram @drandeeapp</a> */}
            </p>
          </div>
        </section>
      </main>

      {/* ── FOOTER ────────────────────────────────────────── */}
      <footer style={{ borderTop: '1px solid var(--border)', padding: '24px', textAlign: 'center' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 20px', justifyContent: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
          <a href="/about" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>About</a>
          <a href="/how-it-works" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>How It Works</a>
          <a href="/faq" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>FAQ</a>
          <a href="/terms" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>Terms</a>
          <a href="/privacy" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>Privacy</a>
          <a href="/grievance" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>Grievance</a>
          <a href="/support" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>Support</a>
          <a href="/creator-guidelines" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>Guidelines</a>
        </div>
        <p style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>
          Trust &amp; Community Safety: Every creator rank is earned through verified community respect ·{' '}
          <a href="/creator-guidelines" style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}>Creator Guidelines</a> ·{' '}
          <a href="/privacy" style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}>Privacy Policy</a>
        </p>
        <p style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>© {new Date().getFullYear()} Drandee. All rights reserved.</p>
      </footer>

      {/* ── RESPONSIVE GRID: two-column at ≥900px ─────────── */}
      <style>{`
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
          .landing-rank-aside {
            border-top: 1px solid var(--border);
            padding-top: 32px;
            margin-top: 8px;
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
