import React from 'react';
import { ChevronRight } from 'lucide-react';
const SettingsRow = ({ icon, title, description, value, chevron = true, onClick, danger = false, rightElement }) => (
  <button
    onClick={onClick}
    className={`w-full flex items-center gap-3 px-4 py-0 min-h-[56px] text-left transition-colors duration-150 hover:bg-[var(--bg-secondary)] active:bg-[var(--bg-secondary)] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--primary)]/30 border-b border-[var(--border)] last:border-0 ${danger ? 'text-[var(--error)]' : 'text-[var(--text-primary)]'}`}
  >
    {icon && (
      <span className={`flex-shrink-0 ${danger ? 'text-[var(--error)]' : 'text-[var(--text-secondary)]'}`}>
        {icon}
      </span>
    )}
    <span className="flex-1 min-w-0 py-3.5">
      <span className="block text-[15px] font-medium leading-snug">{title}</span>
      {(description || value) && (
        <span className="block text-[13px] text-[var(--text-secondary)] mt-0.5 truncate">{value || description}</span>
      )}
    </span>
    {rightElement || (chevron && <ChevronRight size={16} className="flex-shrink-0 text-[var(--text-muted)]" />)}
  </button>
);
export default SettingsRow;
