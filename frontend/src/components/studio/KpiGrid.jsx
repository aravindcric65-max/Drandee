import React from 'react';
import { Heart, Eye, Users, TrendingUp, TrendingDown } from 'lucide-react';

const KpiCard = ({ title, value, change, Icon, isRatio }) => {
  const hasChange = change !== undefined && change !== null && Number.isFinite(Number(change));
  const numericChange = hasChange ? Number(change) : 0;
  const isPositive = numericChange > 0;
  const isNegative = numericChange < 0;
  const isNew = change === null;

  let displayValue;
  if (isRatio) {
    displayValue =
      value === null || value === undefined || !Number.isFinite(Number(value))
        ? '—'
        : `${Number(value).toFixed(2)}%`;
  } else {
    displayValue = Number(value || 0).toLocaleString();
  }

  return (
    <div
      data-testid="studio-kpi-card"
      className="rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-5 h-full flex flex-col justify-between"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="w-10 h-10 rounded-xl bg-[var(--primary,#FF073A)]/10 text-[var(--primary,#FF073A)] flex items-center justify-center">
          <Icon className="w-5 h-5" />
        </div>
        {hasChange && !isNew && (
          <span
            className="px-2.5 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1"
            style={{
              backgroundColor: isPositive
                ? 'rgba(37, 211, 102, 0.14)'
                : isNegative
                  ? 'rgba(255, 7, 58, 0.14)'
                  : 'var(--bg, var(--bg-primary))',
              color: isPositive
                ? '#25D366'
                : isNegative
                  ? '#FF073A'
                  : 'var(--muted, var(--text-muted))',
            }}
          >
            {isPositive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
            {isPositive ? '+' : ''}
            {numericChange.toFixed(1)}%
          </span>
        )}
        {isNew && (
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--primary,#FF073A)]/15 text-[var(--primary,#FF073A)]">
            New
          </span>
        )}
      </div>

      <div>
        <h3 className="text-2xl sm:text-3xl font-bold text-[var(--text,var(--text-primary))] tabular-nums mb-1">
          {displayValue}
        </h3>
        <p className="text-sm font-medium text-[var(--text-secondary,var(--text))]">{title}</p>
        <p className="text-xs text-[var(--muted,var(--text-muted))] mt-0.5">vs previous 30 days</p>
      </div>
    </div>
  );
};

const KpiGrid = ({ summary }) => {
  if (!summary) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-6">
        <p className="text-sm text-[var(--muted,var(--text-muted))]">Loading KPIs...</p>
      </div>
    );
  }

  const kpis = [
    {
      title: 'Total Respects',
      value: summary.totalRespects || 0,
      change: summary.monthlyGrowth?.respects,
      Icon: Heart,
      isRatio: false,
    },
    {
      title: 'Total Views',
      value: summary.totalViews || 0,
      change: summary.monthlyGrowth?.views,
      Icon: Eye,
      isRatio: false,
    },
    {
      title: 'Profile Visits',
      value: summary.profileVisits || 0,
      change: summary.monthlyGrowth?.profileVisits,
      Icon: Users,
      isRatio: false,
    },
    {
      title: 'Respect-to-View Ratio',
      value: summary.respectToViewRatio,
      change: summary.monthlyGrowth?.ratio,
      Icon: TrendingUp,
      isRatio: true,
    },
  ];

  return (
    <div data-testid="studio-kpi-grid" className="grid grid-cols-1 sm:grid-cols-2 gap-4 h-full">
      {kpis.map((kpi) => (
        <KpiCard key={kpi.title} {...kpi} />
      ))}
    </div>
  );
};

export default KpiGrid;
