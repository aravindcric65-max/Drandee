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

export default function CreatorsInfo() {
  useSeo({
    title: 'Drandee for Creators — Earn Respects Without Follower Gates',
    description:
      'Publish vertical Reels, long-form Theatre films, photos, and text posts on Drandee and grow your creator rank through authentic community Respects.',
    path: '/creators',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Creators', path: '/creators' }]}
      noscriptH1="Drandee for Creators"
      noscriptSummary="Independent creators publish Reels, Theatre videos, photos, and text posts to earn Respects and grow from Newcomer to Legend."
    >
      <article aria-labelledby="creators-h1">
        <h1 id="creators-h1" style={S.h1}>Drandee for Creators</h1>
        <p style={S.p}>
          Every creator starts at Newcomer with the exact same chance to be discovered.
          When you upload on Drandee, you choose where your work belongs: short vertical clips
          go to Reels, widescreen films and breakdowns go to Theatre, alongside Photo carousels and Text posts.
        </p>

        <h2 style={S.h2}>Intentional publishing, zero guesswork</h2>
        <p style={S.p}>
          Drandee never forces a vertical 3-minute story out of Reels or buries a concise
          landscape piece. Your destination choice determines the format experience viewers receive.
        </p>

        <h2 style={S.h2}>Earned progression from Newcomer to Legend</h2>
        <p style={S.p}>
          Viewers reward thoughtful craft with Respects. As your cumulative Respects rise across
          multilingual communities in Tamil, Hindi, English, and more, your public creator profile
          surfaces naturally in Search, Hashtags, and Explore.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/login"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-[#FF073A] px-5 text-[14px] font-semibold text-white no-underline"
          >
            Start creating on Drandee
          </Link>
          <Link
            to="/explore"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-[var(--border)] px-5 text-[14px] font-semibold text-[var(--text-primary)] no-underline"
          >
            Explore trending work
          </Link>
        </div>
      </article>
    </PublicPageShell>
  );
}
