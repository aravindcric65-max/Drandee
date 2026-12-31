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

export default function PrivacyPolicy() {
  useSeo({
    title: 'Privacy Policy | Drandee',
    description: 'Read the Drandee Privacy Policy — how we collect, use and protect your data.',
    path: '/privacy',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Privacy Policy', path: '/privacy' }]}
      noscriptH1="Privacy Policy"
      noscriptSummary="How Drandee collects, uses and protects your data."
    >
      <article>
        <div style={S.draft}>
          <strong>⚠ DRAFT — Not yet legally reviewed.</strong> This document is a working draft. It has not been reviewed by qualified legal counsel and is not legally binding. It will be replaced with final, lawyer-reviewed text before public launch. Do not rely on this document for any legal purpose.
        </div>

        <h1 style={S.h1}>Privacy Policy</h1>
        <p style={{ ...S.p, fontSize: 13, color: 'var(--text-muted)' }}>Last updated: December 2026 — DRAFT</p>

        <p style={S.p}>The data controller for Drandee is [Company/Individual name, registered address — to be confirmed by legal counsel].</p>

        <h2 style={S.h2}>1. What data we collect</h2>
        <p style={S.p}>We collect the following categories of data: name and display name, email address, profile information (bio, city, birthday, profile picture), posts and content you upload, interactions (respects, comments, saves, follows), usage data (pages visited, features used, session duration), and device information (device type, operating system, browser).</p>

        <h2 style={S.h2}>2. How we use your data</h2>
        <p style={S.p}>We use your data to: provide and improve the Drandee platform, personalise your feed and recommendations, ensure platform safety and prevent abuse, generate anonymised analytics to understand usage patterns, and communicate with you about your account.</p>

        <h2 style={S.h2}>3. Data retention <span style={S.review}>LAWYER REVIEW — specific retention periods per category</span></h2>
        <p style={S.p}>Specific retention periods for each category of personal data are pending legal review. When you delete your account, your data enters a 30-day grace period before permanent deletion. After 30 days, all personally identifiable data is erased.</p>

        <h2 style={S.h2}>4. Third-party services <span style={S.review}>LAWYER REVIEW — Firebase, Supabase, Neon, Render, Redis processor list, DPAs</span></h2>
        <p style={S.p}>Drandee uses third-party services including Firebase (authentication), Supabase Storage (media hosting), Neon (database), Render (hosting), and Redis (caching). The complete processor list, Data Processing Agreements, and sub-processor disclosure are pending legal review.</p>

        <h2 style={S.h2}>5. Cookies <span style={S.review}>LAWYER REVIEW — cookie policy, consent mechanism</span></h2>
        <p style={S.p}>Drandee uses cookies and similar technologies. The full cookie policy, consent mechanism, and opt-out options are pending legal review.</p>

        <h2 style={S.h2}>6. Your rights <span style={S.review}>LAWYER REVIEW — GDPR/DPDP Act rights: access, erasure, portability, objection</span></h2>
        <p style={S.p}>Depending on your jurisdiction, you may have rights including: the right to access your data, the right to erasure (deletion), the right to data portability, and the right to object to processing. The specific rights applicable to your jurisdiction under GDPR, DPDP Act 2023, and other applicable laws are pending legal review. To exercise your rights, use the in-app Data & activity section in Settings or contact our Grievance Officer.</p>

        <h2 style={S.h2}>7. Children's privacy <span style={S.review}>LAWYER REVIEW — COPPA compliance</span></h2>
        <p style={S.p}>Drandee is not intended for children under a minimum age [to be confirmed by legal counsel]. COPPA compliance and child-safety provisions are pending legal review.</p>

        <h2 style={S.h2}>8. Cross-border transfers <span style={S.review}>LAWYER REVIEW — adequacy decisions, SCCs</span></h2>
        <p style={S.p}>Your data may be processed in countries outside your jurisdiction. The legal basis for such transfers, including adequacy decisions and Standard Contractual Clauses (SCCs), is pending legal review.</p>

        <hr style={S.sep} />

        <h2 style={S.h2}>9. Contact the data controller</h2>
        <p style={S.p}>For privacy queries, use the in-app Help & feedback form in Settings, or contact the <a href="/grievance" style={{ color: C.primary }}>Grievance Officer</a>.</p>

        <h2 style={S.h2}>10. Changes to this policy</h2>
        <p style={S.p}>Drandee may update this Privacy Policy from time to time. Continued use of the platform after changes constitutes acceptance. We will notify users of significant changes.</p>
      </article>
    </PublicPageShell>
  );
}
