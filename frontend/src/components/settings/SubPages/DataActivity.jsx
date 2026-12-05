import React, { useState, useEffect, useContext } from 'react';
import { apiCall } from '../../../utils/apiCall';
import { UserContext } from '../../../context/UserContext';

function Spinner() {
  return (
    <div className="flex items-center justify-center py-16">
      <div className="w-8 h-8 border-2 border-[var(--border)] border-t-[var(--primary)] rounded-full animate-spin" />
    </div>
  );
}

function Toast({ msg, type = 'success' }) {
  return (
    <div className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-[300] px-5 py-3 rounded-2xl text-[14px] font-medium shadow-xl ${type === 'error' ? 'bg-[var(--error)] text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border)]'}`}>
      {msg}
    </div>
  );
}

export default function DataActivity({ defaultSection = 'data' }) {
  const { logout } = useContext(UserContext) || {};
  const [password, setPassword] = useState('');
  const [isPending, setIsPending] = useState(false);
  const [scheduledFor, setScheduledFor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    apiCall('/data/deletion/status').then(res => {
      if (res && res.success) {
        setIsPending(!!res.pending);
        setScheduledFor(res.scheduledFor);
      }
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const requestExport = async () => {
    const res = await apiCall('/data/export', 'POST');
    showToast(res.message || res.error || 'Data export requested');
  };

  const scheduleDeletion = async () => {
    if (!password) { showToast('Password is required for security', 'error'); return; }
    setActionLoading(true);
    const res = await apiCall('/data/deletion/request', 'POST', { password });
    setActionLoading(false);
    if (res.success) {
      setIsPending(true);
      showToast('Account scheduled for deletion (30-day grace period)');
      if (typeof logout === 'function') setTimeout(logout, 2000);
    } else {
      showToast(res.error || 'Failed to schedule deletion', 'error');
    }
  };

  const cancelDeletion = async () => {
    setActionLoading(true);
    const res = await apiCall('/data/deletion/cancel', 'POST');
    setActionLoading(false);
    if (res.success) {
      setIsPending(false);
      setScheduledFor(null);
      showToast('Account deletion cancelled successfully');
    } else {
      showToast(res.error || 'Failed to cancel deletion', 'error');
    }
  };

  if (loading) return <Spinner />;

  const inputCls = "w-full bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl px-4 py-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--primary)]/30";

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto space-y-6">

        {/* Download My Data */}
        <div className="p-5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] space-y-3">
          <h3 className="text-[17px] font-semibold text-[var(--text-primary)]">Download my data</h3>
          <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
            Request a copy of your information at any time. This process runs securely in the background and we will notify you when it's ready.
          </p>
          <button
            onClick={requestExport}
            className="px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-[14px] font-semibold"
          >
            Request data export
          </button>
        </div>

        {/* Delete Account */}
        <div className="p-5 rounded-2xl bg-[var(--error)]/10 border border-[var(--error)]/20 space-y-3">
          <h3 className="text-[17px] font-semibold text-[var(--error)]">Delete account</h3>
          {isPending ? (
            <>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                Your account is currently <strong>scheduled for deletion</strong>
                {scheduledFor ? ` on ${new Date(scheduledFor).toLocaleDateString()}` : ''}.
                During this 30-day grace period, you can cancel the request to restore full access.
              </p>
              <button
                onClick={cancelDeletion}
                disabled={actionLoading}
                className="px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-[14px] font-semibold disabled:opacity-50"
              >
                {actionLoading ? 'Cancelling…' : 'Cancel deletion request'}
              </button>
            </>
          ) : (
            <>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                Deleting your account is permanent. However, we provide a <strong>30-day grace period</strong>.
                If you log in within 30 days, your account will be fully restored. After 30 days, all data is erased forever.
              </p>
              <input
                type="password"
                className={inputCls + ' mb-1'}
                placeholder="Enter password to confirm"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <button
                onClick={scheduleDeletion}
                disabled={actionLoading}
                className="px-5 py-2.5 rounded-xl bg-[var(--error)] text-white text-[14px] font-semibold disabled:opacity-50"
              >
                {actionLoading ? 'Scheduling…' : 'Schedule deletion'}
              </button>
            </>
          )}
        </div>
      </div>
      {toast && <Toast msg={toast.msg} type={toast.type} />}
    </div>
  );
}
