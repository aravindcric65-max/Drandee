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

export default function GrievanceOfficer() {
  useSeo({
    title: 'Grievance Officer | Drandee',
    description: "Contact the Drandee Grievance Officer for complaints and legal notices under Indian IT Rules 2021 and DPDP Act 2023.",
    path: '/grievance',
  });

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Grievance Officer', path: '/grievance' }]}
      noscriptH1="Grievance Officer"
      noscriptSummary="Contact the Drandee Grievance Officer."
    >
      <article>
        <div style={S.draft}>
          ⚠ DRAFT — Contact details and designation are pending confirmation. This page structure is required under India's IT (Intermediary Guidelines) Rules 2021 and DPDP Act 2023.
        </div>

        <h1 style={S.h1}>Grievance Officer</h1>

        <p style={S.p}>Under Rule 3(2) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021 and the Digital Personal Data Protection Act 2023, Drandee has designated a Grievance Officer to address complaints and concerns from users in India.</p>

        <h2 style={S.h2}>Contact Details <span style={S.review}>TO BE CONFIRMED before launch</span></h2>
        <p style={S.p}>
          <strong style={{ color: 'var(--text-primary)' }}>Name:</strong> [Grievance Officer Name — to be provided]<br />
          <strong style={{ color: 'var(--text-primary)' }}>Designation:</strong> Grievance Officer, Drandee<br />
          <strong style={{ color: 'var(--text-primary)' }}>Email:</strong> <a href="mailto:appdrandee@gmail.com" style={{ color: C.primary }}>appdrandee@gmail.com</a><br />
          <strong style={{ color: 'var(--text-primary)' }}>Registered Address:</strong> [Registered address — to be confirmed by legal counsel]<br />
          <strong style={{ color: 'var(--text-primary)' }}>Response Time:</strong> We aim to respond within 48 hours for general queries. For formal legal complaints under IT Rules 2021, we target resolution within 15 days as required by law.
        </p>
        <p style={S.p}>
          Note: Formal legal notices should be sent by email to appdrandee@gmail.com with the subject line "Grievance Notice — [brief description]".
        </p>

        <h2 style={S.h2}>How to Submit a Complaint</h2>
        <p style={S.p}>You may submit a complaint by: (1) emailing the Grievance Officer at the address above; or (2) using the in-app Report or Help & feedback form in Settings. Please include your registered email address, a clear description of the complaint, and any supporting evidence.</p>

        <h2 style={S.h2}>Scope</h2>
        <p style={S.p}>The Grievance Officer handles complaints related to: content moderation decisions, account actions, data privacy requests, copyright or intellectual property disputes, and any other grievances related to Drandee's services.</p>
      </article>
    </PublicPageShell>
  );
}
