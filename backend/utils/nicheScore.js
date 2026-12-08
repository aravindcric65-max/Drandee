'use strict';

/**
 * Calculate per-niche strength score:
 * score = (creator_count * 0.3) + (avg_engagement * 0.4) + (content_volume * 0.3)
 */
function calculateNicheScore({ creatorCount = 0, avgEngagement = 0, contentVolume = 0 } = {}) {
  const c = Math.max(0, Number(creatorCount) || 0);
  const e = Math.max(0, Number(avgEngagement) || 0);
  const v = Math.max(0, Number(contentVolume) || 0);
  return Number((c * 0.3 + e * 0.4 + v * 0.3).toFixed(2));
}

function getNicheStrengthTier(score) {
  const s = Number(score) || 0;
  if (s >= 50) return 'Dominant';
  if (s >= 20) return 'Strong';
  if (s >= 5) return 'Growing';
  return 'Emerging';
}

function parseNicheValues(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x || '').trim()).filter(Boolean);
        }
      } catch (_) {}
    }
    return trimmed
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return [];
}

module.exports = {
  calculateNicheScore,
  getNicheStrengthTier,
  parseNicheValues,
};
