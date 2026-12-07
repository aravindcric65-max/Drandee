import React from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

export const EngagementChart = ({ data, isLoading, lightMode = false }) => {
  const textColor = lightMode ? '#111111' : 'var(--text-primary)';
  const mutedColor = 'var(--text-muted)';
  const gridColor = lightMode ? '#E8E8EC' : 'var(--border)';
  const tooltipBg = lightMode ? '#ffffff' : 'var(--bg-elevated)';
  const tooltipBorder = lightMode ? '#E8E8EC' : 'var(--border)';
  const containerClass = "bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-4 sm:p-6";
  const emptyClass = "bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-6 flex items-center justify-center h-[300px] sm:h-[400px]";

  if (isLoading) {
    return (
      <div className={containerClass}>
        <div className="h-8 w-48 rounded mb-6 animate-pulse bg-[var(--bg-primary)]" />
        <div className="h-[300px] sm:h-[400px] rounded animate-pulse bg-[var(--bg-primary)]" />
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className={emptyClass}>
        <div className="text-center">
          <p className="text-lg" style={{ color: mutedColor }}>No data available yet</p>
          <p className="text-sm mt-2" style={{ color: mutedColor }}>Start posting to see your engagement trends</p>
        </div>
      </div>
    );
  }

  return (
    <div className={containerClass}>
      <h3 className="text-lg font-bold mb-6" style={{ color: textColor }}>Engagement Trends</h3>
      
      <ResponsiveContainer width="100%" height={300} className="sm:h-[400px]">
        <LineChart data={data} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
          <XAxis 
            dataKey="date" 
            stroke={mutedColor} 
            tick={{ fill: mutedColor, fontSize: 12 }}
            tickFormatter={(date) => new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          />
          <YAxis 
            stroke={mutedColor} 
            tick={{ fill: mutedColor, fontSize: 12 }}
          />
          <Tooltip 
            contentStyle={{ 
              backgroundColor: tooltipBg, 
              border: `1px solid ${tooltipBorder}`, 
              borderRadius: '12px',
              color: textColor
            }}
            labelFormatter={(date) => new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
          />
          <Legend 
            wrapperStyle={{ color: mutedColor, fontSize: '12px' }}
          />
          <Line 
            type="monotone" 
            dataKey="respects" 
            stroke="var(--primary)" 
            strokeWidth={2}
            dot={{ fill: 'var(--primary)', r: 4 }}
            activeDot={{ r: 6 }}
            name="Respects"
          />
          <Line 
            type="monotone" 
            dataKey="comments" 
            stroke="#25D366" 
            strokeWidth={2}
            dot={{ fill: '#25D366', r: 4 }}
            activeDot={{ r: 6 }}
            name="Comments"
          />
          <Line 
            type="monotone" 
            dataKey="shares" 
            stroke="#FF9500" 
            strokeWidth={2}
            dot={{ fill: '#FF9500', r: 4 }}
            activeDot={{ r: 6 }}
            name="Shares"
          />
          <Line 
            type="monotone" 
            dataKey="views" 
            stroke="#007AFF" 
            strokeWidth={2}
            dot={{ fill: '#007AFF', r: 4 }}
            activeDot={{ r: 6 }}
            name="Views"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
};
