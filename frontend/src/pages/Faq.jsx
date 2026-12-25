import React, { useState, useCallback } from 'react';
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
  intro: {
    fontSize: 15,
    lineHeight: 1.78,
    color: C.muted,
    margin: '0 0 36px 0',
  },
  sep: {
    border: 'none',
    borderTop: `1px solid ${C.border}`,
    margin: '36px 0',
  },
  group: {
    marginBottom: 40,
  },
  groupHeading: {
    fontFamily: C.serif,
    fontSize: 'clamp(1rem,2.2vw,1.2rem)',
    fontWeight: 700,
    color: 'var(--text-primary)',
    margin: '0 0 16px 0',
    paddingBottom: 10,
    borderBottom: `1px solid ${C.border}`,
  },
};

// ── FAQ DATA — single source for both visible DOM and FAQPage JSON-LD ─────────
const FAQ_GROUPS = [
  {
    group: 'Getting started',
    items: [
      {
        q: 'What is Drandee?',
        a: 'Drandee is a creator discovery platform. It ranks creators by the total respects their posts have earned, so the feed surfaces people whose work is genuinely valued rather than whoever already has the largest following.',
      },
      {
        q: 'Is Drandee free to use?',
        a: 'Yes. Creating an account, posting videos, images, or text, browsing the feed, and giving respects are all free. There are no paid subscriptions or paid promotion tiers on the platform.',
      },
      {
        q: 'How do I create an account?',
        a: 'Visit drandee.in and choose Join as a Creator to sign in with your Google account. Once signed in, you complete a short onboarding flow to choose your username and set up your profile.',
      },
      {
        q: 'What can I post on Drandee?',
        a: 'You can post short videos, images, and text posts, and save work as drafts before publishing. Each post can include a caption and hashtags. All uploads must be original work or content you have clear rights to share under the Creator Guidelines.',
      },
    ],
  },
  {
    group: 'Respects and ranks',
    items: [
      {
        q: 'What is a respect?',
        a: 'A respect is an appreciation signal you give to a post. Any logged-in user can give a respect to any public post that is not their own. Respects are permanent — they accumulate over time and directly contribute to the creator\'s lifetime rank.',
      },
      {
        q: 'What are creator ranks?',
        a: 'Every creator has a rank determined by their total lifetime respects. There are ten named levels in order from lowest to highest: Newcomer, Novice, Beginner, Intermediate, Advanced, Pro, Expert, Master, Icon, and Legend. Higher ranks increase your baseline visibility in the discovery feed.',
      },
      {
        q: 'Can my rank go down?',
        a: 'No. Ranks do not decay over time, so you never lose a rank level you have earned. However, newer active creators who are earning respects quickly can rank higher in recent feed placement, so staying active keeps your work visible.',
      },
      {
        q: 'How does respect count affect what I see in the feed?',
        a: 'The discovery feed weighs multiple signals, including creator rank, post recency, and engagement, while de-prioritising posts you have already seen. Higher-ranked creators gain greater baseline reach among viewers who do not yet follow them, while fresh posts from newer creators can still break through.',
      },
    ],
  },
  {
    group: 'Discovery, Reels, and analytics',
    items: [
      {
        q: 'What is the difference between the Feed, Reels, and Spotlight?',
        a: 'The main Feed displays videos, images, and text posts in a scrollable stream. Reels opens a full-screen vertical video player tailored for short-form video watching. Spotlight highlights notable posts selected by platform engagement and quality signals across creator ranks.',
      },
      {
        q: 'How can viewers find my posts through search and hashtags?',
        a: 'Adding relevant hashtags to your captions links your post to dedicated hashtag pages, and keywords in captions or profile details make your work discoverable through Search. Public hashtag pages can also be viewed directly.',
      },
      {
        q: 'What does the creator dashboard show?',
        a: 'Signed-in creators have access to the Creator Dashboard, Analytics, Top Posts, and Audience views. These pages show how your posts are performing over time, including views, respects earned, top-performing posts, and audience activity.',
      },
    ],
  },
  {
    group: 'Privacy and account',
    items: [
      {
        q: 'Can I make my account private?',
        a: 'Yes. You can switch your account to private in Settings. Private accounts are excluded from the discovery feed, search results, public link previews, and search-engine sitemaps. Users who already follow you can still view your posts.',
      },
      {
        q: 'Are my profile pages visible to people without an account?',
        a: 'Public profile pages at drandee.in/u/username and shared public post links are visible to anyone, including visitors who are not signed in, as long as your account is not set to private. Interactive actions such as giving a respect or following prompt visitors to sign in.',
      },
      {
        q: 'How do I delete my account?',
        a: 'Account deletion is available inside Settings once you are signed in. Deleting your account removes your profile, posts, and associated account data from the platform.',
      },
    ],
  },
  {
    group: 'Reporting and moderation',
    items: [
      {
        q: 'How do I report a post or account?',
        a: 'Open the menu on any post and select "Report", then pick the closest category: Spam or misleading, Harassment or bullying, Hate speech, Violence or danger, Sexual content, or False information. You can also report reels or user profiles directly while signed in.',
      },
      {
        q: 'What happens after I report content?',
        a: 'Submitted reports enter a moderation queue. Content that violates the Creator Guidelines is removed from feeds, search, and public previews. Your identity as the reporter is not shown to the person who posted the content.',
      },
    ],
  },
  {
    group: 'Support and contact',
    items: [
      {
        q: 'How can I contact support?',
        a: 'Use the in-app feedback form (a free account is required to send feedback). You can find the feedback option inside the app after signing in.',
      },
      {
        q: 'Where can I learn more about how the platform works?',
        a: 'Read the How Drandee Works page for a full plain-language overview of posting, respects, the ten creator ranks, and how the discovery feed orders content.',
      },
    ],
  },
];

function buildFaqJsonLd() {
  const mainEntity = FAQ_GROUPS.flatMap(g =>
    g.items.map(item => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    }))
  );
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity,
  }).replace(/</g, '\\u003c');
}

function AccordionItem({ question, answer, isOpen, onToggle, id }) {
  return (
    <div style={{ borderBottom: `1px solid ${C.border}` }}>
      <button
        id={`faq-btn-${id}`}
        type="button"
        aria-expanded={isOpen}
        aria-controls={`faq-answer-${id}`}
        onClick={onToggle}
        style={{
          width: '100%',
          textAlign: 'left',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          padding: '16px 0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          color: 'var(--text-primary)',
          fontSize: 15,
          fontWeight: 500,
          lineHeight: 1.4,
          minHeight: 44,
        }}
      >
        <span>{question}</span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          style={{
            flexShrink: 0,
            transition: 'transform 160ms ease',
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        >
          <path d="M3 6l5 5 5-5" stroke="var(--text-muted)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {/* Answer text stays in DOM when collapsed */}
      <div
        id={`faq-answer-${id}`}
        role="region"
        aria-labelledby={`faq-btn-${id}`}
        style={{
          overflow: 'hidden',
          maxHeight: isOpen ? '600px' : '0',
          opacity: isOpen ? 1 : 0,
          transition: 'max-height 200ms ease, opacity 180ms ease',
        }}
      >
        <p
          style={{
            fontSize: 14,
            lineHeight: 1.78,
            color: C.muted,
            margin: '0 0 16px 0',
            paddingRight: 28,
          }}
        >
          {answer}
        </p>
      </div>
    </div>
  );
}

export default function Faq() {
  useSeo({
    title: 'Drandee FAQ | Accounts, Ranks, Respects & Support Help',
    description: 'Answers to common questions about Drandee: accounts, respects, creator ranks, the discovery feed, privacy, reporting, and how to contact support.',
    path: '/faq',
  });

  const [openIndex, setOpenIndex] = useState(null);

  const toggleItem = useCallback((flatIdx) => {
    setOpenIndex(prev => (prev === flatIdx ? null : flatIdx));
  }, []);

  const faqJsonLd = buildFaqJsonLd();

  let flatIdx = 0;
  const sections = FAQ_GROUPS.map(group => ({
    group: group.group,
    items: group.items.map(item => ({ ...item, flatIdx: flatIdx++ })),
  }));

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'FAQ', path: '/faq' }]}
      noscriptH1="Drandee FAQ"
      noscriptSummary="Common questions about Drandee: accounts, respects, creator ranks, the discovery feed, privacy, reporting, and how to contact support."
    >
      {/* FAQPage JSON-LD — generated from FAQ_GROUPS */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: faqJsonLd }}
      />

      <article aria-labelledby="faq-h1">
        <h1 id="faq-h1" style={S.h1}>Drandee FAQ</h1>
        <p style={S.intro}>
          Common questions about how Drandee works, creator ranks, respects,
          discovery tools, privacy, reporting, and how to get support.
        </p>

        <nav aria-label="Jump to FAQ section" style={{ marginBottom: 36 }}>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
            {sections.map(s => (
              <li key={s.group}>
                <a
                  href={`#faq-group-${s.group.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  style={{ color: C.primary, fontSize: 13, textDecoration: 'none' }}
                >
                  {s.group}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {sections.map(section => {
          const slug = section.group.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          return (
            <section
              key={section.group}
              style={S.group}
              id={`faq-group-${slug}`}
              aria-labelledby={`faq-sec-${slug}`}
            >
              <h2 id={`faq-sec-${slug}`} style={S.groupHeading}>
                {section.group}
              </h2>
              {section.items.map(item => (
                <AccordionItem
                  key={item.flatIdx}
                  id={item.flatIdx}
                  question={item.q}
                  answer={item.a}
                  isOpen={openIndex === item.flatIdx}
                  onToggle={() => toggleItem(item.flatIdx)}
                />
              ))}
            </section>
          );
        })}

        <hr style={S.sep} aria-hidden="true" />

        <p style={{ fontSize: 14, lineHeight: 1.7, color: C.faint, marginBottom: 0 }}>
          Related:{' '}
          <Link to="/" style={{ color: C.primary }}>Home</Link>
          {' · '}
          <Link to="/about" style={{ color: C.primary }}>About Drandee</Link>
          {' · '}
          <Link to="/how-it-works" style={{ color: C.primary }}>How it works</Link>
          {' · '}
          <Link to="/creator-guidelines" style={{ color: C.primary }}>Creator guidelines</Link>
        </p>
      </article>
    </PublicPageShell>
  );
}
