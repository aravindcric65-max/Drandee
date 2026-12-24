import React, { useId, useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

const BRAND_RED = '#FF073A';

const METRICS = [
  { key: 'respects', label: 'Respects' },
  { key: 'views', label: 'Views' },
];

const GrowthChart = ({ growth }) => {
  const [metric, setMetric] = useState('respects');
  const rawId = useId();
  const gradientId = `studioBrandRedFill_${rawId.replace(/:/g, '')}`;

  const chartData = useMemo(() => {
    if (!Array.isArray(growth)) return [];
    return growth.map((item) => {
      const parsedDate = item?.date ? new Date(item.date) : null;
      const dateLabel =
        parsedDate && !Number.isNaN(parsedDate.getTime())
          ? parsedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
          : String(item?.date || '');
      return {
        date: dateLabel,
        value: Number(item?.[metric]) || 0,
      };
    });
  }, [growth, metric]);

  const activeMetric = METRICS.find((m) => m.key === metric) || METRICS[0];

  if (!Array.isArray(growth) || growth.length === 0) {
    return (
      <div
        data-testid="studio-growth-chart"
        className="rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-6"
      >
        <h3 className="text-lg font-bold text-[var(--text,var(--text-primary))] mb-2">
          Growth Trends (30 days)
        </h3>
        <p className="text-sm text-[var(--muted,var(--text-muted))]">No growth data available yet.</p>
      </div>
    );
  }

  return (
    <div
      data-testid="studio-growth-chart"
      className="rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-5 sm:p-6"
    >
      <div className="flex justify-between items-center mb-5 flex-wrap gap-3">
        <h3 className="text-lg sm:text-xl font-bold text-[var(--text,var(--text-primary))]">
          Growth Trends (30 days)
        </h3>
        <div className="flex gap-2 flex-wrap">
          {METRICS.map((item) => {
            const active = metric === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setMetric(item.key)}
                aria-pressed={active}
                className={`min-h-[40px] px-4 py-1.5 rounded-xl text-sm font-semibold transition-colors ${
                  active
                    ? 'text-white'
                    : 'bg-[var(--bg,var(--bg-primary))] border border-[var(--border)] text-[var(--muted,var(--text-muted))] hover:text-[var(--text,var(--text-primary))]'
                }`}
                style={active ? { background: 'var(--primary-btn, #CC002B)' } : undefined}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ width: '100%', height: 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={BRAND_RED} stopOpacity={0.38} />
                <stop offset="95%" stopColor={BRAND_RED} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 12, fill: 'var(--muted, #9CA3AF)' }}
              interval="preserveStartEnd"
              stroke="var(--border)"
            />
            <YAxis
              tick={{ fontSize: 12, fill: 'var(--muted, #9CA3AF)' }}
              stroke="var(--border)"
              width={44}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--card, #1C1C22)',
                border: '1px solid var(--border, #2E2E38)',
                borderRadius: 12,
                color: 'var(--text, #FFFFFF)',
              }}
            />
            <Area
              type="monotone"
              dataKey="value"
              name={activeMetric.label}
              stroke={BRAND_RED}
              strokeWidth={2.5}
              fillOpacity={1}
              fill={`url(#${gradientId})`}
              dot={{ r: 3, fill: BRAND_RED }}
              activeDot={{ r: 5, fill: BRAND_RED }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default GrowthChart;
