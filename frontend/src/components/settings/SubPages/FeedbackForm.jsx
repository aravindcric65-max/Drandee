import React, { useState } from 'react';
import { apiCall } from '../../../utils/apiCall';

// Backend valid categories: bug | feature | complaint | suggestion | other
const CATEGORIES = [
  { value: 'bug',        label: 'Bug report' },
  { value: 'feature',    label: 'Feature request' },
  { value: 'complaint',  label: 'Content issue' },
  { value: 'suggestion', label: 'Account issue' },
  { value: 'other',      label: 'Other' },
];

const SUPPORT_EMAIL = 'appdrandee@gmail.com';

export default function FeedbackForm({ defaultCategory = 'bug', title = 'Help & feedback' }) {
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [cat, setCat] = useState(defaultCategory);
  const [status, setStatus] = useState('idle'); // idle | submitting | success | error | rate_limited
  const [refId, setRefId] = useState(null);

  const canSubmit = subject.trim().length > 0 && description.trim().length > 0 && status !== 'submitting';

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setStatus('submitting');
    const res = await apiCall('/feedback', 'POST', {
      category: cat,
      subject: subject.trim().slice(0, 120),
      description: description.trim().slice(0, 500),
    });
    if (res.success) {
      setRefId(res.feedback?.id ?? null);
      setStatus('success');
    } else if (res.status === 429) {
      setStatus('rate_limited');
    } else {
      setStatus('error');
    }
  };

  const inputCls = "w-full bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl px-4 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--primary)]/30";

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-[600px] mx-auto">
        <h2 className="text-[20px] font-semibold text-[var(--text-primary)] mb-1">{title}</h2>
        <p className="text-[14px] text-[var(--text-secondary)] mb-6">
          We review every message. We'll follow up at <a href={`mailto:${SUPPORT_EMAIL}`} className="text-[var(--primary)]">{SUPPORT_EMAIL}</a> if needed.
        </p>

        {status === 'success' && (
          <div className="p-5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] space-y-2">
            <p className="text-[16px] font-semibold text-[var(--text-primary)]">✓ Feedback received</p>
            <p className="text-[14px] text-[var(--text-secondary)]">
              Thanks — we got your message. We'll review it and respond to{' '}
              <span className="text-[var(--text-primary)]">{SUPPORT_EMAIL}</span> if needed.
            </p>
            {refId && (
              <p className="text-[13px] text-[var(--text-muted)] mt-1">
                Reference: <span className="font-mono text-[var(--text-secondary)]">#{refId}</span>
              </p>
            )}
            <button
              onClick={() => { setStatus('idle'); setSubject(''); setDescription(''); setRefId(null); }}
              className="mt-3 text-[13px] text-[var(--primary)] underline-offset-2 hover:underline"
            >
              Send another message
            </button>
          </div>
        )}

        {status === 'rate_limited' && (
          <div className="p-4 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/20 text-[var(--error)] text-[14px]">
            You've sent several messages recently. Please wait a few minutes before trying again.
          </div>
        )}

        {(status === 'idle' || status === 'submitting' || status === 'error') && (
          <>
            <div className="space-y-3 mb-4">
              <select
                value={cat}
                onChange={e => setCat(e.target.value)}
                className={inputCls}
              >
                {CATEGORIES.map(c => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>

              <input
                type="text"
                value={subject}
                onChange={e => setSubject(e.target.value)}
                maxLength={120}
                placeholder="Subject (e.g. Can't upload video)"
                className={inputCls}
              />

              <div>
                <textarea
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  maxLength={500}
                  rows={5}
                  placeholder="Describe the issue or suggestion in detail…"
                  className={`${inputCls} resize-none`}
                />
                <div className="flex justify-between mt-1">
                  <span className="text-[12px] text-[var(--text-muted)]">{description.length}/500</span>
                  {status === 'error' && (
                    <span className="text-[12px] text-[var(--error)]">Something went wrong — please try again.</span>
                  )}
                </div>
              </div>
            </div>

            <button
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="w-full py-3 rounded-xl bg-[var(--primary)] text-white font-semibold text-[15px] disabled:opacity-50 transition-opacity"
            >
              {status === 'submitting' ? 'Sending…' : 'Send message'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
