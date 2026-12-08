import React, { useMemo, useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TrendingUp, MapPin, Sparkles } from 'lucide-react';
import { fetchNicheScores, normalizeNicheKey } from '../common/NicheStrengthBadge';

export const TrendingTopics = ({ mode = 'global' }) => {
  const navigate = useNavigate();
  const isLocal = useMemo(() => mode === 'local', [mode]);

  const [nicheScores, setNicheScores] = useState([]);

  useEffect(() => {
    let active = true;
    fetchNicheScores().then((list) => {
      if (active && Array.isArray(list) && list.length > 0) {
        setNicheScores(list);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const topics = useMemo(() => [
    '#AI', '#CollegeLife', '#Photography', '#Music', '#Technology', '#LocalFood'
  ], []);

  const scoreByKey = useMemo(() => {
    const map = new Map();
    nicheScores.forEach((item) => {
      const k1 = normalizeNicheKey(item.niche);
      const k2 = normalizeNicheKey(item.slug);
      if (k1) map.set(k1, item);
      if (k2) map.set(k2, item);
    });
    return map;
  }, [nicheScores]);

  const handleTopicClick = useCallback((topic) => {
    const slug = normalizeNicheKey(topic);
    if (slug) navigate(`/tag/${encodeURIComponent(slug)}`);
  }, [navigate]);

  const handleKeyDown = useCallback((e, topic) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleTopicClick(topic);
    }
  }, [handleTopicClick]);

  return (
    <div 
      className="w-full bg-[var(--bg-primary)] flex flex-col justify-center px-4 sm:px-6 py-6 sm:py-8 relative overflow-hidden my-2 sm:my-3 border-y border-[var(--border)]"
      role="region"
      aria-label="Trending topics"
    >
      <div className="w-full max-w-[600px] mx-auto z-10">
        {/* Header */}
        <div className="flex items-center gap-2.5 sm:gap-3 mb-4 sm:mb-5" role="banner">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[var(--accent-gold,#F59E0B)]/10 flex items-center justify-center text-[var(--accent-gold,#F59E0B)] border border-[var(--accent-gold,#F59E0B)]/20">
            {isLocal ? (
              <MapPin size={14} strokeWidth={2.5} />
            ) : (
              <TrendingUp size={14} strokeWidth={2.5} />
            )}
          </div>
          <span className="text-[var(--accent-gold,#F59E0B)] text-[10px] sm:text-[11px] font-bold tracking-[0.2em] uppercase">
            {isLocal ? 'Trending Around You' : 'Trending Now'}
          </span>
        </div>

        {/* Topics Grid */}
        <div 
          className="flex flex-wrap gap-2 sm:gap-2.5"
          role="list"
          aria-label="Trending topics list"
        >
          {topics.map((topic, i) => {
            const match = scoreByKey.get(normalizeNicheKey(topic));
            const scoreVal =
              match && Number.isFinite(Number(match.strengthScore))
                ? Number(match.strengthScore)
                : null;
            return (
              <button
                key={i}
                onClick={() => handleTopicClick(topic)}
                onKeyDown={(e) => handleKeyDown(e, topic)}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] text-[var(--text-link,var(--primary))] text-[12px] sm:text-[13px] font-medium hover:bg-[var(--border-light)] hover:text-[var(--text-primary)] transition-all active:scale-95 focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/30 min-h-[36px]"
                role="listitem"
                aria-label={
                  scoreVal !== null
                    ? `View trending topic: ${topic}, Niche Strength Score ${scoreVal.toFixed(1)}`
                    : `View trending topic: ${topic}`
                }
              >
                <span>{topic}</span>
                {scoreVal !== null && (
                  <span
                    className="text-[11px] font-bold text-[var(--text-muted)] pl-1.5 border-l border-[var(--border)] tabular-nums"
                    title={`Niche Strength Score: ${scoreVal.toFixed(1)}`}
                  >
                    {scoreVal.toFixed(1)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Decorative Sparkles */}
        <div className="flex items-center gap-1 mt-4 sm:mt-5" aria-hidden="true">
          <Sparkles size={10} className="text-[var(--accent-gold,#F59E0B)]/30" strokeWidth={2} />
          <Sparkles size={8} className="text-[var(--accent-gold,#F59E0B)]/20" strokeWidth={2} />
          <Sparkles size={10} className="text-[var(--accent-gold,#F59E0B)]/30" strokeWidth={2} />
        </div>
      </div>
    </div>
  );
};

export default TrendingTopics;