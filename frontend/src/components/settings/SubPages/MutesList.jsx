import React, { useState, useEffect, useCallback } from 'react';
import { apiCall } from '../../../utils/apiCall';
import DefaultAvatar from '../../DefaultAvatar';
import { resolveMediaUrl } from '../../../utils/mediaUrl';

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

export default function MutesList() {
  const [mutes, setMutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const loadMutes = useCallback(async () => {
    setLoading(true);
    const res = await apiCall('/engagement/mute-list');
    if (res && res.success) setMutes(res.mutes || []);
    setLoading(false);
  }, []);

  useEffect(() => { loadMutes(); }, [loadMutes]);

  const unmute = async (creatorId, username) => {
    const res = await apiCall(`/engagement/mute/${creatorId}`, 'POST');
    if (res && res.success) {
      showToast(`Unmuted @${username}`);
      setMutes(prev => prev.filter(m => m.id !== creatorId));
    } else {
      showToast(res?.error || 'Failed to unmute', 'error');
    }
  };

  if (loading) return <Spinner />;

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto">
        {mutes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-[var(--text-muted)]">
            <span className="text-4xl" aria-hidden>🔇</span>
            <p className="text-[15px]">No muted accounts.</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {mutes.map(m => (
              <div key={m.id} className="flex items-center gap-3 py-3">
                <DefaultAvatar size={44} src={resolveMediaUrl(m.profile_pic)} creatorId={m.id} creatorName={m.name || m.username} />
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-medium text-[var(--text-primary)] truncate">{m.name || m.username}</p>
                  <p className="text-[13px] text-[var(--text-muted)] truncate">@{m.username}</p>
                </div>
                <button
                  onClick={() => unmute(m.id, m.username)}
                  className="flex-shrink-0 px-3.5 py-1.5 rounded-full text-[13px] font-semibold bg-[var(--primary)] text-white hover:opacity-90 transition-opacity"
                >
                  Unmute
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      {toast && <Toast msg={toast.msg} type={toast.type} />}
    </div>
  );
}
