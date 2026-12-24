import React from 'react';
import PublicPageShell from '../components/public/PublicPageShell';
import { useSeo } from '../hooks/useSeo';

const C = {
  muted: 'var(--text-secondary)',
  border: 'var(--border)',
  primary: 'var(--primary)',
  amber: 'var(--accent-gold, #F59E0B)',
  serif: "Georgia,'Times New Roman',Times,serif",
};

const S = {
  h1: { fontFamily: C.serif, fontSize: 'clamp(1.75rem,4vw,2.5rem)', fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em', margin: '0 0 28px 0', color: 'var(--text-primary)' },
  h2: { fontFamily: C.serif, fontSize: 'clamp(1.1rem,2.5vw,1.4rem)', fontWeight: 700, lineHeight: 1.2, margin: '40px 0 14px 0', color: 'var(--text-primary)' },
  p: { fontSize: 15, lineHeight: 1.78, color: C.muted, margin: '0 0 18px 0' },
  sep: { border: 'none', borderTop: `1px solid ${C.border}`, margin: '36px 0' },
  draft: { background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 10, padding: '14px 18px', marginBottom: 32, color: C.amber, fontSize: 14, lineHeight: 1.6 },
  review: { display: 'inline', background: 'rgba(245,158,11,0.15)', color: C.amber, fontSize: 12, padding: '1px 7px', borderRadius: 4, marginLeft: 8, fontFamily: 'monospace', fontWeight: 600 },
};

export default function TermsOfService() {
  useSeo({
    title: 'Terms of Service | Drandee',
    description: 'Read the Drandee Terms of Service — the rules that govern your use of the platform.',
    path: '/terms',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Terms of Service', path: '/terms' }]}
      noscriptH1="Terms of Service"
      noscriptSummary="The terms that govern your use of Drandee."
    >
      <article>
        <div style={S.draft}>
          <strong>⚠ DRAFT — Not yet legally reviewed.</strong> This document is a working draft. It has not been reviewed by qualified legal counsel and is not legally binding. It will be replaced with final, lawyer-reviewed text before public launch. Do not rely on this document for any legal purpose.
        </div>

        <h1 style={S.h1}>Terms of Service</h1>
        <p style={{ ...S.p, fontSize: 13, color: 'var(--text-muted)' }}>Last updated: December 2026 — DRAFT</p>

        <h2 style={S.h2}>1. Acceptance of Terms</h2>
        <p style={S.p}>By accessing or using Drandee, you agree to these Terms of Service and our Privacy Policy. If you do not agree, do not use the platform.</p>

        <h2 style={S.h2}>2. Eligibility <span style={S.review}>LAWYER REVIEW — age requirement, parental consent, COPPA</span></h2>
        <p style={S.p}>You must be at least [AGE — to be confirmed] years old to use Drandee. Users under 18 require verified parental or guardian consent. The specific age threshold and consent mechanism are pending legal review.</p>

        <h2 style={S.h2}>3. Your Content <span style={S.review}>LAWYER REVIEW — IP ownership, licence grant scope</span></h2>
        <p style={S.p}><strong style={{ color: 'var(--text-primary)' }}>You retain full ownership of all content you upload to Drandee.</strong> By posting content, you grant Drandee a non-exclusive, royalty-free licence to display, distribute and promote your content through the platform. The exact scope of this licence (including sub-licensing, geographic scope, and duration) is pending legal review.</p>

        <h2 style={S.h2}>4. Prohibited Conduct <span style={S.review}>LAWYER REVIEW — enforcement provisions, penalties</span></h2>
        <p style={S.p}>You agree not to post content that violates our Community Guidelines, infringes third-party intellectual property rights, or violates applicable law. The full list of prohibited conduct and enforcement mechanisms is pending legal review.</p>

        <h2 style={S.h2}>5. Termination <span style={S.review}>LAWYER REVIEW — deletion policy, data retention</span></h2>
        <p style={S.p}>Drandee may suspend or terminate accounts that violate these Terms. You may delete your account at any time through Settings → Data & activity. The 30-day grace period, post-termination data retention, and reinstatement policy are pending legal review.</p>

        <h2 style={S.h2}>6. Limitation of Liability <span style={S.review}>LAWYER REVIEW — entire section requires qualified drafting</span></h2>
        <p style={S.p}>This section — including warranty disclaimers, limitation of liability caps, and indemnification clauses — requires qualified legal drafting and is pending review.</p>

        <h2 style={S.h2}>7. Governing Law <span style={S.review}>LAWYER REVIEW — jurisdiction, arbitration, dispute resolution</span></h2>
        <p style={S.p}>Governing law, dispute resolution, arbitration clause, and jurisdiction-specific provisions are pending legal review.</p>

        <h2 style={S.h2}>8. Copyright & DMCA <span style={S.review}>LAWYER REVIEW — designated agent, takedown procedure</span></h2>
        <p style={S.p}>Drandee respects intellectual property rights. The DMCA takedown procedure, designated agent details, and counter-notice process are pending legal review.</p>

        <hr style={S.sep} />

        <h2 style={S.h2}>9. Changes to These Terms</h2>
        <p style={S.p}>Drandee may update these Terms from time to time. Continued use of the platform after changes constitutes acceptance. We will notify users of significant changes.</p>

        <h2 style={S.h2}>10. Contact</h2>
        <p style={S.p}>For questions about these Terms, use the in-app Help & feedback form in Settings, or contact our Grievance Officer as described on the <a href="/grievance" style={{ color: C.primary }}>Grievance Officer page</a>.</p>
      </article>
    </PublicPageShell>
  );
}
