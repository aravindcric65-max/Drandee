import React from 'react';
export default function LogoutConfirm({ onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 z-[200] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={onCancel}>
      <div className="bg-[var(--bg-primary)] rounded-2xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
        <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">Log out of Drandee?</h2>
        <p className="text-[14px] text-[var(--text-secondary)]">You can log back in at any time.</p>
        <button onClick={onConfirm} className="w-full py-3 rounded-xl bg-[var(--error)] text-white font-semibold text-[15px]">Log out</button>
        <button onClick={onCancel} className="w-full py-3 rounded-xl bg-[var(--bg-secondary)] text-[var(--text-primary)] font-semibold text-[15px]">Cancel</button>
      </div>
    </div>
  );
}
