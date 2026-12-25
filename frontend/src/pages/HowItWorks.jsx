import React from 'react';
import { Link } from 'react-router-dom';
import PublicPageShell from '../components/public/PublicPageShell';
import { useSeo } from '../hooks/useSeo';

const C = {
  muted:   'var(--text-secondary)',
  faint:   'var(--text-muted)',
  border:  'var(--border)',
  primary: 'var(--primary)',
  serif:   "Georgia,'Times New Roman',Times,serif",
};

const S = {
  h1: {
    fontFamily: C.serif,
    fontSize: 'clamp(1.75rem,4vw,2.5rem)',
    fontWeight: 700,
    lineHeight: 1.15,
    letterSpacing: '-0.02em',
    margin: '0 0 28px 0',
    color: 'var(--text-primary)',
  },
  h2: {
    fontFamily: C.serif,
    fontSize: 'clamp(1.1rem,2.5vw,1.4rem)',
    fontWeight: 700,
    lineHeight: 1.2,
    margin: '40px 0 14px 0',
    color: 'var(--text-primary)',
  },
  p: {
    fontSize: 15,
    lineHeight: 1.78,
    color: C.muted,
    margin: '0 0 18px 0',
  },
  sep: {
    border: 'none',
    borderTop: `1px solid ${C.border}`,
    margin: '36px 0',
  },
  stepList: {
    paddingLeft: 0,
    listStyle: 'none',
    margin: '0 0 18px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
  },
  stepItem: {
    display: 'flex',
    gap: 16,
    alignItems: 'flex-start',
  },
  stepNum: {
    flexShrink: 0,
    width: 28,
    height: 28,
    borderRadius: '50%',
    border: '1px solid color-mix(in srgb, var(--primary) 45%, transparent)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 12,
    fontWeight: 600,
    color: C.primary,
    marginTop: 2,
  },
  strong: {
    color: 'var(--text-primary)',
    fontWeight: 600,
  },
};

export default function HowItWorks() {
  useSeo({
    title: 'How Drandee Works | Respects, Ranks & Discovery Feed',
    description: 'Understand how Drandee ranks creators through respects, how the discovery feed works, and how you can grow your rank by posting consistently.',
    path: '/how-it-works',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'How it works', path: '/how-it-works' }]}
      noscriptH1="How Drandee Works"
      noscriptSummary="Drandee ranks creators by the respects their posts earn. Post consistently, earn respects, and rise through 10 named levels from Newcomer to Legend."
    >
      <article aria-labelledby="hiw-h1">
        <h1 id="hiw-h1" style={S.h1}>How Drandee Works</h1>

        <p style={S.p}>
          Drandee is organised around a single mechanic: respects. Everything else —
          feed ranking, creator levels, and discovery — flows from how respects are
          given and accumulated. This page explains each part in plain language.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Posting content</h2>
        <p style={S.p}>
          Any logged-in user can post. Drandee accepts short videos, images, and
          text posts. Each post is associated with the creator's account and
          appears in the feed immediately after publication. Posts can include a
          caption and hashtags. Hashtags make posts findable through search and
          the hashtag browse page.
        </p>
        <p style={S.p}>
          There is no approval queue for standard posts. Content that violates the
          creator guidelines is subject to removal after moderation review. Creators
          can delete their own posts at any time.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>What a respect is</h2>
        <p style={S.p}>
          A respect is an appreciation signal that one user gives to a post. Any
          logged-in user can give a respect to any public post that is not their own.
          Respects are associated with the post and also credited to the creator of
          that post. They accumulate permanently — a respect given today still counts
          towards the creator's total a year from now.
        </p>
        <p style={S.p}>
          Respects are not equivalent to appreciation counts on other platforms in one
          important way: the total a creator has earned is the primary input into their
          rank. This means respects carry weight beyond the individual post.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>How the feed is ordered</h2>
        <p style={S.p}>
          The discovery feed is not a simple chronological list. Posts are ordered
          using a ranking system that weighs multiple signals. Creator rank is one
          of those signals: creators at higher ranks have increased baseline
          visibility in the feed for users who do not follow them. Recency also
          matters — a very recent post from a lower-ranked creator can outrank an
          older post from a higher-ranked one.
        </p>
        <p style={S.p}>
          The feed adapts to your activity. Posts you have already seen are
          de-prioritised so the feed stays fresh. The reels view presents posts
          in a vertically scrolling format with an experience optimised for video
          content.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Creator ranks</h2>
        <p style={S.p}>
          Every creator has a rank. There are ten levels. As a creator's total
          lifetime respects grow, their rank rises. Ranks are shown on profile
          pages and in the feed. The ten levels in order from lowest to highest are:
          Newcomer, Novice, Beginner, Intermediate, Advanced, Pro, Expert, Master,
          Icon, and Legend.
        </p>
        <p style={S.p}>
          Ranks do not decay. A creator who was once at a high level and then stops
          posting does not lose their rank, but new active creators who are earning
          respects rapidly will rise above them in feed placement.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Step by step: how to grow on Drandee</h2>
        <ol style={S.stepList} aria-label="Steps to grow on Drandee">
          {[
            ['Create an account', 'Sign in with a Google account. Complete the onboarding steps to set your username and profile information.'],
            ['Post your work', 'Upload a video, image, or write a text post. Add a caption and relevant hashtags to make it discoverable.'],
            ['Earn respects', 'Other users give respects to posts they value. Each respect increases your lifetime total and your creator rank.'],
            ['Rise through the ranks', 'As your respects grow your rank rises, increasing your baseline visibility in the discovery feed.'],
            ['Track your progress', 'The creator dashboard shows your respect count, post performance, and audience data over time.'],
          ].map(([title, body], i) => (
            <li key={i} style={S.stepItem}>
              <div style={S.stepNum} aria-hidden="true">{i + 1}</div>
              <p style={{ ...S.p, margin: 0 }}>
                <span style={S.strong}>{title}.</span>{' '}{body}
              </p>
            </li>
          ))}
        </ol>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Spotlights</h2>
        <p style={S.p}>
          The Spotlight section is a dedicated view of posts surfaced for strong
          engagement and quality signals. Spotlights highlight active creators
          across different rank levels rather than focusing exclusively on the
          largest accounts, giving newer creators an additional path to discovery.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Privacy controls</h2>
        <p style={S.p}>
          Creators can mark their account as private in Settings. Private accounts
          are excluded from the discovery feed, search results, and public indexing.
          Followers you already have can still view your posts. Public profile
          pages at <code>/u/username</code> are accessible to any visitor, including
          those without a Drandee account, unless the account is set to private.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <p style={{ ...S.p, color: C.faint, fontSize: 14, marginBottom: 0 }}>
          Related:{' '}
          <Link to="/" style={{ color: C.primary }}>Home</Link>
          {' · '}
          <Link to="/about" style={{ color: C.primary }}>About Drandee</Link>
          {' · '}
          <Link to="/creator-guidelines" style={{ color: C.primary }}>Creator guidelines</Link>
          {' · '}
          <Link to="/faq" style={{ color: C.primary }}>FAQ</Link>
        </p>
      </article>
    </PublicPageShell>
  );
}
