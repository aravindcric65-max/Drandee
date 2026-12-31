import React, { useState, useContext, useCallback, useMemo, useRef, useEffect, Suspense } from 'react';
import FeedModeTabs from '../components/home/FeedModeTabs';
import { Feed } from '../components/home/Feed';
import { UserContext } from '../context/UserContext';
import { useSettings } from '../context/SettingsContext';
import { Search, Bell, RefreshCw, MapPin } from 'lucide-react';
import { detectApproximateCityRegion } from '../utils/locationLookup';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import DrandeeLogo from '../components/brand/DrandeeLogo';
import DrandeeWordmark from '../components/brand/DrandeeWordmark';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useReelsSound } from '../hooks/useReelsSound';
import { lazyWithRetry, lazyNamedWithRetry } from '../utils/lazyWithRetry';
import ErrorBoundary from '../components/ErrorBoundary';
import TheatreMode from '../components/theatre/TheatreMode';
import TheatreControls from '../components/theatre/TheatreControls';
import UpNextRail from '../components/theatre/UpNextRail';
import SuggestSheet from '../components/theatre/SuggestSheet';
import WellbeingCard from '../components/home/WellbeingCard';
import { resolveMediaUrl } from '../utils/mediaUrl';
import { getPostThumbSources } from '../utils/media';
import { trackEvent } from '../utils/analytics';
import { postUrl } from '../config/seo';
import { API_URL } from '../api';
import { useNoindex } from '../hooks/useNoindex';

function extractPostTags(post) {
  const raw = [];
  if (Array.isArray(post?.tags)) raw.push(...post.tags);
  else if (Array.isArray(post?.hashtags)) raw.push(...post.hashtags);
  if (post?.category) raw.push(post.category);
  if (post?.niche) raw.push(post.niche);
  return Array.from(
    new Set(
      raw
        .map((t) => String(t || '').replace(/^#+/, '').trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

function extractPostCreatorId(post) {
  const id = post?.creator?.id ?? post?.creatorId ?? post?.user_id;
  return id !== undefined && id !== null && id !== '' ? String(id) : '';
}

function getCandidateRankScore(post) {
  const explicit = Number(post?.finalScore ?? post?.score);
  if (Number.isFinite(explicit)) return explicit;
  const respects = Number(post?.stats?.respects ?? post?.totalRespects ?? post?.total_respects ?? 0) || 0;
  const views = Number(post?.stats?.views ?? post?.views ?? post?.watchCount ?? post?.watch_count ?? 0) || 0;
  return respects * 3 + views * 0.1;
}

function isPublicActivePost(post) {
  if (!post || post.id == null) return false;
  if (String(post.type || '').startsWith('module_')) return false;
  if (post.isDeleted || post.is_deleted) return false;
  if (post.isPrivate || post.is_private) return false;
  const vis = post.visibility;
  if (vis !== undefined && vis !== null && String(vis).toLowerCase() !== 'public') return false;
  const mod = post.moderationStatus ?? post.moderation_status;
  if (mod && ['removed', 'rejected', 'blocked'].includes(String(mod).toLowerCase())) return false;
  return true;
}

/**
 * T5c Variable Reward Up-Next selector:
 * - Slots 1, 2, 3: same creator or same primary tag (highest score first)
 * - Slot 4:       adjacent niche (watched tag != active primary tag)
 * - Slot 5:       same creator again if available, else same tag
 * - Slot 6:       surprise (different genre & creator never watched this session)
 * Never returns < 3 items when >= 3 eligible items exist; relaxes surprise then adjacent, never same-creator.
 */
export const DEFAULT_WELLBEING_THRESHOLDS = {
  m20Seconds: 20 * 60,
  night30Seconds: 30 * 60,
  m45Seconds: 45 * 60,
  backgroundResetMs: 10 * 60 * 1000,
};

export function isLateNightLocalHour(hour) {
  return hour >= 23 || hour < 5;
}

export function evaluateWellbeingThreshold({
  segmentSeconds = 0,
  totalSeconds = 0,
  shownThresholds = [],
  localHour = new Date().getHours(),
  thresholds = DEFAULT_WELLBEING_THRESHOLDS,
} = {}) {
  const shown = shownThresholds instanceof Set ? shownThresholds : new Set(shownThresholds || []);
  const m20 = Number(thresholds?.m20Seconds ?? DEFAULT_WELLBEING_THRESHOLDS.m20Seconds);
  const night30 = Number(thresholds?.night30Seconds ?? DEFAULT_WELLBEING_THRESHOLDS.night30Seconds);
  const m45 = Number(thresholds?.m45Seconds ?? DEFAULT_WELLBEING_THRESHOLDS.m45Seconds);

  if (!shown.has('45m') && totalSeconds >= m45) {
    return { type: '45m', minutes: Math.round(totalSeconds / 60) || 45 };
  }
  if (isLateNightLocalHour(localHour) && !shown.has('late_night') && totalSeconds >= night30) {
    return { type: 'late_night', minutes: Math.round(totalSeconds / 60) || 30 };
  }
  if (!shown.has('20m') && segmentSeconds >= m20) {
    return { type: '20m', minutes: Math.round(segmentSeconds / 60) || 20 };
  }
  return null;
}

export function getNotInterestedRemovalIds(postId, feedItems = [], fallbackPost = null) {
  const items = Array.isArray(feedItems) ? feedItems : [];
  const idx = items.findIndex((p) => String(p?.id) === String(postId));
  const target = (idx >= 0 ? items[idx] : null) || fallbackPost;
  const ids = [postId];
  if (!target) return ids;

  const targetCreator = extractPostCreatorId(target);
  const targetTags = extractPostTags(target);
  const targetPrimaryTag = targetTags[0] || '';
  const searchPool = idx >= 0 ? items.slice(idx + 1) : items;

  let extraAdded = 0;
  for (const item of searchPool) {
    if (!item || item.id == null) continue;
    if (String(item.id) === String(postId)) continue;
    const cid = extractPostCreatorId(item);
    const iTags = extractPostTags(item);
    const matchesCreator = Boolean(targetCreator) && cid === targetCreator;
    const matchesTag = Boolean(targetPrimaryTag) && iTags.includes(targetPrimaryTag);
    if (matchesCreator || matchesTag) {
      ids.push(item.id);
      extraAdded += 1;
      if (extraAdded >= 2) break;
    }
  }
  return ids;
}

export function selectUpNextPosts({
  activePost,
  candidatePosts = [],
  watchedTheatreIds = [],
  watchedTags = [],
  watchedCreators = [],
  shownPostIds = [],
  blockedCreatorIds = [],
  mutedCreatorIds = [],
  demotedCreatorIds = [],
  suppressedCreatorTags = [],
  hiddenPostIds = [],
} = {}) {
  if (!activePost || activePost.id == null || !Array.isArray(candidatePosts)) return [];

  const activeId = String(activePost.id);
  const activeCreator = extractPostCreatorId(activePost);
  const activeTags = extractPostTags(activePost);
  const activeTagSet = new Set(activeTags);
  const activePrimaryTag = activeTags[0] || '';

  const watchedSet = new Set((watchedTheatreIds || []).map(String));
  const watchedTagSet = new Set((watchedTags || []).map((t) => String(t).replace(/^#+/, '').trim().toLowerCase()).filter(Boolean));
  const watchedCreatorSet = new Set((watchedCreators || []).map(String).filter(Boolean));
  if (activeCreator) watchedCreatorSet.add(activeCreator);

  const shownSet = new Set((shownPostIds || []).map(String));
  const blockedSet = new Set((blockedCreatorIds || []).map(String));
  const mutedSet = new Set((mutedCreatorIds || []).map(String));
  const demotedSet = new Set((demotedCreatorIds || []).map(String));
  const suppressedSet = new Set((suppressedCreatorTags || []).map(String));
  const hiddenSet = new Set((hiddenPostIds || []).map(String));

  const seenCandidateIds = new Set();
  const eligible = [];
  for (const post of candidatePosts) {
    if (!isPublicActivePost(post)) continue;
    const pid = String(post.id);
    if (seenCandidateIds.has(pid)) continue;
    seenCandidateIds.add(pid);
    if (pid === activeId) continue;
    if (watchedSet.has(pid)) continue;
    if (shownSet.has(pid)) continue;
    if (hiddenSet.has(pid)) continue;
    const cid = extractPostCreatorId(post);
    if (cid && (blockedSet.has(cid) || mutedSet.has(cid) || demotedSet.has(cid))) continue;
    if (cid && suppressedSet.size > 0) {
      const firstTag = extractPostTags(post)[0] || '';
      if (suppressedSet.has(`${cid}:${firstTag}`) || suppressedSet.has(`${cid}:`)) continue;
    }
    eligible.push(post);
  }

  if (eligible.length === 0) return [];

  const sorted = [...eligible].sort((a, b) => getCandidateRankScore(b) - getCandidateRankScore(a));
  const used = new Set();

  const pickBest = (predicate) => {
    const match = sorted.find((p) => !used.has(String(p.id)) && predicate(p));
    if (match) used.add(String(match.id));
    return match || null;
  };

  const hasSameCreator = (p) => Boolean(activeCreator) && extractPostCreatorId(p) === activeCreator;
  const hasSamePrimaryTag = (p) => Boolean(activePrimaryTag) && extractPostTags(p).includes(activePrimaryTag);
  const isSameCreatorOrTag = (p) => hasSameCreator(p) || hasSamePrimaryTag(p);

  const slots = new Array(6).fill(null);

  // Slots 1, 2, 3 (indices 0, 1, 2): same creator or same primary tag, highest score first
  for (let i = 0; i < 3; i += 1) {
    slots[i] = pickBest(isSameCreatorOrTag);
  }

  // Reserve Slot 5 (index 4) before surprise/adjacent fallback so same-creator slots are never starved
  slots[4] = pickBest(hasSameCreator) || pickBest(hasSamePrimaryTag);

  // Slot 4 (index 3): adjacent niche (user-watched tag != current primary tag)
  slots[3] =
    pickBest((p) => {
      const pTags = extractPostTags(p);
      return pTags.some((t) => watchedTagSet.has(t) && t !== activePrimaryTag && !activeTagSet.has(t));
    }) ||
    pickBest((p) => {
      const pTags = extractPostTags(p);
      return pTags.some((t) => watchedTagSet.has(t) && t !== activePrimaryTag);
    });

  // Slot 6 (index 5): SURPRISE slot — different genre entirely & creator never watched this session
  slots[5] = pickBest((p) => {
    const cid = extractPostCreatorId(p);
    if (cid && watchedCreatorSet.has(cid)) return false;
    const pTags = extractPostTags(p);
    if (pTags.some((t) => activeTagSet.has(t))) return false;
    return true;
  });

  // Thin-pool relaxation: relax surprise first, then adjacent, never same-creator slots
  if (!slots[5]) {
    slots[5] =
      pickBest((p) => !extractPostTags(p).some((t) => activeTagSet.has(t))) ||
      pickBest((p) => extractPostCreatorId(p) !== activeCreator) ||
      pickBest(() => true);
  }

  if (!slots[3]) {
    slots[3] =
      pickBest((p) => extractPostTags(p).some((t) => t !== activePrimaryTag)) ||
      pickBest(() => true);
  }

  const assembled = slots.filter(Boolean);
  while (assembled.length < 6) {
    const extra = pickBest(() => true);
    if (!extra) break;
    assembled.push(extra);
  }

  return assembled.slice(0, 6);
}

export function resolveProfilePath({ id, username } = {}) {
  if (id !== undefined && id !== null && String(id).trim() !== '') {
    return `/profile/${encodeURIComponent(String(id).trim())}`;
  }
  const cleanUser = String(username || '').replace(/^@+/, '').trim();
  if (cleanUser) {
    return `/u/${encodeURIComponent(cleanUser)}`;
  }
  return null;
}

/**
 * Fix 3: 10-item SuggestSheet selector using the Home feed's server rank order:
 * - 4 same creator/tag
 * - 2 adjacent niche
 * - 2 trending in region
 * - 1 newly posted (<24h)
 * - 1 surprise (different genre & untouched creator)
 * Backfills cleanly from eligible candidates up to `limit` (default 10).
 */
export function selectSuggestedVideos({
  activePost,
  candidatePosts = [],
  watchedTheatreIds = [],
  watchedTags = [],
  watchedCreators = [],
  blockedCreatorIds = [],
  mutedCreatorIds = [],
  demotedCreatorIds = [],
  suppressedCreatorTags = [],
  hiddenPostIds = [],
  userCity = '',
  userState = '',
  nowMs = Date.now(),
  limit = 10,
} = {}) {
  if (!activePost || activePost.id == null || !Array.isArray(candidatePosts)) return [];

  const activeId = String(activePost.id);
  const activeCreator = extractPostCreatorId(activePost);
  const activeTags = extractPostTags(activePost);
  const activeTagSet = new Set(activeTags);
  const activePrimaryTag = activeTags[0] || '';

  const watchedSet = new Set((watchedTheatreIds || []).map(String));
  const watchedTagSet = new Set(
    (watchedTags || []).map((t) => String(t).replace(/^#+/, '').trim().toLowerCase()).filter(Boolean)
  );
  const watchedCreatorSet = new Set((watchedCreators || []).map(String).filter(Boolean));
  if (activeCreator) watchedCreatorSet.add(activeCreator);

  const blockedSet = new Set((blockedCreatorIds || []).map(String));
  const mutedSet = new Set((mutedCreatorIds || []).map(String));
  const demotedSet = new Set((demotedCreatorIds || []).map(String));
  const suppressedSet = new Set((suppressedCreatorTags || []).map(String));
  const hiddenSet = new Set((hiddenPostIds || []).map(String));

  const seenIds = new Set();
  const eligible = [];
  for (const post of candidatePosts) {
    if (!isPublicActivePost(post)) continue;
    const pid = String(post.id);
    if (seenIds.has(pid)) continue;
    seenIds.add(pid);
    if (pid === activeId) continue;
    if (watchedSet.has(pid)) continue;
    if (hiddenSet.has(pid)) continue;
    const cid = extractPostCreatorId(post);
    if (cid && (blockedSet.has(cid) || mutedSet.has(cid) || demotedSet.has(cid))) continue;
    if (cid && suppressedSet.size > 0) {
      const firstTag = extractPostTags(post)[0] || '';
      if (suppressedSet.has(`${cid}:${firstTag}`) || suppressedSet.has(`${cid}:`)) continue;
    }
    eligible.push(post);
  }

  if (eligible.length === 0) return [];

  const sorted = [...eligible].sort((a, b) => getCandidateRankScore(b) - getCandidateRankScore(a));
  const used = new Set();
  const pickBest = (predicate) => {
    const match = sorted.find((p) => !used.has(String(p.id)) && predicate(p));
    if (match) used.add(String(match.id));
    return match || null;
  };

  const cityNorm = String(userCity || '').trim().toLowerCase();
  const stateNorm = String(userState || '').trim().toLowerCase();

  const isSameCreatorOrTag = (p) => {
    if (activeCreator && extractPostCreatorId(p) === activeCreator) return true;
    const tags = extractPostTags(p);
    return activeTags.some((t) => tags.includes(t));
  };

  const isAdjacentNiche = (p) => {
    const tags = extractPostTags(p);
    return tags.some((t) => watchedTagSet.has(t) && !activeTagSet.has(t));
  };

  const isTrendingInRegion = (p) => {
    const pCity = String(p?.city ?? p?.location?.city ?? '').trim().toLowerCase();
    const pState = String(p?.state ?? p?.location?.state ?? '').trim().toLowerCase();
    const regionMatch =
      (cityNorm && pCity && pCity === cityNorm) ||
      (stateNorm && pState && pState === stateNorm) ||
      Boolean(p?.isTrending || p?.is_trending);
    return regionMatch;
  };

  const isNewlyPosted = (p) => {
    const rawTs = p?.createdAt ?? p?.created_at;
    if (!rawTs) return false;
    const parsed = Date.parse(rawTs);
    return Number.isFinite(parsed) && nowMs - parsed <= 24 * 60 * 60 * 1000 && parsed <= nowMs + 60 * 1000;
  };

  const isSurprise = (p) => {
    const cid = extractPostCreatorId(p);
    if (cid && watchedCreatorSet.has(cid)) return false;
    const tags = extractPostTags(p);
    if (tags.some((t) => activeTagSet.has(t))) return false;
    return true;
  };

  const assembled = [];

  // 4 same creator/tag
  for (let i = 0; i < 4; i += 1) {
    const hit = pickBest(isSameCreatorOrTag);
    if (hit) assembled.push(hit);
  }

  // 2 adjacent niche
  for (let i = 0; i < 2; i += 1) {
    const hit =
      pickBest(isAdjacentNiche) ||
      pickBest((p) => {
        const tags = extractPostTags(p);
        return tags.some((t) => t !== activePrimaryTag && !activeTagSet.has(t));
      });
    if (hit) assembled.push(hit);
  }

  // 2 trending in region
  for (let i = 0; i < 2; i += 1) {
    const hit =
      pickBest(isTrendingInRegion) ||
      pickBest((p) => (Number(p?.stats?.views ?? p?.views ?? p?.watchCount ?? 0) > 0 || Number(p?.stats?.respects ?? p?.totalRespects ?? 0) > 0));
    if (hit) assembled.push(hit);
  }

  // 1 newly posted (<24h)
  const freshHit = pickBest(isNewlyPosted);
  if (freshHit) assembled.push(freshHit);

  // 1 surprise (different genre)
  const surpriseHit =
    pickBest(isSurprise) ||
    pickBest((p) => !extractPostTags(p).some((t) => activeTagSet.has(t)));
  if (surpriseHit) assembled.push(surpriseHit);

  while (assembled.length < limit) {
    const extra = pickBest(() => true);
    if (!extra) break;
    assembled.push(extra);
  }

  return assembled.slice(0, limit);
}

function buildTheatreSources(post) {
  if (!post) return [];
  const rawQualities = post.qualities || post.content?.qualities;
  const list = [];
  if (Array.isArray(rawQualities)) {
    for (const q of rawQualities) {
      if (!q) continue;
      const src = resolveMediaUrl(q.src || q.url);
      if (q.label && src) list.push({ label: String(q.label), src });
    }
  } else if (rawQualities && typeof rawQualities === 'object') {
    for (const [label, url] of Object.entries(rawQualities)) {
      const src = resolveMediaUrl(url);
      if (label && src) list.push({ label, src });
    }
  }
  if (list.length > 0) return list;
  const singleSrc = resolveMediaUrl(post.media_url || post.content?.videoUrl || post.videoUrl || post.video_url);
  return singleSrc ? [{ label: 'Auto', src: singleSrc }] : [];
}

const Navbar = lazyWithRetry(() => import('../components/Navbar'));
const MoreMenu = lazyWithRetry(() => import('../components/home/MoreMenu'));
const CommentModal = lazyWithRetry(() => import('../components/home/CommentModal'));
const ReportModal = lazyWithRetry(() => import('../components/home/ReportModal'));
const ViewersModal = lazyNamedWithRetry(() => import('../components/home/ViewersModal'), 'ViewersModal');
const SaveModal = lazyWithRetry(() => import('../components/home/SaveModal'));
const ShareModal = lazyWithRetry(() => import('../components/home/ShareModal'));
const AudioPage = lazyWithRetry(() => import('../components/reels/AudioPage'));
const ProfileContentViewer = lazyNamedWithRetry(
  () => import(/* webpackPrefetch: true */ '../components/profile/ProfileContentViewer'),
  'ProfileContentViewer'
);

const FEED_MODES = ['for_you', 'following', 'local'];

const normalizeFeedMode = (raw) => {
  const val = String(raw || '').trim().toLowerCase();
  return FEED_MODES.includes(val) ? val : 'for_you';
};


const Home = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // Single source of truth for feed mode stored in URL query (?feed=for_you|following|local)
  const feedMode = normalizeFeedMode(searchParams.get('feed'));
  const setFeedMode = useCallback((nextMode) => {
    const normalized = normalizeFeedMode(nextMode);
    if (normalized === feedMode) return;
    const nextParams = new URLSearchParams(searchParams);
    if (normalized === 'for_you') {
      nextParams.delete('feed');
    } else {
      nextParams.set('feed', normalized);
    }
    setSearchParams(nextParams, { replace: false });
  }, [feedMode, searchParams, setSearchParams]);

  const [activeMorePostId, setActiveMorePostId] = useState(null);
  const [activeMoreCreatorId, setActiveMoreCreatorId] = useState(null);
  const [activeCommentPostId, setActiveCommentPostId] = useState(null);
  const [activeReportPostId, setActiveReportPostId] = useState(null);
  const [activeViewsInfo, setActiveViewsInfo] = useState(null);
  const [activeSavePostId, setActiveSavePostId] = useState(null);
  const [activeSharePostId, setActiveSharePostId] = useState(null);
  const [activeViewPostId, setActiveViewPostId] = useState(null);
  const [activeViewPostSnapshot, setActiveViewPostSnapshot] = useState(null);
  const [postsByMode, setPostsByMode] = useState({
    for_you: [],
    following: [],
    local: [],
  });
  const [removedPostIds, setRemovedPostIds] = useState([]);
  const [demotedCreatorIds, setDemotedCreatorIds] = useState([]);
  const [suppressedCreatorTags, setSuppressedCreatorTags] = useState([]);
  const earlyExitCountsRef = useRef({});
  const [refreshTriggerByMode, setRefreshTriggerByMode] = useState({
    for_you: 0,
    following: 0,
    local: 0,
  });
  const triggerRefresh = useCallback(() => {
    setRefreshTriggerByMode((prev) => ({
      ...prev,
      [feedMode]: (prev[feedMode] || 0) + 1,
    }));
  }, [feedMode]);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const { preferences } = useSettings() || {};

  // Overlays & Theatre state
  const [activeAudioPost, setActiveAudioPost] = useState(null);
  const [activeTheatrePost, setActiveTheatrePost] = useState(null);
  const [theatreOriginRect, setTheatreOriginRect] = useState(null);
  const [theatreVideoLoadedData, setTheatreVideoLoadedData] = useState(false);
  const [isTheatreClosing, setIsTheatreClosing] = useState(false);
  const [theatreOverlayState, setTheatreOverlayState] = useState({ overlayEl: null, rotated: false });
  const [isSuggestSheetOpen, setIsSuggestSheetOpen] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [extraSuggestPool, setExtraSuggestPool] = useState([]);
  const [watchedTheatreIds, setWatchedTheatreIds] = useState([]);
  const [watchedSessionTags, setWatchedSessionTags] = useState([]);
  const [watchedSessionCreators, setWatchedSessionCreators] = useState([]);
  const [shownFeedIds, setShownFeedIds] = useState([]);
  const [wellbeingPrompt, setWellbeingPrompt] = useState(null); // { type: '20m'|'45m'|'late_night', minutes }
  const wellbeingSegmentSecondsRef = useRef(0);
  const wellbeingTotalSecondsRef = useRef(0);
  const wellbeingShownRef = useRef(new Set());
  const wellbeingHiddenAtRef = useRef(null);
  const feedScrollRef = useRef(null);
  const savedFeedScrollTopRef = useRef(0);
  const resumeFeedVideoRef = useRef(null);
  const restoreFocusElRef = useRef(null);
  const theatreVideoRef = useRef(null);
  const theatreOpenedAtRef = useRef(0);
  const theatreCloseTimerRef = useRef(null);
  const closeTheatreFnRef = useRef(null);
  const theatreCompletedSentRef = useRef(false);
  const theatreEndedOnceRef = useRef(false);

  React.useEffect(() => { document.title = 'Feed — Drandee'; }, []);
  useNoindex('noindex, follow');

  const { giveRespect, savePost, incrementShare, unreadCount, muteCreator, user, userFeedback, updateUser, markWatched } = useContext(UserContext) || {};
  const dataSaverMode = Boolean(
    preferences?.dataSaverMode || user?.data_saver_mode || user?.dataSaverMode
  );
  const {
    onAutoplayBlockedMute: onTheatreBlockedMute,
    onUnmutedPlaySuccess: onTheatreUnmutedPlaySuccess,
  } = useReelsSound({
    activePostId: activeTheatrePost?.id ?? null,
    activeVideoRef: theatreVideoRef,
    paused: false,
    dataSaverMode,
  });
  const [showLocationPrompt, setShowLocationPrompt] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState('');

  const userCityLabel = (user?.city || user?.state || '').trim();

  const handleOpenLocationPrompt = useCallback(() => {
    setLocationError('');
    setShowLocationPrompt(true);
  }, []);

  const handleConfirmGeolocation = useCallback(async () => {
    if (locationBusy) return;
    setLocationBusy(true);
    setLocationError('');
    try {
      const { city, state } = await detectApproximateCityRegion();
      const res = await fetch('/api/user/location', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city, state }),
      });
      let data = {};
      try {
        data = await res.json();
      } catch (_) {}
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not save your city. Please try again.');
      }
      const savedCity = data.location?.city ?? city;
      const savedState = data.location?.state ?? state;
      updateUser?.({ city: savedCity, state: savedState });
      window.dispatchEvent(new Event('user_updated'));
      setShowLocationPrompt(false);
      setRefreshTriggerByMode((prev) => ({
        ...prev,
        local: (prev.local || 0) + 1,
      }));
    } catch (err) {
      setLocationError(err?.message || 'Could not set location. You can enter your city in Settings.');
    } finally {
      setLocationBusy(false);
    }
  }, [locationBusy, updateUser]);
  
  const handleNotInterested = useCallback(
    async (postId) => {
      if (postId === undefined || postId === null) return;
      const modeItems = (postsByMode[feedMode] || []).filter(
        (p) => p && p.id != null && !String(p.type || '').startsWith('module_')
      );
      const fallbackPost =
        activeTheatrePost && String(activeTheatrePost.id) === String(postId)
          ? activeTheatrePost
          : null;
      const idsToRemove = getNotInterestedRemovalIds(postId, modeItems, fallbackPost);
      const targetPost =
        modeItems.find((p) => String(p.id) === String(postId)) || fallbackPost;
      const creatorId = extractPostCreatorId(targetPost);
      const primaryTag = extractPostTags(targetPost)[0] || '';

      setRemovedPostIds((prev) => {
        const next = [...prev];
        for (const id of idsToRemove) {
          const strId = String(id);
          if (!next.some((x) => String(x) === strId)) next.push(id);
        }
        return next;
      });
      if (activeTheatrePost && idsToRemove.some((id) => String(id) === String(activeTheatrePost.id))) {
        closeTheatreFnRef.current?.('button');
      }
      if (creatorId) {
        const key = `${creatorId}:${primaryTag}`;
        setSuppressedCreatorTags((prev) => (prev.includes(key) ? prev : [...prev, key]));
      }

      try {
        await fetch(`/api/engagement/not-interested/${postId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            creatorId: creatorId || null,
            primaryTag: primaryTag || null,
          }),
        });
      } catch (err) {
        console.log('Failed to mark not interested', err);
      }
    },
    [postsByMode, feedMode, activeTheatrePost]
  );

  const handleReportOrHide = useCallback((postId) => {
    if (postId === undefined || postId === null) return;
    setRemovedPostIds((prev) =>
      prev.some((id) => String(id) === String(postId)) ? prev : [...prev, postId]
    );
    if (activeTheatrePost && String(activeTheatrePost.id) === String(postId)) {
      closeTheatreFnRef.current?.('button');
    }
  }, [activeTheatrePost]);

  // Stable callbacks — prevent Feed useEffect re-firing on every Home render
  const handleViewPost = useCallback((postId, post) => {
    setActiveViewPostId(postId);
    setActiveViewPostSnapshot(post || null);
  }, []);
  const handlePostsLoaded = useCallback((mode, posts) => {
    if (!mode || !Array.isArray(posts)) return;
    setPostsByMode((prev) => (prev[mode] === posts ? prev : { ...prev, [mode]: posts }));
  }, []);
  const handleMore = useCallback((postId, creatorId) => {
    setActiveMorePostId(postId);
    setActiveMoreCreatorId(creatorId ?? null);
  }, []);
  const handleComment = useCallback((postId) => setActiveCommentPostId(postId), []);
  const handleShare = useCallback((postId) => setActiveSharePostId(postId), []);
  const handleSave = useCallback((postId, currentlySaved) => {
    if (currentlySaved) {
      savePost?.(postId, 'Saved', true);
    } else {
      setActiveSavePostId(postId);
    }
  }, [savePost]);

  const handleFeedImpression = useCallback((postId) => {
    if (postId === undefined || postId === null) return;
    const key = String(postId);
    setShownFeedIds((prev) => (prev.includes(key) ? prev : [...prev, key]));
  }, []);

  const sendTheatreEvent = useCallback(({ postId, event, value = null, meta = {} }) => {
    if (!postId || !event) return;
    fetch(`${API_URL}/api/theatre/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ postId, event, value, meta }),
    }).catch(() => {});
  }, []);

  const recordSessionTasteFromPost = useCallback((post) => {
    if (!post) return;
    const tags = extractPostTags(post);
    if (tags.length > 0) {
      setWatchedSessionTags((prev) => {
        const next = [...prev];
        let changed = false;
        for (const t of tags) {
          if (!next.includes(t)) {
            next.push(t);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    const cid = extractPostCreatorId(post);
    if (cid) {
      setWatchedSessionCreators((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
    }
  }, []);

  const resolveTheatreVideoTiming = useCallback((post) => {
    const video = theatreVideoRef.current;
    const rawCurrentTime = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const watchedSeconds = Math.max(0, Number(rawCurrentTime.toFixed(3)));
    const fallbackDur = post?.duration || (post?.durationMs ? post.durationMs / 1000 : 0) || 0;
    const videoDur =
      video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Number(fallbackDur) || 0;
    const completionPct =
      videoDur > 0 ? Math.max(0, Math.min(1, Number((watchedSeconds / videoDur).toFixed(4)))) : 0;
    return { watchedSeconds, completionPct };
  }, []);

  const emitTheatreCloseSignals = useCallback(
    (post, exitMethod = 'button') => {
      if (!post?.id) return;
      const { watchedSeconds, completionPct } = resolveTheatreVideoTiming(post);
      const normalizedExit = ['button', 'escape', 'swipe', 'upnext'].includes(exitMethod)
        ? exitMethod
        : 'button';
      const exitEarly = watchedSeconds < 10;

      sendTheatreEvent({
        postId: post.id,
        event: 'close',
        value: watchedSeconds,
        meta: {
          watchedSeconds,
          completionPct,
          completion_pct: completionPct,
          exit_method: normalizedExit,
          exitMethod: normalizedExit,
          exit_early: exitEarly,
          exitEarly,
          session_seconds: watchedSeconds,
        },
      });

      if (!theatreCompletedSentRef.current && completionPct >= 0.9) {
        theatreCompletedSentRef.current = true;
        sendTheatreEvent({
          postId: post.id,
          event: 'completion',
          value: completionPct,
          meta: { session_seconds: watchedSeconds },
        });
      } else if (exitEarly && completionPct < 0.9) {
        sendTheatreEvent({
          postId: post.id,
          event: 'exit_early',
          value: watchedSeconds,
          meta: { session_seconds: watchedSeconds, exit_method: normalizedExit },
        });
        const cid = extractPostCreatorId(post);
        if (cid) {
          const nextCount = (earlyExitCountsRef.current[cid] || 0) + 1;
          earlyExitCountsRef.current[cid] = nextCount;
          if (nextCount >= 3) {
            setDemotedCreatorIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
          }
        }
      }
    },
    [resolveTheatreVideoTiming, sendTheatreEvent]
  );

  const recordTheatreWatch = useCallback((post) => {
    if (!post?.id) return;
    const elapsedMs = theatreOpenedAtRef.current
      ? Math.max(0, Date.now() - theatreOpenedAtRef.current)
      : 0;
    trackEvent('video_view', { surface: 'theatre', content_type: 'video' });
    fetch('/api/home/watch-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        postId: post.id,
        event: 'theatre_watch',
        watchTime: elapsedMs,
      }),
    }).catch(() => {});
  }, []);

  const pauseAllFeedVideos = useCallback(() => {
    const scope = feedScrollRef.current || document;
    const videos = scope.querySelectorAll?.('video') || [];
    videos.forEach((v) => {
      try {
        v.pause?.();
      } catch {
        // ignore
      }
    });
  }, []);

  const handleOpenTheatre = useCallback(
    (post, meta = {}) => {
      if (!post?.id) return;
      if (theatreCloseTimerRef.current) {
        clearTimeout(theatreCloseTimerRef.current);
        theatreCloseTimerRef.current = null;
      }
      savedFeedScrollTopRef.current = feedScrollRef.current ? feedScrollRef.current.scrollTop : 0;
      resumeFeedVideoRef.current = meta.wasPlaying ? meta.videoEl : null;
      restoreFocusElRef.current =
        meta.triggerEl || (typeof document !== 'undefined' ? document.activeElement : null);

      pauseAllFeedVideos();

      theatreOpenedAtRef.current = Date.now();
      theatreCompletedSentRef.current = false;
      theatreEndedOnceRef.current = false;
      let originRect = null;
      try {
        const rect = meta.triggerEl?.getBoundingClientRect?.();
        if (rect && (rect.width > 0 || rect.height > 0)) {
          originRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
        }
      } catch {
        originRect = null;
      }
      setTheatreOriginRect(originRect);
      setTheatreVideoLoadedData(false);
      setIsTheatreClosing(false);
      setActiveTheatrePost(post);
      setWatchedTheatreIds((prev) =>
        prev.includes(String(post.id)) ? prev : [...prev, String(post.id)]
      );
      recordSessionTasteFromPost(post);
      markWatched?.(post.id, 'home_theatre');
      trackEvent('video_view', { surface: 'theatre', content_type: 'video' });

      const visibleFeed = (postsByMode[feedMode] || []).filter(
        (p) => p && p.id != null && !String(p.type || '').startsWith('module_')
      );
      const feedPosition = Math.max(
        0,
        visibleFeed.findIndex((p) => String(p.id) === String(post.id))
      );
      sendTheatreEvent({
        postId: post.id,
        event: 'open',
        value: feedPosition,
        meta: { feed_position: feedPosition },
      });
    },
    [pauseAllFeedVideos, markWatched, recordSessionTasteFromPost, postsByMode, feedMode, sendTheatreEvent]
  );

  const finalizeCloseTheatre = useCallback(({ restoreFocus = true, resumeFeed = true } = {}) => {
    setIsSuggestSheetOpen(false);
    setActiveTheatrePost(null);
    setTheatreOriginRect(null);
    setTheatreVideoLoadedData(false);
    setIsTheatreClosing(false);
    const savedScroll = savedFeedScrollTopRef.current;
    const scroller = feedScrollRef.current;
    if (scroller && restoreFocus) {
      scroller.scrollTop = savedScroll;
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          if (feedScrollRef.current) feedScrollRef.current.scrollTop = savedScroll;
        });
      }
    }
    const vidToResume = resumeFeedVideoRef.current;
    resumeFeedVideoRef.current = null;
    if (resumeFeed && vidToResume && typeof vidToResume.play === 'function') {
      try {
        Promise.resolve(vidToResume.play()).catch(() => {});
      } catch {
        // ignore autoplay resume error
      }
    }
    const focusTarget = restoreFocusElRef.current;
    restoreFocusElRef.current = null;
    if (restoreFocus && focusTarget && typeof focusTarget.focus === 'function') {
      setTimeout(() => {
        try {
          focusTarget.focus({ preventScroll: true });
        } catch {
          focusTarget.focus();
        }
        if (feedScrollRef.current) feedScrollRef.current.scrollTop = savedScroll;
      }, 0);
    }
  }, []);

  const handleCloseTheatre = useCallback(
    (exitMethod = 'button') => {
      if (!activeTheatrePost || isTheatreClosing) return;
      emitTheatreCloseSignals(activeTheatrePost, exitMethod);
      recordTheatreWatch(activeTheatrePost);
      if (theatreVideoRef.current) {
        try {
          theatreVideoRef.current.pause?.();
        } catch {
          // ignore
        }
      }
      if (prefersReducedMotion) {
        finalizeCloseTheatre();
        return;
      }
      setIsTheatreClosing(true);
      theatreCloseTimerRef.current = setTimeout(() => {
        theatreCloseTimerRef.current = null;
        finalizeCloseTheatre();
      }, 180);
    },
    [activeTheatrePost, isTheatreClosing, prefersReducedMotion, emitTheatreCloseSignals, recordTheatreWatch, finalizeCloseTheatre]
  );
  closeTheatreFnRef.current = handleCloseTheatre;

  const handleSelectUpNext = useCallback(
    (nextPost, railPosition = 0) => {
      if (!nextPost?.id) return;
      if (activeTheatrePost) {
        emitTheatreCloseSignals(activeTheatrePost, 'upnext');
        sendTheatreEvent({
          postId: activeTheatrePost.id,
          event: 'upnext_tap',
          value: Number.isFinite(Number(railPosition)) ? Number(railPosition) : 0,
          meta: {
            from_post: activeTheatrePost.id,
            to_post: nextPost.id,
            rail_position: Number.isFinite(Number(railPosition)) ? Number(railPosition) : 0,
          },
        });
        recordTheatreWatch(activeTheatrePost);
      }
      if (theatreVideoRef.current) {
        try {
          theatreVideoRef.current.pause?.();
        } catch {
          // ignore
        }
      }
      theatreOpenedAtRef.current = Date.now();
      theatreCompletedSentRef.current = false;
      theatreEndedOnceRef.current = false;
      setTheatreOriginRect(null);
      setTheatreVideoLoadedData(false);
      setActiveTheatrePost(nextPost);
      setWatchedTheatreIds((prev) =>
        prev.includes(String(nextPost.id)) ? prev : [...prev, String(nextPost.id)]
      );
      recordSessionTasteFromPost(nextPost);
      markWatched?.(nextPost.id, 'home_theatre');
      trackEvent('video_view', { surface: 'theatre', content_type: 'video' });

      const visibleFeed = (postsByMode[feedMode] || []).filter(
        (p) => p && p.id != null && !String(p.type || '').startsWith('module_')
      );
      const nextPos = Math.max(0, visibleFeed.findIndex((p) => String(p.id) === String(nextPost.id)));
      sendTheatreEvent({
        postId: nextPost.id,
        event: 'open',
        value: nextPos,
        meta: { feed_position: nextPos },
      });
    },
    [activeTheatrePost, emitTheatreCloseSignals, sendTheatreEvent, recordTheatreWatch, recordSessionTasteFromPost, markWatched, postsByMode, feedMode]
  );

  useEffect(() => {
    return () => {
      if (theatreCloseTimerRef.current) clearTimeout(theatreCloseTimerRef.current);
    };
  }, []);

  // Open Theatre directly when navigated from Upload ("See in theatre") or ?theatre=<id>
  const theatreDeepLinkHandledRef = useRef(false);
  useEffect(() => {
    if (theatreDeepLinkHandledRef.current) return;
    const statePost = location.state?.theatrePost;
    const theatreIdParam = searchParams.get('theatre');
    if (statePost && statePost.id != null) {
      theatreDeepLinkHandledRef.current = true;
      handleOpenTheatre(statePost);
      return;
    }
    if (theatreIdParam) {
      const visible = (postsByMode[feedMode] || []).find(
        (p) => p && String(p.id) === String(theatreIdParam)
      );
      if (visible) {
        theatreDeepLinkHandledRef.current = true;
        handleOpenTheatre(visible);
      }
    }
  }, [location.state, searchParams, postsByMode, feedMode, handleOpenTheatre]);

  // Autoplay theatre video with sound-first policy + NotAllowedError muted fallback
  useEffect(() => {
    const v = theatreVideoRef.current;
    if (!activeTheatrePost || !v || typeof v.play !== 'function') return undefined;
    let cancelled = false;
    try {
      v.muted = dataSaverMode;
    } catch {
      // ignore
    }
    try {
      const p = v.play();
      if (p && typeof p.then === 'function') {
        p.then(
          () => {
            if (!cancelled && !v.muted) onTheatreUnmutedPlaySuccess?.();
          },
          (err) => {
            if (cancelled || err?.name === 'AbortError') return;
            onTheatreBlockedMute?.();
            try {
              v.muted = true;
              Promise.resolve(v.play()).catch(() => {});
            } catch {
              // ignore
            }
          }
        );
      } else if (!v.muted) {
        onTheatreUnmutedPlaySuccess?.();
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        onTheatreBlockedMute?.();
      }
    }
    return () => {
      cancelled = true;
    };
  }, [activeTheatrePost, dataSaverMode, onTheatreBlockedMute, onTheatreUnmutedPlaySuccess]);

  const currentFeedItems = useMemo(
    () =>
      (postsByMode[feedMode] || []).filter(
        (p) => p && p.id != null && !String(p.type || '').startsWith('module_')
      ),
    [postsByMode, feedMode]
  );

  // T6a Wellbeing continuous playback tracker (theatre + feed combined)
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const getThresholds = () => ({
      ...DEFAULT_WELLBEING_THRESHOLDS,
      ...(typeof window !== 'undefined' && window.__DRANDEE_WELLBEING_THRESHOLDS__
        ? window.__DRANDEE_WELLBEING_THRESHOLDS__
        : {}),
    });

    const isAnyVideoActivelyPlaying = () => {
      if (document.visibilityState === 'hidden') return false;
      const tVid = theatreVideoRef.current;
      if (tVid && !tVid.paused && !tVid.ended) return true;
      const feedRoot = feedScrollRef.current;
      if (!feedRoot || typeof feedRoot.querySelectorAll !== 'function') return false;
      const feedVideos = feedRoot.querySelectorAll('video');
      for (const vid of feedVideos) {
        if (vid && !vid.paused && !vid.ended) return true;
      }
      return false;
    };

    const tick = () => {
      if (!isAnyVideoActivelyPlaying()) return;
      const thresholds = getThresholds();
      wellbeingSegmentSecondsRef.current += 1;
      wellbeingTotalSecondsRef.current += 1;

      const localHour =
        typeof window !== 'undefined' && Number.isInteger(window.__DRANDEE_TEST_HOUR__)
          ? window.__DRANDEE_TEST_HOUR__
          : new Date().getHours();

      const triggered = evaluateWellbeingThreshold({
        segmentSeconds: wellbeingSegmentSecondsRef.current,
        totalSeconds: wellbeingTotalSecondsRef.current,
        shownThresholds: wellbeingShownRef.current,
        localHour,
        thresholds,
      });

      if (triggered) {
        wellbeingShownRef.current.add(triggered.type);
        setWellbeingPrompt(triggered);
        const activeList = postsByMode[feedMode] || [];
        const eventPostId = activeTheatrePost?.id || activeList[0]?.id || 1;
        sendTheatreEvent({
          postId: eventPostId,
          event: 'wellbeing_shown',
          value: triggered.minutes,
          meta: { type: triggered.type, minutes: triggered.minutes },
        });
      }
    };

    const handleVisibilityChange = () => {
      const thresholds = getThresholds();
      if (document.visibilityState === 'hidden') {
        wellbeingHiddenAtRef.current = Date.now();
      } else if (wellbeingHiddenAtRef.current != null) {
        const awayMs = Date.now() - wellbeingHiddenAtRef.current;
        wellbeingHiddenAtRef.current = null;
        if (awayMs > thresholds.backgroundResetMs) {
          wellbeingSegmentSecondsRef.current = 0;
          wellbeingTotalSecondsRef.current = 0;
        }
      }
    };

    const intervalId = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeTheatrePost, postsByMode, feedMode, sendTheatreEvent]);

  const handleWellbeingKeepWatching = useCallback(() => {
    wellbeingSegmentSecondsRef.current = 0;
    setWellbeingPrompt(null);
  }, []);

  const handleWellbeingTakeBreak = useCallback(() => {
    const promptType = wellbeingPrompt?.type;
    wellbeingSegmentSecondsRef.current = 0;
    wellbeingTotalSecondsRef.current = 0;
    setWellbeingPrompt(null);

    savedFeedScrollTopRef.current = 0;
    resumeFeedVideoRef.current = null;

    if (activeTheatrePost && !isTheatreClosing) {
      handleCloseTheatre('button');
    }
    pauseAllFeedVideos();

    if (feedScrollRef.current) {
      feedScrollRef.current.scrollTop = 0;
      if (typeof feedScrollRef.current.scrollTo === 'function') {
        try {
          feedScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
        } catch {
          feedScrollRef.current.scrollTop = 0;
        }
      }
    }

    if (promptType === 'late_night' && typeof window !== 'undefined' && typeof window.close === 'function') {
      try {
        window.close();
      } catch {
        // Browsers ignore script close for non-scripted tabs; paused feed top fallback stays active
      }
    }
  }, [wellbeingPrompt?.type, activeTheatrePost, isTheatreClosing, handleCloseTheatre, pauseAllFeedVideos]);

  const suggestedPool = useMemo(() => {
    if (!activeTheatrePost) return [];
    const merged = [...currentFeedItems, ...extraSuggestPool];
    return selectSuggestedVideos({
      activePost: activeTheatrePost,
      candidatePosts: merged,
      watchedTheatreIds,
      watchedTags: watchedSessionTags,
      watchedCreators: watchedSessionCreators,
      blockedCreatorIds: user?.blockedUsers || [],
      mutedCreatorIds: [
        ...(user?.mutedCreators || []),
        ...(user?.mutedUsers || []),
        ...(userFeedback?.muted || []),
      ],
      demotedCreatorIds,
      suppressedCreatorTags,
      hiddenPostIds: [
        ...removedPostIds,
        ...(userFeedback?.notInterested || []),
        ...(userFeedback?.reported || []),
      ],
      userCity: user?.city || '',
      userState: user?.state || '',
      limit: 10,
    });
  }, [
    activeTheatrePost,
    currentFeedItems,
    extraSuggestPool,
    watchedTheatreIds,
    watchedSessionTags,
    watchedSessionCreators,
    user?.blockedUsers,
    user?.mutedCreators,
    user?.mutedUsers,
    user?.city,
    user?.state,
    userFeedback?.muted,
    userFeedback?.notInterested,
    userFeedback?.reported,
    demotedCreatorIds,
    suppressedCreatorTags,
    removedPostIds,
  ]);

  const handleOpenSuggestions = useCallback(async () => {
    setIsSuggestSheetOpen(true);
    if (suggestedPool.length >= 10) return;
    setSuggestLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/home/feed?mode=for_you&limit=25`);
      if (res.ok) {
        const json = await res.json();
        const extra = json?.data?.items || json?.posts || [];
        if (Array.isArray(extra) && extra.length > 0) {
          setExtraSuggestPool(extra);
        }
      }
    } catch {
      // Keep local candidates cleanly
    } finally {
      setSuggestLoading(false);
    }
  }, [suggestedPool.length]);

  const handleTheatreCreatorClick = useCallback(
    (creatorInfo) => {
      const path = resolveProfilePath(creatorInfo);
      if (!path) return;
      if (theatreCloseTimerRef.current) {
        clearTimeout(theatreCloseTimerRef.current);
        theatreCloseTimerRef.current = null;
      }
      if (activeTheatrePost) {
        emitTheatreCloseSignals(activeTheatrePost, 'button');
        recordTheatreWatch(activeTheatrePost);
      }
      if (theatreVideoRef.current) {
        try {
          theatreVideoRef.current.pause?.();
        } catch {
          // ignore
        }
      }
      setActiveCommentPostId(null);
      setActiveSharePostId(null);
      setActiveSavePostId(null);
      setActiveReportPostId(null);
      setIsSuggestSheetOpen(false);
      finalizeCloseTheatre({ restoreFocus: false, resumeFeed: false });
      navigate(path);
    },
    [activeTheatrePost, emitTheatreCloseSignals, recordTheatreWatch, finalizeCloseTheatre, navigate]
  );

  const upNextPosts = useMemo(() => {
    if (!activeTheatrePost) return [];
    return selectUpNextPosts({
      activePost: activeTheatrePost,
      candidatePosts: currentFeedItems,
      watchedTheatreIds,
      watchedTags: watchedSessionTags,
      watchedCreators: watchedSessionCreators,
      shownPostIds: shownFeedIds,
      blockedCreatorIds: user?.blockedUsers || [],
      mutedCreatorIds: [
        ...(user?.mutedCreators || []),
        ...(user?.mutedUsers || []),
        ...(userFeedback?.muted || []),
      ],
      demotedCreatorIds,
      suppressedCreatorTags,
      hiddenPostIds: [
        ...removedPostIds,
        ...(userFeedback?.notInterested || []),
        ...(userFeedback?.reported || []),
      ],
    });
  }, [
    activeTheatrePost,
    currentFeedItems,
    watchedTheatreIds,
    watchedSessionTags,
    watchedSessionCreators,
    shownFeedIds,
    user?.blockedUsers,
    user?.mutedCreators,
    user?.mutedUsers,
    userFeedback?.muted,
    userFeedback?.notInterested,
    userFeedback?.reported,
    demotedCreatorIds,
    suppressedCreatorTags,
    removedPostIds,
  ]);

  const theatreSources = useMemo(() => buildTheatreSources(activeTheatrePost), [activeTheatrePost]);

  const resolvedTheatrePost = useMemo(() => {
    if (!activeTheatrePost) return null;
    return (
      currentFeedItems.find((p) => String(p.id) === String(activeTheatrePost.id)) ||
      activeTheatrePost
    );
  }, [currentFeedItems, activeTheatrePost]);

  const theatreThumb = useMemo(
    () => getPostThumbSources(resolvedTheatrePost),
    [resolvedTheatrePost]
  );

  const feedInteractionProps = useMemo(() => ({
    onAudioClick: (post) => setActiveAudioPost(post),
    onTagClick: (tag) => navigate(`/tag/${String(tag).replace(/^#+/, '')}`),
    onOpenTheatre: handleOpenTheatre,
    onViewsClick: (postId, creatorId) => {
      const matched = (postsByMode[feedMode] || []).find((p) => String(p.id) === String(postId));
      setActiveViewsInfo({
        postId,
        isOwner: Boolean(user?.id) && String(creatorId) === String(user.id),
        viewCount: matched?.stats?.views ?? matched?.views ?? matched?.watchCount ?? 0,
      });
    },
  }), [feedMode, navigate, postsByMode, user?.id, handleOpenTheatre]);
  
  return (
    <>
      <main className="h-[100dvh] overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)] pb-[calc(64px+env(safe-area-inset-bottom,0px))] lg:pb-6 lg:pl-[240px] lg:pt-16">
        <section className="mx-auto flex h-full w-full max-w-[640px] md:max-w-[760px] lg:max-w-[600px] flex-col lg:border-x lg:border-[var(--border)] bg-[var(--bg-primary)]">
          <header className="flex-none border-b border-[var(--border)] bg-[var(--bg-primary)]">
            <div className="mx-auto flex min-h-16 w-full max-w-lg items-center justify-between px-4 pt-[env(safe-area-inset-top)] lg:hidden">
              <div className="flex items-center gap-3">
                <span className="logo-chip">
                  <DrandeeLogo className="w-8 h-8" />
                </span>
                <DrandeeWordmark className="text-xl" showGradient={false} />
              </div>
              <div className="flex items-center gap-2">
              <Link
                to="/explore"
                className="inline-flex h-11 items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 text-[13px] font-semibold text-[var(--text-primary)] no-underline hover:border-[#FF073A]"
              >
                Explore
              </Link>
              <button 
                onClick={() => navigate('/search')}
                className="grid h-11 w-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-0 text-[var(--text-primary)]"
                aria-label="Search posts and creators"
              >
                <Search size={22} strokeWidth={2} />
              </button>
              <button 
                className="relative grid h-11 w-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-0 text-[var(--text-primary)]"
                onClick={() => navigate('/notifications')}
                aria-label="Open notifications"
              >
                <Bell size={22} strokeWidth={2} />
                <AnimatePresence>
                  {unreadCount > 0 && (
                    <motion.span 
                      initial={{ scale: 0 }}
                      animate={{ scale: [0, 1.2, 1], transition: { duration: 0.5, ease: 'easeOut' } }}
                      exit={{ scale: 0 }}
                      key={unreadCount}
                      className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border border-[var(--bg-primary)] bg-[var(--primary)] px-1 text-[10px] font-bold text-white shadow-sm"
                    >
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
              {isDesktop && (
                <button
                  onClick={triggerRefresh}
                  className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-0 text-[var(--text-primary)]"
                  aria-label="Refresh feed"
                >
                  <RefreshCw size={18} strokeWidth={2} />
                </button>
              )}
              </div>
            </div>

            <div className="px-4 pb-2 lg:pt-2">
              <button
                type="button"
                data-testid="home-search-field"
                onClick={() => navigate('/search')}
                aria-label="Search Drandee"
                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3.5 text-left text-[14px] text-[var(--text-muted)] transition-colors hover:border-[var(--text-muted)]"
              >
                <Search size={16} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                <span className="truncate">Search creators, reels, tags…</span>
              </button>
            </div>

            <FeedModeTabs mode={feedMode} setMode={setFeedMode} />

            {/* Location status bar: pin+city tag when set; Set location button when unset */}
            <div className="flex items-center justify-between px-4 py-1.5 border-t border-[var(--border)] bg-[var(--bg-elevated,var(--bg-secondary))]">
              {userCityLabel ? (
                <button
                  type="button"
                  data-testid="home-location-tag"
                  onClick={() => navigate('/settings')}
                  aria-label={`Location set to ${userCityLabel}. Change in Settings`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--bg-primary)] border border-[var(--border)] text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--primary)] transition-colors min-h-[44px]"
                >
                  <MapPin size={13} className="text-[var(--primary)]" aria-hidden="true" />
                  <span>{userCityLabel}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="home-set-location-btn"
                  onClick={handleOpenLocationPrompt}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--primary-btn,var(--primary))] text-white text-[12px] font-semibold hover:bg-[var(--primary-dark)] transition-colors min-h-[44px]"
                >
                  <MapPin size={13} aria-hidden="true" />
                  <span>Set location</span>
                </button>
              )}
              <span className="text-[11px] text-[var(--text-muted)]">
                {userCityLabel ? 'Local discovery active' : 'City-level only'}
              </span>
            </div>
          </header>
      
          <section className="relative h-full w-full flex-1 overflow-hidden" aria-label="Home feed">
            <div
              key={feedMode}
              id={`feed-panel-${feedMode}`}
              role="tabpanel"
              aria-labelledby={`feed-tab-${feedMode}`}
              className="h-full w-full"
            >
              <Feed
                mode={feedMode}
                isActive={true}
                onMore={handleMore}
                onComment={handleComment}
                onShare={handleShare}
                onSave={handleSave}
                onRespect={giveRespect}
                removedPostIds={removedPostIds}
                demotedCreatorIds={demotedCreatorIds}
                onViewPost={handleViewPost}
                onPostsLoaded={handlePostsLoaded}
                onRequestLocation={handleOpenLocationPrompt}
                refreshTrigger={refreshTriggerByMode[feedMode] || 0}
                interactionProps={feedInteractionProps}
                scrollContainerRef={feedScrollRef}
                suspendPlayback={Boolean(activeTheatrePost)}
                onPostImpression={handleFeedImpression}
              />
            </div>
          </section>
        </section>
        <Suspense fallback={null}>
          <Navbar
            onHomeTap={() => window.dispatchEvent(new CustomEvent('feed_scroll_top'))}
            onHomeDoubleTap={triggerRefresh}
          />
        </Suspense>
      </main>
      {showLocationPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="location-consent-title"
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 px-4"
          onClick={() => !locationBusy && setShowLocationPrompt(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full bg-[var(--primary)]/15 flex items-center justify-center text-[var(--primary)]">
                <MapPin size={20} aria-hidden="true" />
              </div>
              <h2 id="location-consent-title" className="text-[17px] font-bold text-[var(--text-primary)]">
                Set your city for Local feed
              </h2>
            </div>
            <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
              Drandee asks your browser once for approximate location to look up your city and region.
              Exact GPS coordinates are never saved or tracked, and you can change or remove your city anytime in Settings.
            </p>
            {locationError && (
              <div role="alert" className="rounded-xl border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-[13px] text-[var(--text-primary)]">
                {locationError}
              </div>
            )}
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={handleConfirmGeolocation}
                disabled={locationBusy}
                className="w-full min-h-[44px] rounded-xl bg-[var(--primary-btn,var(--primary))] text-white font-semibold text-[14px] hover:bg-[var(--primary-dark)] disabled:opacity-60"
              >
                {locationBusy ? 'Detecting city...' : 'Use current location'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLocationPrompt(false);
                  navigate('/settings');
                }}
                disabled={locationBusy}
                className="w-full min-h-[44px] rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] text-[var(--text-primary)] font-medium text-[14px]"
              >
                Enter manually in Settings
              </button>
              <button
                type="button"
                onClick={() => setShowLocationPrompt(false)}
                disabled={locationBusy}
                className="w-full min-h-[44px] rounded-xl text-[var(--text-muted)] text-[13px] font-medium"
              >
                Not now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Modals/Overlays */}
      <ErrorBoundary variant="route">
      {!!activeMorePostId && (
        <Suspense fallback={null}>
          <MoreMenu
            isOpen={!!activeMorePostId}
            onClose={() => { setActiveMorePostId(null); setActiveMoreCreatorId(null); }}
            postId={activeMorePostId}
            creatorId={activeMoreCreatorId}
            onNotInterested={handleNotInterested}
            onHide={handleReportOrHide}
            onMute={muteCreator}
            onReport={(postId) => {
              setActiveReportPostId(postId);
            }}
          />
        </Suspense>
      )}
      
      {!!activeCommentPostId && (
        <Suspense fallback={null}>
          <CommentModal
            isOpen={!!activeCommentPostId}
            onClose={() => setActiveCommentPostId(null)}
            postId={activeCommentPostId}
            theatrePlacement={Boolean(resolvedTheatrePost)}
            portalTarget={theatreOverlayState.overlayEl}
            isRotated={theatreOverlayState.rotated}
            reducedMotion={prefersReducedMotion}
          />
        </Suspense>
      )}
      
      {!!activeReportPostId && (
        <Suspense fallback={null}>
          <ReportModal
            isOpen={!!activeReportPostId}
            onClose={() => setActiveReportPostId(null)}
            onSubmitted={handleReportOrHide}
            postId={activeReportPostId}
            portalTarget={resolvedTheatrePost ? theatreOverlayState.overlayEl : null}
          />
        </Suspense>
      )}
      
      {!!activeViewsInfo?.postId && (
        <Suspense fallback={null}>
          <ViewersModal
            isOpen={!!activeViewsInfo?.postId}
            onClose={() => setActiveViewsInfo(null)}
            postId={activeViewsInfo?.postId}
            isOwner={Boolean(activeViewsInfo?.isOwner)}
            viewCount={activeViewsInfo?.viewCount ?? 0}
          />
        </Suspense>
      )}

      {!!activeSavePostId && (
        <Suspense fallback={null}>
          <SaveModal
            isOpen={!!activeSavePostId}
            onClose={() => setActiveSavePostId(null)}
            postId={activeSavePostId}
            theatrePlacement={Boolean(resolvedTheatrePost)}
            portalTarget={theatreOverlayState.overlayEl}
            isRotated={theatreOverlayState.rotated}
            reducedMotion={prefersReducedMotion}
          />
        </Suspense>
      )}

      {!!activeSharePostId && (
        <Suspense fallback={null}>
          <ShareModal
            isOpen={!!activeSharePostId}
            onClose={() => setActiveSharePostId(null)}
            postId={activeSharePostId}
            post={(postsByMode[feedMode] || []).find((p) => String(p?.id) === String(activeSharePostId)) || activeTheatrePost || null}
            theatrePlacement={Boolean(resolvedTheatrePost)}
            portalTarget={theatreOverlayState.overlayEl}
            isRotated={theatreOverlayState.rotated}
            reducedMotion={prefersReducedMotion}
            onShareComplete={() => {
              if (incrementShare && activeSharePostId) incrementShare(activeSharePostId);
            }}
          />
        </Suspense>
      )}

      <AnimatePresence>
        {activeAudioPost && (
          <Suspense fallback={null}>
            <AudioPage
              post={activeAudioPost}
              audioId={activeAudioPost.audioId || activeAudioPost.audio_id || null}
              audioName={activeAudioPost.audioName || activeAudioPost.audio_name || null}
              audioCreator={activeAudioPost.audioCreator || activeAudioPost.creator?.username || activeAudioPost.creator?.displayName || null}
              onClose={() => setActiveAudioPost(null)}
              onUseAudio={() => {
                setActiveAudioPost(null);
                navigate('/upload');
              }}
              onPlayReel={(reel) => {
                setActiveAudioPost(null);
                navigate(`/reels?postId=${reel.id}`);
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {activeViewPostId && (
        <Suspense fallback={null}>
          <ProfileContentViewer
            posts={(postsByMode[feedMode] || []).filter((p) => p && p.id != null && !String(p.type || '').startsWith('module_'))}
            selectedPostId={activeViewPostId}
            selectedPostSnapshot={activeViewPostSnapshot}
            tab="all"
            onClose={() => { setActiveViewPostId(null); setActiveViewPostSnapshot(null); }}
            onNavigate={() => {}}
          />
        </Suspense>
      )}

      <TheatreMode
        open={Boolean(resolvedTheatrePost)}
        exiting={isTheatreClosing}
        originRect={theatreOriginRect}
        onSwipeUp={handleOpenSuggestions}
        onOverlayStateChange={setTheatreOverlayState}
        onClose={(exitMethod) => {
          if (activeCommentPostId || activeSharePostId || activeSavePostId || activeReportPostId || isSuggestSheetOpen) {
            return;
          }
          handleCloseTheatre(exitMethod || 'escape');
        }}
      >
        {resolvedTheatrePost && (
          <div className="relative w-full h-full flex items-center justify-center bg-black">
            <video
              key={String(resolvedTheatrePost.id)}
              ref={theatreVideoRef}
              data-testid="theatre-player-video"
              src={theatreSources[0]?.src || undefined}
              poster={!theatreVideoLoadedData ? theatreThumb.src || undefined : undefined}
              playsInline
              onLoadedData={() => setTheatreVideoLoadedData(true)}
              onEnded={() => {
                const video = theatreVideoRef.current;
                const dur = video && Number.isFinite(video.duration) ? video.duration : 0;
                theatreEndedOnceRef.current = true;
                if (!theatreCompletedSentRef.current) {
                  theatreCompletedSentRef.current = true;
                  sendTheatreEvent({
                    postId: resolvedTheatrePost.id,
                    event: 'completion',
                    value: 1,
                    meta: { session_seconds: dur },
                  });
                }
              }}
              onPlay={() => {
                if (theatreEndedOnceRef.current) {
                  theatreEndedOnceRef.current = false;
                  sendTheatreEvent({
                    postId: resolvedTheatrePost.id,
                    event: 'rewatch',
                    value: 1,
                  });
                }
              }}
              className="w-full h-full object-contain bg-black"
            />
            <TheatreControls
              videoRef={theatreVideoRef}
              sources={theatreSources}
              title={resolvedTheatrePost.caption || resolvedTheatrePost.content?.caption || ''}
              creator={resolvedTheatrePost.creator?.username || resolvedTheatrePost.creatorUsername || ''}
              creatorId={resolvedTheatrePost.creator?.id ?? resolvedTheatrePost.creatorId ?? resolvedTheatrePost.user_id ?? null}
              creatorAvatar={resolveMediaUrl(resolvedTheatrePost.creator?.avatarUrl || resolvedTheatrePost.creatorAvatarUrl || null) || ''}
              respected={Boolean(
                resolvedTheatrePost.userInteraction?.hasRespected ||
                  resolvedTheatrePost.hasRespected ||
                  resolvedTheatrePost.has_respected ||
                  user?.respectedVideos?.some((id) => String(id) === String(resolvedTheatrePost.id))
              )}
              saved={Boolean(
                resolvedTheatrePost.userInteraction?.hasSaved ||
                  resolvedTheatrePost.hasSaved ||
                  resolvedTheatrePost.has_saved ||
                  user?.savedPosts?.some((id) => String(id) === String(resolvedTheatrePost.id))
              )}
              respectsCount={resolvedTheatrePost.stats?.respects ?? resolvedTheatrePost.totalRespects ?? resolvedTheatrePost.respects ?? 0}
              commentsCount={resolvedTheatrePost.stats?.comments ?? resolvedTheatrePost.comments ?? 0}
              sharesCount={resolvedTheatrePost.stats?.shares ?? resolvedTheatrePost.shares ?? 0}
              savesCount={resolvedTheatrePost.saves ?? resolvedTheatrePost.stats?.saves ?? 0}
              saveUsesPicker={Boolean(savePost)}
              captionsAvailable={Boolean(
                resolvedTheatrePost.captions ||
                  resolvedTheatrePost.subtitles ||
                  resolvedTheatrePost.captionUrl ||
                  resolvedTheatrePost.tracks?.length
              )}
              shareUrl={postUrl(resolvedTheatrePost.id)}
              onRespect={() => giveRespect?.(resolvedTheatrePost.id, false, 'theatre')}
              onSave={() => {
                const isCurrentlySaved = Boolean(
                  resolvedTheatrePost.userInteraction?.hasSaved ||
                    resolvedTheatrePost.hasSaved ||
                    resolvedTheatrePost.has_saved ||
                    user?.savedPosts?.some((id) => String(id) === String(resolvedTheatrePost.id))
                );
                return handleSave(resolvedTheatrePost.id, isCurrentlySaved);
              }}
              onComment={() => handleComment(resolvedTheatrePost.id)}
              onShare={() => handleShare(resolvedTheatrePost.id)}
              onReport={() => setActiveReportPostId(resolvedTheatrePost.id)}
              onOpenSuggestions={handleOpenSuggestions}
              onCreatorClick={handleTheatreCreatorClick}
              onClose={(exitMethod) => handleCloseTheatre(exitMethod || 'button')}
              onQualityChange={({ from, to }) =>
                sendTheatreEvent({
                  postId: resolvedTheatrePost.id,
                  event: 'quality_change',
                  meta: { quality_from: from, quality_to: to },
                })
              }
              onSpeedChange={({ from, to }) =>
                sendTheatreEvent({
                  postId: resolvedTheatrePost.id,
                  event: 'speed_change',
                  value: to,
                  meta: { speed_rate: to, quality_from: String(from), quality_to: String(to) },
                })
              }
              playing={true}
              duration={resolvedTheatrePost.duration || (resolvedTheatrePost.durationMs ? resolvedTheatrePost.durationMs / 1000 : 0)}
              upNextItems={upNextPosts.slice(0, 3)}
              onSelectUpNext={handleSelectUpNext}
              renderAboveSeekBar={({ controlsVisible, nearEnd, hasEnded }) => (
                <UpNextRail
                  items={upNextPosts}
                  visible={(controlsVisible || nearEnd) && !hasEnded}
                  onSelect={handleSelectUpNext}
                  onCreatorClick={handleTheatreCreatorClick}
                  onMoreVideos={handleOpenSuggestions}
                  reducedMotion={prefersReducedMotion}
                />
              )}
            />
          </div>
        )}
      </TheatreMode>

      <SuggestSheet
        open={Boolean(resolvedTheatrePost) && isSuggestSheetOpen}
        items={suggestedPool}
        loading={suggestLoading}
        onSelect={handleSelectUpNext}
        onCreatorClick={handleTheatreCreatorClick}
        onClose={() => setIsSuggestSheetOpen(false)}
        portalTarget={theatreOverlayState.overlayEl}
        reducedMotion={prefersReducedMotion}
      />

      <WellbeingCard
        open={Boolean(wellbeingPrompt)}
        type={wellbeingPrompt?.type || '20m'}
        onKeepWatching={handleWellbeingKeepWatching}
        onTakeBreak={handleWellbeingTakeBreak}
        onDismiss={handleWellbeingKeepWatching}
        reducedMotion={prefersReducedMotion}
      />
      </ErrorBoundary>
    </>
  );
};

export default Home;
