import React from 'react';

export const MetricCard = ({ title, value, icon: Icon, isLoading, suffix = '' }) => {
  return (
    <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-5 flex flex-col items-start gap-4 hover:border-[var(--primary)]/40 transition-colors">
      <div className="flex items-center justify-between w-full">
        <span className="text-[var(--text-muted)] text-sm font-medium">{title}</span>
        {Icon && <Icon className="w-5 h-5 text-[var(--primary)]" />}
      </div>
      
      {isLoading ? (
        <div className="h-8 w-24 bg-[var(--bg-primary)] rounded animate-pulse" />
      ) : (
        <div className="flex items-baseline gap-1">
          <span className="text-3xl font-bold text-[var(--text-primary)]">
            {value != null ? value.toLocaleString() : '-'}
          </span>
          {suffix && <span className="text-[var(--text-muted)] font-medium">{suffix}</span>}
        </div>
      )}
    </div>
  );
};
