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
  h1: { fontFamily: C.serif, fontSize: 'clamp(1.75rem,4vw,2.5rem)', fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em', margin: '0 0 24px 0', color: 'var(--text-primary)' },
  h2: { fontFamily: C.serif, fontSize: 'clamp(1.1rem,2.5vw,1.35rem)', fontWeight: 700, lineHeight: 1.25, margin: '34px 0 12px 0', color: 'var(--text-primary)' },
  p: { fontSize: 15, lineHeight: 1.75, color: C.muted, margin: '0 0 16px 0' },
  card: { background: 'var(--bg-secondary)', border: `1px solid ${C.border}`, borderRadius: 12, padding: '16px 20px', marginBottom: 24 },
};

export default function Security() {
  useSeo({
    title: 'Security & Responsible Disclosure | Drandee',
    description: 'Drandee security practices, data protection architecture, DPDP Act compliance, and responsible vulnerability disclosure policy.',
    path: '/security',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Security', path: '/security' }]}
      noscriptH1="Drandee Security"
      noscriptSummary="How Drandee protects accounts, media, and user data, and how to report vulnerabilities."
    >
      <article>
        <h1 style={S.h1}>Security &amp; Transparency</h1>
        <p style={S.p}>
          Drandee is engineered with defence-in-depth aligned to OWASP ASVS Level 2 and the Digital Personal Data Protection (DPDP) Act 2023.
        </p>

        <div style={S.card}>
          <strong style={{ color: 'var(--text-primary)', display: 'block', marginBottom: 6 }}>
            Report a Security Vulnerability
          </strong>
          <p style={{ ...S.p, margin: 0 }}>
            Email <a href="mailto:security@drandee.in" style={{ color: C.primary }}>security@drandee.in</a> with reproduction steps.
            We acknowledge valid reports within <strong>48 hours</strong>, triage within <strong>5 business days</strong>, and remediate critical issues within <strong>24 hours</strong>.
          </p>
        </div>

        <h2 style={S.h2}>Account &amp; Session Protection</h2>
        <p style={S.p}>
          Passwords are checked against common breach dictionaries and hashed with bcrypt. Sessions use short-lived signed tokens paired with rotating HttpOnly, Secure cookies with automatic reuse detection and immediate server-side revocation on password change or sign-out.
        </p>

        <h2 style={S.h2}>Upload Isolation &amp; Privacy by Default</h2>
        <p style={S.p}>
          Uploaded media undergoes strict magic-byte, dimension, and polyglot signature verification; active scripting formats like SVG and HTML are blocked; and EXIF camera/GPS metadata is stripped automatically before public storage.
        </p>

        <h2 style={S.h2}>Transport &amp; Browser Hardening</h2>
        <p style={S.p}>
          All traffic is enforced over HTTPS with HSTS preloading, strict Content Security Policy (CSP), X-Frame-Options: DENY, Referrer-Policy, and PII redaction across server logs.
        </p>
      </article>
    </PublicPageShell>
  );
}
