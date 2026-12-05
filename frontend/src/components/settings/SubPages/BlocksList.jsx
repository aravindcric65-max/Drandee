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

export default function BlocksList() {
  const [blocks, setBlocks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const loadBlocks = useCallback(async () => {
    setLoading(true);
    const res = await apiCall('/engagement/block-list');
    if (res && res.success) setBlocks(res.blocks || []);
    setLoading(false);
  }, []);

  useEffect(() => { loadBlocks(); }, [loadBlocks]);

  const unblock = async (creatorId, username) => {
    const res = await apiCall(`/engagement/block/${creatorId}`, 'POST');
    if (res && res.success) {
      showToast(`Unblocked @${username}`);
      setBlocks(prev => prev.filter(b => b.id !== creatorId));
    } else {
      showToast(res?.error || 'Failed to unblock', 'error');
    }
  };

  if (loading) return <Spinner />;

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto">
        {blocks.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-[var(--text-muted)]">
            <span className="text-4xl" aria-hidden>🚫</span>
            <p className="text-[15px]">No blocked accounts.</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {blocks.map(b => (
              <div key={b.id} className="flex items-center gap-3 py-3">
                <DefaultAvatar size={44} src={resolveMediaUrl(b.profile_pic)} creatorId={b.id} creatorName={b.name || b.username} />
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-medium text-[var(--text-primary)] truncate">{b.name || b.username}</p>
                  <p className="text-[13px] text-[var(--text-muted)] truncate">@{b.username}</p>
                </div>
                <button
                  onClick={() => unblock(b.id, b.username)}
                  className="flex-shrink-0 px-3.5 py-1.5 rounded-full text-[13px] font-semibold bg-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  Unblock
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
