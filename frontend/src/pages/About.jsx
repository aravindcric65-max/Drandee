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
};

export default function About() {
  useSeo({
    title: 'About Drandee | Creator Discovery Ranked by Respect',
    description: 'Learn what Drandee is, why it was built, and how a respect-based ranking system puts genuine creative skill at the centre of discovery.',
    path: '/about',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'About', path: '/about' }]}
      noscriptH1="About Drandee"
      noscriptSummary="Drandee is a creator discovery platform where rank is earned through respect, not follower counts."
    >
      <article aria-labelledby="about-h1">
        <h1 id="about-h1" style={S.h1}>About Drandee</h1>

        <p style={S.p}>
          Drandee is a creator discovery platform. It was built around a single question:
          what if the feed ranked creators by the quality and consistency of their work
          rather than by how many followers they already had?
        </p>
        <p style={S.p}>
          On most social platforms, early movers and large existing audiences compound
          their advantage over time. Someone who joined years ago with an established
          audience shows up first by default, regardless of whether their recent work is
          better than work published by someone who joined this week. New creators often
          spend months posting into silence before a recommendation system notices them,
          and viewers rarely see strong work from smaller accounts unless it is promoted
          or reshared externally. Drandee is built to reverse that priority so discovery
          starts with the work itself.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>The ranking idea</h2>
        <p style={S.p}>
          Every creator on Drandee has a rank. Ranks are determined by the total number
          of respects — a form of appreciation other users give to individual posts — a
          creator has earned across their lifetime on the platform. Respects accumulate
          and do not decay. As they grow, the creator's rank rises through ten named
          levels, starting at Newcomer and advancing through Novice, Beginner,
          Intermediate, Advanced, Pro, Expert, Master, Icon, and Legend.
        </p>
        <p style={S.p}>
          Rank directly informs feed placement alongside recency and viewer engagement.
          Creators who consistently earn respects from the community appear more
          prominently in the discovery feed for viewers who have not yet followed them.
          The practical effect is that consistent creators who produce work people
          genuinely value rise over time, independent of when they created their
          account or how large their off-platform following might be.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Formats and discovery tools</h2>
        <p style={S.p}>
          Drandee supports three core post formats: short videos, image posts, and text
          posts. You can save drafts while preparing a post and publish whenever your
          work is ready. Viewers can browse the main discovery feed, switch to the
          full-screen vertical Reels player for video posts, or explore the Spotlight
          section for curated standout posts from across the platform.
        </p>
        <p style={S.p}>
          Posts can be discovered through keyword search and hashtag pages, making it
          straightforward to follow topics, formats, or emerging voices in a specific
          creative niche. Viewers can also bookmark posts to revisit later, leave
          comments, follow creators they want to keep up with, and share public post
          links outside the platform.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Tools for creators</h2>
        <p style={S.p}>
          Creators have access to dedicated analytics pages inside their creator
          dashboard, including an overview dashboard, top-performing post breakdowns,
          and audience engagement insights. Rather than guessing which posts resonated,
          creators can review views, respects, comments, and follower activity across
          their published work in one place.
        </p>
        <p style={S.p}>
          Notifications keep creators updated when viewers give respects, comment on
          posts, or follow their profile. Profile pages bring together a creator's bio,
          current rank badge, published posts, and shareable public link or profile QR
          view so creators can point people directly to their body of work.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Accounts and privacy</h2>
        <p style={S.p}>
          Signing in with a Google account gives you a free Drandee account, followed by
          a short onboarding flow to choose your username and set up your profile. A free
          account is required to upload posts, give respects, comment, follow creators,
          bookmark posts, and use the full discovery feed.
        </p>
        <p style={S.p}>
          Public creator profile pages at <code>/u/username</code>, public hashtag
          pages, and shared post links are accessible without signing in. Creators who
          prefer a smaller audience can switch their account to private in Settings.
          Private accounts are excluded from public discovery feeds, search results,
          and search-engine indexing, leaving their posts visible only to approved
          followers.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Where Drandee is going</h2>
        <p style={S.p}>
          Drandee is in active development, with the core discovery feed, Reels player,
          respect-based rank system, moderation reporting, and creator analytics running
          in production. New creator capabilities and refinements to discovery continue
          to roll out incrementally. The guiding principle remains unchanged: the feed
          should reflect genuine creative output and community respect rather than
          paid placement or legacy follower counts.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <p style={{ ...S.p, color: C.faint, fontSize: 14, marginBottom: 0 }}>
          Related:{' '}
          <Link to="/" style={{ color: C.primary }}>Home</Link>
          {' · '}
          <Link to="/how-it-works" style={{ color: C.primary }}>How it works</Link>
          {' · '}
          <Link to="/creator-guidelines" style={{ color: C.primary }}>Creator guidelines</Link>
          {' · '}
          <Link to="/faq" style={{ color: C.primary }}>FAQ</Link>
        </p>

        <hr style={S.sep} />

        <h2 style={S.h2}>The founder</h2>
        <p style={S.p}>
          Drandee was started by a creator who saw talented people being ignored because algorithms reward engagement, not quality.
          The goal is simple: build a platform where the best content rises regardless of follower count.
        </p>
        {/* TODO: founder to provide LinkedIn URL */}
        {/* TODO: founder to provide X (Twitter) URL */}
        {/* TODO: founder to provide Instagram handle */}
        <p style={{ ...S.p, fontSize: 13, color: 'rgba(255,255,255,0.4)' }}>
          {/* Social links will appear here once provided — do not add placeholder links. */}
        </p>

        <hr style={S.sep} />

        <h2 style={S.h2}>Contact & support</h2>
        <p style={S.p}>
          For feedback, bug reports, and general support: <a href="mailto:appdrandee@gmail.com" style={{ color: 'var(--text-link, var(--primary))' }}>appdrandee@gmail.com</a>.
          For formal complaints under Indian law, see the <a href="/grievance" style={{ color: 'var(--text-link, var(--primary))' }}>Grievance Officer</a> page.
        </p>
      </article>
    </PublicPageShell>
  );
}
