import React from 'react';
import { Link } from 'react-router-dom';
import PublicPageShell from '../components/public/PublicPageShell';
import { useSeo } from '../hooks/useSeo';

const S = {
  h1: {
    fontFamily: "Georgia,'Times New Roman',Times,serif",
    fontSize: 'clamp(1.75rem,4vw,2.5rem)',
    fontWeight: 700,
    lineHeight: 1.15,
    margin: '0 0 20px 0',
    color: 'var(--text-primary)',
  },
  h2: {
    fontFamily: "Georgia,'Times New Roman',Times,serif",
    fontSize: 'clamp(1.1rem,2.5vw,1.4rem)',
    fontWeight: 700,
    margin: '32px 0 12px 0',
    color: 'var(--text-primary)',
  },
  p: {
    fontSize: 15,
    lineHeight: 1.75,
    color: 'var(--text-secondary)',
    margin: '0 0 16px 0',
  },
};

export default function ForBrands() {
  useSeo({
    title: 'Drandee for Brands — Discover Trusted Niche Creators Early',
    description:
      'Partner with creators ranked by verified Respects, consistent topic authority, and genuine audience watch depth across regional and global niches.',
    path: '/for-brands',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'For Brands', path: '/for-brands' }]}
      noscriptH1="Drandee for Brands"
      noscriptSummary="Discover credible creators ranked by Respects and genuine topic authority across languages and niches on Drandee."
    >
      <article aria-labelledby="brands-h1">
        <h1 id="brands-h1" style={S.h1}>Drandee for Brands</h1>
        <p style={S.p}>
          Vanity follower counts rarely tell you whether an audience genuinely trusts a creator.
          Drandee highlights creators through earned Respects, watch completion, and niche strength
          so brands can discover authentic voices long before mainstream saturation.
        </p>

        <h2 style={S.h2}>Multilingual niche discovery</h2>
        <p style={S.p}>
          Search directly across Tamil, Hindi, English, and mixed-script communities using
          niche hashtags, creator filters, and Theatre long-form portfolios.
        </p>

        <h2 style={S.h2}>Verified merit and transparent signals</h2>
        <p style={S.p}>
          Public creator pages on Drandee highlight consistent output, Respect ranks, and
          community-moderated quality standards backed by clear guidelines.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/search"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-[#FF073A] px-5 text-[14px] font-semibold text-white no-underline"
          >
            Search creators &amp; niches
          </Link>
          <Link
            to="/creators"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-[var(--border)] px-5 text-[14px] font-semibold text-[var(--text-primary)] no-underline"
          >
            Read Drandee for Creators
          </Link>
        </div>
      </article>
    </PublicPageShell>
  );
}
