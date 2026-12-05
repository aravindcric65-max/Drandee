import React from 'react';
const SettingsToggle = ({ active, onChange, label, description, disabled = false }) => (
  <div className="flex items-center gap-3 px-4 min-h-[56px] border-b border-[var(--border)] last:border-0">
    <div className="flex-1 min-w-0 py-3">
      <p className="text-[15px] font-medium text-[var(--text-primary)] leading-snug">{label}</p>
      {description && <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-snug">{description}</p>}
    </div>
    <button
      role="switch"
      aria-checked={active}
      onClick={disabled ? undefined : onChange}
      disabled={disabled}
      className={`relative flex-shrink-0 w-11 h-6 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/40 ${active ? 'bg-[var(--primary)]' : 'bg-[var(--text-muted)]/40'} ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${active ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  </div>
);
export default SettingsToggle;
