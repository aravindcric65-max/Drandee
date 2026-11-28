import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { LEVELS } from '../utils/badgeSystem';

// Rank ladder — names only, top-to-bottom reversed so Legend is at top
const RANK_NAMES = [...LEVELS].reverse().map((l) => l.title);

const styles = {
  root: {
    minHeight: '100dvh',
    background: '#080808',
    color: '#fff',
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
    color: '#ffffff',
  },
  lead: {
    fontSize: 'clamp(1rem, 2vw, 1.125rem)',
    lineHeight: 1.7,
    color: 'rgba(255,255,255,0.72)',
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
    background: '#7F77DD',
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
    color: 'rgba(255,255,255,0.72)',
    borderRadius: 10,
    fontWeight: 500,
    fontSize: 15,
    textDecoration: 'none',
    border: '1px solid rgba(255,255,255,0.18)',
    cursor: 'pointer',
    transition: 'transform 120ms ease, border-color 120ms ease',
    minHeight: 44,
    minWidth: 44,
  },
  separator: {
    border: 'none',
    borderTop: '1px solid rgba(255,255,255,0.08)',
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
    color: '#ffffff',
  },
  bodyText: {
    fontSize: 15,
    lineHeight: 1.75,
    color: 'rgba(255,255,255,0.65)',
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
    border: '1px solid rgba(127,119,221,0.5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 12,
    fontWeight: 600,
    color: '#7F77DD',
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
    background: 'rgba(255,255,255,0.1)',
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
    border: '2px solid #080808',
  },
  rankLabel: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.65)',
    lineHeight: 1.4,
  },
  footer: {
    borderTop: '1px solid rgba(255,255,255,0.08)',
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
    color: '#fff',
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
    color: 'rgba(255,255,255,0.45)',
    textDecoration: 'none',
    fontSize: 13,
  },
};

// Rank dot colors — map level index (0 = Legend at top) to level color
const RANK_COLORS = [...LEVELS].reverse().map((l) => l.color);

const Landing = () => {
  const navigate = useNavigate();
  const heroRef = useRef(null);

  // Fade + rise animation on mount (200ms, 8px rise). Respects prefers-reduced-motion.
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      el.style.opacity = '1';
      return;
    }
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'opacity 200ms ease, transform 200ms ease';
    // rAF ensures the initial hidden state is painted before we animate in
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.style.opacity = '1';
        el.style.transform = 'translateY(0)';
      });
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
          ref={heroRef}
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
            <p style={{ ...styles.bodyText, marginBottom: 20, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'rgba(255,255,255,0.4)' }}>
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
                  <strong style={{ color: 'rgba(255,255,255,0.88)', fontWeight: 600 }}>{title}</strong>{' '}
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
      </main>

      {/* ── FOOTER ────────────────────────────────────────── */}
      <footer style={styles.footer} role="contentinfo">
        <span style={styles.footerBrand}>Drandee</span>
        <ul style={styles.footerLinks} aria-label="Site navigation links">
          <li><a href="/about" style={styles.footerLink}>About</a></li>
          <li><a href="/how-it-works" style={styles.footerLink}>How it works</a></li>
          <li><a href="/creator-guidelines" style={styles.footerLink}>Creator guidelines</a></li>
          <li><a href="/faq" style={styles.footerLink}>FAQ</a></li>
        </ul>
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
            border-top: 1px solid rgba(255,255,255,0.08);
            padding-top: 32px;
            margin-top: 8px;
          }
        }
        a:focus-visible, button:focus-visible {
          outline: 2px solid #7F77DD;
          outline-offset: 3px;
          border-radius: 6px;
        }
      `}</style>
    </div>
  );
};

export default Landing;
