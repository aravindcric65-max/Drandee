import React from 'react';
import PublicPageShell from '../components/public/PublicPageShell';
import { useSeo } from '../hooks/useSeo';

const C = {
  muted: 'var(--text-secondary)',
  border: 'var(--border)',
  primary: 'var(--primary, #FF073A)',
  serif: "Georgia,'Times New Roman',Times,serif",
};

const S = {
  h1: { fontFamily: C.serif, fontSize: 'clamp(1.75rem,4vw,2.5rem)', fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em', margin: '0 0 28px 0', color: 'var(--text-primary)' },
  h2: { fontFamily: C.serif, fontSize: 'clamp(1.1rem,2.5vw,1.4rem)', fontWeight: 700, lineHeight: 1.2, margin: '40px 0 14px 0', color: 'var(--text-primary)' },
  p: { fontSize: 15, lineHeight: 1.78, color: C.muted, margin: '0 0 18px 0' },
  sep: { border: 'none', borderTop: `1px solid ${C.border}`, margin: '36px 0' },
  callout: { background: 'var(--bg-secondary)', border: `1px solid ${C.border}`, borderRadius: 10, padding: '14px 18px', marginBottom: 28, color: 'var(--text-primary)', fontSize: 14, lineHeight: 1.65 },
};

export default function PrivacyPolicy() {
  useSeo({
    title: 'Privacy Policy | Drandee',
    description: 'How Drandee collects, minimises, retains, and protects your personal data under the DPDP Act 2023 and international privacy safeguards.',
    path: '/privacy',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Privacy Policy', path: '/privacy' }]}
      noscriptH1="Privacy Policy"
      noscriptSummary="How Drandee collects, protects, exports, and erases your personal data."
    >
      <article>
        <h1 style={S.h1}>Privacy Policy</h1>
        <p style={{ ...S.p, fontSize: 13, color: 'var(--text-muted)' }}>Last updated: January 2027</p>

        <div style={S.callout}>
          Your data belongs to you. Drandee provides built-in consent toggles, full self-service JSON data export, and 30-day scheduled account erasure in Settings. Report privacy or security issues directly to{' '}
          <a href="mailto:security@drandee.in" style={{ color: C.primary }}>security@drandee.in</a>.
        </div>

        <h2 style={S.h2}>1. Data we collect &amp; minimisation</h2>
        <p style={S.p}>We collect only the information needed to operate Drandee: account credentials (email or phone hash, authentication identifiers), profile details you provide (name, username, bio, city/region if opted in, avatar), media and text posts you publish, engagement signals, and essential security logs (truncated IP and session metadata).</p>
        <p style={S.p}>We strip EXIF camera/GPS metadata from uploaded images by default so hidden location coordinates are not published with your photos.</p>

        <h2 style={S.h2}>2. How we use your data &amp; consent</h2>
        <p style={S.p}>We use your data to operate feeds, enforce safety and community moderation, protect accounts from brute-force and abuse, and remember your notification and wellbeing settings. Optional analytics require your explicit in-app consent and can be withdrawn at any time in Settings.</p>

        <h2 style={S.h2}>3. Data retention &amp; deletion</h2>
        <p style={S.p}>Account data is retained while your account remains active. Session and login security logs expire on a rolling operational schedule. When you request account deletion, your account is deactivated immediately and enters a 30-day grace window, after which all personal profile data and private drafts are permanently erased or anonymised.</p>

        <h2 style={S.h2}>4. Sub-processors</h2>
        <p style={S.p}>Drandee operates on trusted infrastructure providers bound by strict security controls: Firebase Authentication (identity), Neon PostgreSQL (encrypted relational data store), Supabase Storage (media delivery), Render (API compute), and Vercel (frontend delivery).</p>

        <h2 style={S.h2}>5. Cookies &amp; session security</h2>
        <p style={S.p}>Drandee uses strictly necessary storage and HttpOnly, Secure, SameSite session cookies to prevent cross-site request forgery and token theft, plus optional analytics storage only when you opt in.</p>

        <h2 style={S.h2}>6. Your rights (DPDP Act 2023 &amp; global standards)</h2>
        <p style={S.p}>You have the right to access and download a copy of your data, correct profile fields, toggle private-account protection, withdraw analytics consent, and erase your account. Exercise these directly in Settings or contact our{' '}
          <a href="/grievance" style={{ color: C.primary }}>Grievance Officer</a>.</p>

        <hr style={S.sep} />

        <h2 style={S.h2}>7. Security &amp; vulnerability disclosure</h2>
        <p style={S.p}>Read about our transport security, CSP protections, and responsible disclosure SLA on our{' '}
          <a href="/security" style={{ color: C.primary }}>Security page</a> or write to{' '}
          <a href="mailto:security@drandee.in" style={{ color: C.primary }}>security@drandee.in</a>.</p>
      </article>
    </PublicPageShell>
  );
}
