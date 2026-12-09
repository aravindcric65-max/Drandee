import React, { useState } from 'react';

const REASON_CODES = [
  { value: 'bug',            label: 'Bug or technical issue' },
  { value: 'misinformation', label: 'Misinformation' },
  { value: 'spam',           label: 'Spam or fake activity' },
  { value: 'harassment',     label: 'Harassment or abuse' },
  { value: 'hate',           label: 'Hate speech' },
  { value: 'copyright',      label: 'Copyright concern' },
  { value: 'other',          label: 'Something else' },
];

export default function ReportProblemForm({ title = 'Report a problem' }) {
  const [reason, setReason] = useState('');
  const [freeText, setFreeText] = useState('');
  const [status, setStatus] = useState('idle'); // idle | submitting | success | error | rate_limited
  const [refId, setRefId] = useState(null);

  const canSubmit = reason.length > 0 && status !== 'submitting';

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setStatus('submitting');
    try {
      const res = await fetch('/api/reports/unified', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type:        'problem',
          target_type: 'app',
          reason_code: reason,
          free_text:   freeText.trim().slice(0, 1000),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setRefId(data.report?.id ?? null);
        setStatus('success');
      } else if (res.status === 429) {
        setStatus('rate_limited');
      } else {
        setStatus('error');
      }
    } catch {
      setStatus('error');
    }
  };

  const reset = () => {
    setReason('');
    setFreeText('');
    setRefId(null);
    setStatus('idle');
  };

  const inputCls = "w-full bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl px-4 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--primary)]/30";

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-[600px] mx-auto">
        <h2 className="text-[20px] font-semibold text-[var(--text-primary)] mb-1">{title}</h2>
        <p className="text-[14px] text-[var(--text-secondary)] mb-6">
          Every report is reviewed. Your identity is kept private.
        </p>

        {status === 'success' && (
          <div className="p-5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] space-y-2">
            <p className="text-[16px] font-semibold text-[var(--text-primary)]">✓ Report received</p>
            <p className="text-[14px] text-[var(--text-secondary)]">
              We got it. If we need more details, we'll reach out.
            </p>
            {refId && (
              <p className="text-[13px] text-[var(--text-muted)]">
                Reference: <span className="font-mono text-[var(--text-secondary)]">#{refId}</span>
              </p>
            )}
            <button onClick={reset} className="mt-2 text-[13px] text-[var(--primary)] hover:underline underline-offset-2">
              Submit another report
            </button>
          </div>
        )}

        {status === 'rate_limited' && (
          <div className="p-4 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/20 text-[var(--error)] text-[14px]">
            Too many reports sent recently. Please wait a few minutes.
          </div>
        )}

        {(status === 'idle' || status === 'submitting' || status === 'error') && (
          <>
            <div className="space-y-3 mb-4">
              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                  What type of problem?
                </label>
                <select
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  className={inputCls}
                >
                  <option value="" disabled>Select a reason…</option>
                  {REASON_CODES.map(r => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Details <span className="text-[var(--text-muted)]">(optional)</span>
                </label>
                <textarea
                  value={freeText}
                  onChange={e => setFreeText(e.target.value)}
                  maxLength={1000}
                  rows={4}
                  placeholder="Describe what happened…"
                  className={`${inputCls} resize-none`}
                />
                <div className="flex justify-between mt-1">
                  <span className="text-[12px] text-[var(--text-muted)]">{freeText.length}/1000</span>
                  {status === 'error' && (
                    <span className="text-[12px] text-[var(--error)]">Something went wrong — try again.</span>
                  )}
                </div>
              </div>
            </div>

            <button
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="w-full py-3 rounded-xl bg-[var(--primary)] text-white font-semibold text-[15px] disabled:opacity-50 transition-opacity"
            >
              {status === 'submitting' ? 'Sending…' : 'Submit report'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
