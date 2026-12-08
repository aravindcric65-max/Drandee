import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const CACHE_TTL_MS = 60 * 1000;
let cachedScores = null;
let cachedAt = 0;
let inflightPromise = null;

export function clearNicheScoresCache() {
  cachedScores = null;
  cachedAt = 0;
  inflightPromise = null;
}

export async function fetchNicheScores() {
  const now = Date.now();
  if (cachedScores && now - cachedAt < CACHE_TTL_MS) {
    return cachedScores;
  }
  if (!inflightPromise) {
    inflightPromise = fetch('/api/niches/scores')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const list = Array.isArray(data?.niches) ? data.niches : [];
        cachedScores = list;
        cachedAt = Date.now();
        return list;
      })
      .catch(() => cachedScores || [])
      .finally(() => {
        inflightPromise = null;
      });
  }
  return inflightPromise;
}

export function normalizeNicheKey(value) {
  return String(value || '')
    .trim()
    .replace(/^#/, '')
    .toLowerCase();
}

const TIER_DOT_COLORS = {
  dominant: '#FF073A',
  strong: '#F59E0B',
  growing: '#10B981',
  emerging: 'var(--text-muted)',
};

/**
 * Displays a creator or topic niche badge with its live Niche Strength Score
 * (creator_count * 0.3 + avg_engagement * 0.4 + content_volume * 0.3) and navigates
 * to the public /tag/:niche page on click.
 */
const NicheStrengthBadge = ({
  niche,
  scoreData = null,
  className = '',
  compact = false,
  onClick,
}) => {
  const navigate = useNavigate();
  const [resolved, setResolved] = useState(scoreData);

  useEffect(() => {
    if (scoreData) {
      setResolved(scoreData);
      return;
    }
    const key = normalizeNicheKey(niche);
    if (!key) return;
    let active = true;
    fetchNicheScores().then((list) => {
      if (!active || !Array.isArray(list)) return;
      const match = list.find(
        (item) =>
          normalizeNicheKey(item.niche) === key ||
          normalizeNicheKey(item.slug) === key
      );
      if (match) setResolved(match);
    });
    return () => {
      active = false;
    };
  }, [niche, scoreData]);

  const rawLabel = String(niche || resolved?.niche || '').trim();
  if (!rawLabel) return null;

  const cleanSlug = encodeURIComponent(normalizeNicheKey(resolved?.slug || rawLabel));
  const numericScore =
    resolved && Number.isFinite(Number(resolved.strengthScore))
      ? Number(resolved.strengthScore)
      : null;
  const tier = String(resolved?.tier || 'emerging').toLowerCase();
  const dotColor = TIER_DOT_COLORS[tier] || TIER_DOT_COLORS.emerging;

  const handleClick = (e) => {
    if (typeof onClick === 'function') {
      onClick(e);
      if (e.defaultPrevented) return;
    }
    if (cleanSlug) {
      navigate(`/tag/${cleanSlug}`);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      title={
        numericScore !== null
          ? `${rawLabel} — Niche Strength Score ${numericScore.toFixed(1)} (${tier})`
          : `Explore ${rawLabel}`
      }
      aria-label={
        numericScore !== null
          ? `${rawLabel}, Niche Strength Score ${numericScore.toFixed(1)}`
          : `Explore ${rawLabel}`
      }
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: compact ? 5 : 6,
        padding: compact ? '3px 9px' : '4px 10px',
        borderRadius: 999,
        fontSize: compact ? 11 : 12,
        fontWeight: 600,
        lineHeight: 1.3,
        background: 'var(--bg-elevated, var(--bg-secondary))',
        color: 'var(--text-primary)',
        border: '1px solid var(--border)',
        cursor: 'pointer',
        transition: 'transform 0.15s ease, border-color 0.15s ease',
      }}
      className={className}
    >
      <span
        aria-hidden="true"
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          backgroundColor: dotColor,
          flexShrink: 0,
        }}
      />
      <span>{rawLabel}</span>
      {numericScore !== null && (
        <span
          style={{
            fontVariantNumeric: 'tabular-nums',
            fontWeight: 700,
            color: 'var(--text-secondary)',
            paddingLeft: 4,
            borderLeft: '1px solid var(--border)',
          }}
        >
          {numericScore.toFixed(1)}
        </span>
      )}
    </button>
  );
};

export default NicheStrengthBadge;
