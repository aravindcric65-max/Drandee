import React from 'react';
const SettingsSection = ({ label, children, hidden = false }) => {
  if (hidden) return null;
  return (
    <div className="mb-2">
      {label && (
        <div className="px-4 pt-5 pb-1.5 text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
          {label}
        </div>
      )}
      <div className="bg-[var(--bg-primary)]">{children}</div>
    </div>
  );
};
export default SettingsSection;
