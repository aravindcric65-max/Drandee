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
  ruleList: {
    paddingLeft: 20,
    margin: '0 0 18px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    color: C.muted,
    fontSize: 15,
    lineHeight: 1.7,
  },
  reportGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: 12,
    margin: '0 0 18px 0',
  },
  reportCard: {
    background: 'rgba(255,255,255,0.03)',
    border: `1px solid ${C.border}`,
    borderRadius: 8,
    padding: '14px 16px',
  },
  reportLabel: {
    fontWeight: 600,
    fontSize: 14,
    color: 'rgba(255,255,255,0.88)',
    display: 'block',
    marginBottom: 4,
  },
  reportDesc: {
    fontSize: 13,
    color: C.muted,
    lineHeight: 1.5,
  },
};

// Real report categories from frontend/src/components/home/ReportModal.jsx
const REPORT_CATEGORIES = [
  { label: 'Spam or misleading',     desc: 'Irrelevant, unwanted, or commercial spam.' },
  { label: 'Harassment or bullying', desc: 'Targeted abuse or severe intimidation.' },
  { label: 'Hate speech',            desc: 'Slurs, racism, or attacks on protected groups.' },
  { label: 'Violence or danger',     desc: 'Graphic harm, self-injury, or dangerous acts.' },
  { label: 'Sexual content',         desc: 'Nudity or inappropriate adult material.' },
  { label: 'False information',      desc: 'Harmful misinformation or fake news.' },
];

export default function CreatorGuidelines() {
  useSeo({
    title: 'Creator Guidelines & Content Rules | Drandee Platform',
    description: 'Read the Drandee creator guidelines: what you can post, what is not allowed, how content is reported, and how moderation decisions are made.',
    path: '/creator-guidelines',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Creator guidelines', path: '/creator-guidelines' }]}
      noscriptH1="Creator Guidelines"
      noscriptSummary="Rules for posting on Drandee: be original, be respectful, follow the law. Report violations using the in-app report button."
    >
      <article aria-labelledby="guidelines-h1">
        <h1 id="guidelines-h1" style={S.h1}>Creator Guidelines</h1>

        <p style={S.p}>
          These guidelines apply to all content posted on Drandee — videos, images,
          text posts, captions, and comments. They exist to keep the platform a
          place where genuine creative work can be discovered and appreciated
          without interference from harmful, abusive, or dishonest material.
        </p>
        <p style={S.p}>
          By creating an account and posting on Drandee, you agree to follow these
          rules. Content that violates them is subject to removal. Accounts with
          severe or repeated violations may be suspended or permanently banned.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>What you can post</h2>
        <p style={S.p}>
          Drandee is built for original creative work. This includes short videos,
          photographs, illustrations, designs, written pieces, tutorials, and
          thoughtful commentary. If you made the work yourself, or hold the clear
          rights to publish it, it belongs on the platform.
        </p>
        <ul style={S.ruleList}>
          <li>Original videos, images, and text posts you have created yourself.</li>
          <li>Collaborative work where every contributor has agreed to publication.</li>
          <li>Covers, remixes, and derivative works where you hold or have licensed the necessary rights.</li>
          <li>Commentary, criticism, or educational posts that qualify as fair use under applicable law.</li>
        </ul>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>What is not allowed</h2>
        <p style={S.p}>
          The following types of content are prohibited across posts, reels,
          comments, and user profiles, and will be removed when identified or
          reported:
        </p>
        <ul style={S.ruleList}>
          <li><strong style={{ color: 'rgba(255,255,255,0.88)' }}>Spam and misleading content.</strong> Repetitive, commercial, or deceptive posts designed to manipulate discovery ranking or mislead viewers.</li>
          <li><strong style={{ color: 'rgba(255,255,255,0.88)' }}>Harassment and bullying.</strong> Targeted abuse, threats, intimidation, or coordinated hostility aimed at an individual.</li>
          <li><strong style={{ color: 'rgba(255,255,255,0.88)' }}>Hate speech.</strong> Slurs, dehumanisation, or attacks directed at people based on race, religion, gender, sexual orientation, disability, or other protected characteristics.</li>
          <li><strong style={{ color: 'rgba(255,255,255,0.88)' }}>Violence and dangerous acts.</strong> Graphic violence, encouragement of self-harm, or depictions of dangerous acts likely to cause real-world injury.</li>
          <li><strong style={{ color: 'rgba(255,255,255,0.88)' }}>Sexual content.</strong> Nudity, sexually explicit imagery, or adult material unsuitable for a general audience.</li>
          <li><strong style={{ color: 'rgba(255,255,255,0.88)' }}>False information.</strong> Demonstrably fabricated claims presented as fact, especially where they risk real-world harm.</li>
          <li><strong style={{ color: 'rgba(255,255,255,0.88)' }}>Copyright infringement.</strong> Re-uploading music, video clips, artwork, or another creator's posts without permission or valid rights.</li>
          <li><strong style={{ color: 'rgba(255,255,255,0.88)' }}>Illegal content.</strong> Any material that violates applicable local, national, or international law.</li>
        </ul>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>How to report content</h2>
        <p style={S.p}>
          If you see a post, reel, or profile that violates these guidelines, use
          the in-app report option. Open the menu on any post and select
          &ldquo;Report&rdquo;. You will be asked to choose one of the six report
          categories below so the review team receives clear context:
        </p>
        <div style={S.reportGrid} role="list" aria-label="Report categories">
          {REPORT_CATEGORIES.map(cat => (
            <div key={cat.label} style={S.reportCard} role="listitem">
              <span style={S.reportLabel}>{cat.label}</span>
              <span style={S.reportDesc}>{cat.desc}</span>
            </div>
          ))}
        </div>
        <p style={S.p}>
          You must be signed in with a Drandee account to submit a report. To
          prevent duplicate submissions and abuse of the reporting tool, each
          account can submit one report per item, and reporting frequency is
          rate-limited. You can also report reels from the Reels player and report
          accounts directly from their profile menu.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>How moderation works</h2>
        <p style={S.p}>
          Submitted reports enter a moderation queue for review. Posts or reels
          that clearly violate these guidelines are removed and marked so they no
          longer appear in public feeds, search, or shared previews. Reporters
          remain anonymous to the account being reported.
        </p>
        <p style={S.p}>
          Accounts with a pattern of confirmed violations — particularly harassment,
          hate speech, severe spam, or repeated copyright infringement — may face
          account restrictions or a permanent ban. Banned accounts are excluded from
          discovery feeds, profile previews, and search.
        </p>

        <hr style={S.sep} aria-hidden="true" />

        <h2 style={S.h2}>Your responsibilities as a creator</h2>
        <ul style={S.ruleList}>
          <li>Only publish work you created or have the right to share.</li>
          <li>Use accurate captions and relevant hashtags rather than unrelated trending tags.</li>
          <li>Do not impersonate other creators, public figures, or organisations.</li>
          <li>Do not attempt to artificially inflate respects or abuse reporting tools.</li>
          <li>Do not share another person's private information without consent, and use privacy controls in Settings if you want your own account restricted to approved followers.</li>
        </ul>

        <hr style={S.sep} aria-hidden="true" />

        <p style={{ ...S.p, color: C.faint, fontSize: 14, marginBottom: 0 }}>
          Related:{' '}
          <Link to="/" style={{ color: C.primary }}>Home</Link>
          {' · '}
          <Link to="/about" style={{ color: C.primary }}>About Drandee</Link>
          {' · '}
          <Link to="/how-it-works" style={{ color: C.primary }}>How it works</Link>
          {' · '}
          <Link to="/faq" style={{ color: C.primary }}>FAQ</Link>
        </p>
      </article>
    </PublicPageShell>
  );
}
