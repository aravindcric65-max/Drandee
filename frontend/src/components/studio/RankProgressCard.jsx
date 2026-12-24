import React from 'react';
import { Award, TrendingUp } from 'lucide-react';

const RankProgressCard = ({ rank, tier, points = 0 }) => {
  if (!tier || !tier.current) {
    return (
      <div
        data-testid="studio-rank-card"
        className="h-full rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-6 flex items-center justify-center"
      >
        <p className="text-sm font-medium text-[var(--muted,var(--text-muted))]">
          Rank data unavailable
        </p>
      </div>
    );
  }

  const { current, next } = tier;
  const rawProgress = Number(tier.progress);
  const progressPercent = Number.isFinite(rawProgress)
    ? Math.min(100, Math.max(0, rawProgress))
    : 0;
  const respectsToNext = Math.max(0, Number(tier.respectsToNext ?? 0) || 0);

  return (
    <div
      data-testid="studio-rank-card"
      className="h-full rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-6 flex flex-col justify-between"
    >
      <div className="flex items-start justify-between gap-3 mb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted,var(--text-muted))] mb-1">
            Creator Rank
          </p>
          <h2 className="text-3xl sm:text-4xl font-bold text-[var(--text,var(--text-primary))] tabular-nums">
            #{rank || '—'}
          </h2>
        </div>

        <span
          className="px-3.5 py-1.5 rounded-full text-xs font-bold text-white inline-flex items-center gap-1.5 shrink-0"
          style={{ background: 'var(--primary-btn, #CC002B)' }}
        >
          <Award size={14} />
          <span>{current.name}</span>
        </span>
      </div>

      <div>
        <div className="flex items-center justify-between text-xs text-[var(--muted,var(--text-muted))] mb-2">
          <span>{Number(points || 0).toLocaleString()} score</span>
          <span data-testid="rank-progress-percent" className="font-semibold text-[var(--text,var(--text-primary))]">
            {Math.round(progressPercent)}%
          </span>
        </div>

        <div
          role="progressbar"
          aria-valuenow={Math.round(progressPercent)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progress to next tier"
          className="w-full h-2.5 rounded-full bg-[var(--bg,var(--bg-primary))] border border-[var(--border)] overflow-hidden"
        >
          <div
            data-testid="rank-progress-bar"
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${progressPercent}%`,
              background: 'var(--primary, #FF073A)',
            }}
          />
        </div>

        {next ? (
          <div className="flex items-center gap-2 mt-3">
            <TrendingUp className="w-4 h-4 text-[var(--primary,#FF073A)] shrink-0" />
            <p className="text-sm text-[var(--text-secondary,var(--muted))]">
              {respectsToNext.toLocaleString()} respects to {next.name}
            </p>
          </div>
        ) : (
          <p className="text-sm text-[var(--text-secondary,var(--muted))] mt-3 font-medium">
            Maximum tier reached
          </p>
        )}
      </div>
    </div>
  );
};

export default RankProgressCard;
