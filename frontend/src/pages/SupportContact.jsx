import React from 'react';
import PublicPageShell from '../components/public/PublicPageShell';
import { useSeo } from '../hooks/useSeo';

const C = {
  muted: 'var(--text-secondary)',
  border: 'var(--border)',
  primary: 'var(--primary)',
  serif: "Georgia,'Times New Roman',Times,serif",
};

const S = {
  h1: { fontFamily: C.serif, fontSize: 'clamp(1.75rem,4vw,2.5rem)', fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em', margin: '0 0 28px 0', color: 'var(--text-primary)' },
  h2: { fontFamily: C.serif, fontSize: 'clamp(1.1rem,2.5vw,1.4rem)', fontWeight: 700, lineHeight: 1.2, margin: '40px 0 14px 0', color: 'var(--text-primary)' },
  p: { fontSize: 15, lineHeight: 1.78, color: C.muted, margin: '0 0 18px 0' },
  sep: { border: 'none', borderTop: `1px solid ${C.border}`, margin: '36px 0' },
};

export default function SupportContact() {
  useSeo({
    title: 'Help & Support | Drandee',
    description: 'Get help with Drandee. Contact our support team or Grievance Officer.',
    path: '/support',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Help & Support', path: '/support' }]}
      noscriptH1="Help & Support"
      noscriptSummary="Get help with Drandee."
    >
      <article>
        <h1 style={S.h1}>Help & Support</h1>

        <p style={S.p}>The fastest way to get help is through the <strong style={{ color: 'var(--text-primary)' }}>in-app feedback form</strong>. Go to Settings → Help & feedback while logged in.</p>

        <h2 style={S.h2}>Response Time</h2>
        <p style={S.p}>We aim to respond within 48 hours. For legal notices and formal complaints, contact the <a href="/grievance" style={{ color: C.primary }}>Grievance Officer</a>.</p>

        <h2 style={S.h2}>Email</h2>
        <p style={S.p}><a href="mailto:appdrandee@gmail.com" style={{ color: C.primary }}>appdrandee@gmail.com</a></p>

        <h2 style={S.h2}>Safety concerns</h2>
        <p style={S.p}>To report unsafe content or behaviour, use the in-app Report button on any post or profile, or write to <a href="mailto:appdrandee@gmail.com" style={{ color: C.primary }}>appdrandee@gmail.com</a>.</p>
      </article>
    </PublicPageShell>
  );
}
