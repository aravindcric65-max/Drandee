import React from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

export const GrowthIndicator = ({ value, label }) => {
  const isPositive = value > 0;
  const isNegative = value < 0;
  const isNeutral = value === 0;

  return (
    <div className="flex flex-col gap-1">
      <div className={`flex items-center gap-1.5 text-sm font-medium ${
        isPositive ? 'text-green-500' : isNegative ? 'text-red-500' : 'text-[var(--text-muted)]'
      }`}>
        {isPositive && <TrendingUp className="w-4 h-4" />}
        {isNegative && <TrendingDown className="w-4 h-4" />}
        {isNeutral && <Minus className="w-4 h-4" />}
        
        <span>
          {isPositive ? '+' : ''}{value}%
        </span>
      </div>
      {label && <span className="text-xs text-[var(--text-muted)]">{label}</span>}
    </div>
  );
};
