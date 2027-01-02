import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bookmark, CheckCircle2, Film, Hash, Play, Search as SearchIcon, SlidersHorizontal, User, X } from 'lucide-react';
import Navbar from '../components/Navbar';
import { SearchBar } from '../components/search/SearchBar';
import { SuggestList, flattenSuggestions } from '../components/search/SuggestList';
import { SavedSearches } from '../components/search/SavedSearches';
import { RecentSearches } from '../components/search/RecentSearches';
import { TrendingSearches } from '../components/search/TrendingSearches';
import { TextPostCard } from '../components/feed/TextPostCard';
import { MediaThumb } from '../components/common/MediaThumb';
import { SafeImage } from '../components/common/SafeImage';
import { UserContext } from '../context/UserContext';
import { HighlightText } from '../utils/highlightText';
import { normalizePost } from '../utils/normalizePost';
import { getPostThumbSources } from '../utils/media';
import { consumeProfileScrollPosition, openPostFromGrid } from '../utils/postNavigation';
import { extractOperatorChips, removeOperatorToken } from '../utils/searchOperatorsClient';
import { formatNumber } from '../utils/formatNumber';
import { applySeoHead } from '../utils/seoHead';
import { safeJson } from '../utils/safeFetch';
import './Search.css';

export const SEARCH_TABS = [
  { id: 'all', label: 'All' },
  { id: 'reels', label: 'Reels' },
  { id: 'theatre', label: 'Theatre' },
  { id: 'photos', label: 'Photos' },
  { id: 'text', label: 'Text' },
  { id: 'people', label: 'People' },
  { id: 'tags', label: 'Tags' },
];

const SORT_OPTIONS = [
  { id: 'relevance', label: 'Relevance' },
  { id: 'new', label: 'New' },
  { id: 'top', label: 'Top' },
];

const DATE_OPTIONS = [
  { id: 'day', label: '24h' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

const DURATION_OPTIONS = [
  { id: 'short', label: 'Short' },
  { id: 'medium', label: 'Medium' },
  { id: 'long', label: 'Long' },
];

const VALID_TABS = new Set(SEARCH_TABS.map((t) => t.id));
const VALID_SORTS = new Set(SORT_OPTIONS.map((o) => o.id));
const VALID_DATES = new Set(DATE_OPTIONS.map((o) => o.id));
const VALID_DURATIONS = new Set(DURATION_OPTIONS.map((o) => o.id));

function parseMultiList(rawValue, validSet) {
  return String(rawValue || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && s !== 'any' && validSet.has(s));
}

function formatDurationLabel(seconds) {
  const sec = Number(seconds);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

function getPostKind(post) {
  const ct = String(post?.content_type || '').toLowerCase();
  const pt = String(post?.post_type || post?.type || '').toLowerCase();
  if (ct === 'reel') return 'reel';
  if (ct === 'long_form' || pt === 'landscape') return 'theatre';
  if (ct === 'text' || ct === 'poll' || pt === 'text' || pt === 'poll') return 'text';
  if (['photo', 'image', 'carousel'].includes(ct) || pt === 'image' || pt === 'photo') return 'photo';
  if (post?.video_url || post?.videoUrl || post?.content?.videoUrl) return 'reel';
  if (post?.text_body || post?.textBody) return 'text';
  return 'photo';
}

export function SearchPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    user,
    followUser,
    unfollowUser,
    giveRespect,
    savePost,
    incrementShare,
  } = useContext(UserContext) || {};

  const isAuthenticated = Boolean(user?.id);

  const urlQ = searchParams.get('q') || '';
  const urlTabRaw = searchParams.get('tab') || 'all';
  const urlTab = VALID_TABS.has(urlTabRaw) ? urlTabRaw : 'all';
  const urlSortRaw = searchParams.get('sort') || 'relevance';
  const urlSort = VALID_SORTS.has(urlSortRaw) ? urlSortRaw : 'relevance';
  const urlDateList = useMemo(() => parseMultiList(searchParams.get('date'), VALID_DATES), [searchParams]);
  const urlDurationList = useMemo(() => parseMultiList(searchParams.get('duration'), VALID_DURATIONS), [searchParams]);
  const urlDateParam = urlDateList.length > 0 ? urlDateList.join(',') : 'any';
  const urlDurationParam = urlDurationList.length > 0 ? urlDurationList.join(',') : 'any';

  const currentRouteKey = useMemo(() => {
    const qs = searchParams.toString();
    return qs ? `/search?${qs}` : '/search';
  }, [searchParams]);

  const [inputValue, setInputValue] = useState(urlQ);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestions, setSuggestions] = useState({ people: [], tags: [], queries: [] });
  const [activeSuggestIndex, setActiveSuggestIndex] = useState(-1);
  const [filtersOpen, setFiltersOpen] = useState(
    () => urlSort !== 'relevance' || urlDateList.length > 0 || urlDurationList.length > 0
  );

  const [savedItems, setSavedItems] = useState([]);
  const [recentItems, setRecentItems] = useState([]);
  const [trendingItems, setTrendingItems] = useState([]);
  const [trendingLoading, setTrendingLoading] = useState(false);

  const [results, setResults] = useState({
    posts: [],
    people: [],
    tags: [],
    total: 0,
    nextCursor: null,
    didYouMean: null,
    tabNote: null,
    switchedTab: null,
  });
  const [resultsLoading, setResultsLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [followOverrides, setFollowOverrides] = useState({});

  const inputRef = useRef(null);
  const sentinelRef = useRef(null);
  const suggestAbortRef = useRef(null);
  const resultsAbortRef = useRef(null);
  const restoredScrollRef = useRef('');
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  const skipAutoSwitchFetchRef = useRef(null);

  const activeFilterCount =
    (urlSort !== 'relevance' ? 1 : 0) + urlDateList.length + urlDurationList.length;

  useEffect(() => {
    const hasFilterParams = Boolean(
      urlQ.trim() ||
      (urlTab && urlTab !== 'all') ||
      activeFilterCount > 0
    );
    applySeoHead({
      title: urlQ.trim() ? `${urlQ.trim()} — Search Drandee` : 'Search Drandee — Creators, Reels & Topics',
      description: 'Search Drandee in Tamil, Hindi, and English across Reels, Theatre videos, Photos, Text posts, Creators, and Hashtags.',
      canonicalPath: '/search',
      noindex: hasFilterParams,
      robots: hasFilterParams ? 'noindex, follow' : undefined,
    });
  }, [urlQ, urlTab, activeFilterCount]);

  useEffect(() => {
    setInputValue(urlQ);
  }, [urlQ]);

  const operatorChips = useMemo(() => extractOperatorChips(inputValue), [inputValue]);
  const flatSuggestions = useMemo(() => flattenSuggestions(suggestions), [suggestions]);
  const hasSuggestions = flatSuggestions.length > 0;
  const isSuggestDropdownOpen = Boolean(showSuggestions && inputValue.trim().length >= 2 && (suggestLoading || hasSuggestions));
  const activeDescendantId =
    isSuggestDropdownOpen && activeSuggestIndex >= 0 && activeSuggestIndex < flatSuggestions.length
      ? `search-suggest-opt-${activeSuggestIndex}`
      : undefined;

  // Discovery lists (saved, recent, trending)
  const fetchEmptyDiscovery = useCallback(async () => {
    setTrendingLoading(true);
    try {
      const requests = [
        fetch('/api/search/trending').then((r) => (r.ok ? safeJson(r, null) : null)).catch(() => null),
      ];
      if (isAuthenticated) {
        requests.push(fetch('/api/search/recent').then((r) => (r.ok ? safeJson(r, null) : null)).catch(() => null));
        requests.push(fetch('/api/search/saved').then((r) => (r.ok ? safeJson(r, null) : null)).catch(() => null));
      }
      const [trendData, recentData, savedData] = await Promise.all(requests);
      if (trendData && Array.isArray(trendData.trending)) {
        setTrendingItems(trendData.trending);
      }
      if (recentData && Array.isArray(recentData.recent)) {
        setRecentItems(recentData.recent);
      }
      if (savedData && Array.isArray(savedData.saved)) {
        setSavedItems(savedData.saved);
      }
    } finally {
      setTrendingLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchEmptyDiscovery();
  }, [fetchEmptyDiscovery]);

  // Debounced S1 autocomplete suggestions (200ms)
  useEffect(() => {
    const trimmed = inputValue.trim();
    if (!showSuggestions || trimmed.length < 2) {
      if (suggestAbortRef.current) suggestAbortRef.current.abort();
      setSuggestions({ people: [], tags: [], queries: [] });
      setSuggestLoading(false);
      setActiveSuggestIndex(-1);
      return undefined;
    }

    const controller = new AbortController();
    suggestAbortRef.current = controller;
    setSuggestLoading(true);

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search/suggest?q=${encodeURIComponent(trimmed)}&limit=8`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Suggest failed');
        const data = await safeJson(res, null);
        if (!controller.signal.aborted) {
          setSuggestions({
            people: Array.isArray(data?.people) ? data.people : [],
            tags: Array.isArray(data?.tags) ? data.tags : [],
            queries: Array.isArray(data?.queries) ? data.queries : [],
          });
          setActiveSuggestIndex(-1);
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && !controller.signal.aborted) {
          setSuggestions({ people: [], tags: [], queries: [] });
        }
      } finally {
        if (!controller.signal.aborted) {
          setSuggestLoading(false);
        }
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [inputValue, showSuggestions]);

  // S2+S3 Search execution
  const fetchSearchResults = useCallback(
    async ({ q, tab, sort, date, duration, cursor = null, append = false }) => {
      const trimmed = String(q || '').trim();
      if (!trimmed) {
        setResults({ posts: [], people: [], tags: [], total: 0, nextCursor: null, didYouMean: null, tabNote: null });
        setResultsLoading(false);
        setLoadingMore(false);
        setSearchError('');
        return;
      }

      if (!append && resultsAbortRef.current) {
        resultsAbortRef.current.abort();
      }
      const controller = new AbortController();
      if (!append) {
        resultsAbortRef.current = controller;
        setResultsLoading(true);
      } else {
        setLoadingMore(true);
      }
      setSearchError('');

      try {
        const params = new URLSearchParams();
        params.set('q', trimmed);
        params.set('tab', tab || 'all');
        params.set('sort', sort || 'relevance');
        params.set('date', date || 'any');
        params.set('duration', duration || 'any');
        if (cursor) params.set('cursor', cursor);

        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await safeJson(res, {});
        if (!res.ok) {
          throw new Error(data?.error || `Search failed (${res.status})`);
        }
        if (controller.signal.aborted) return;

        if (data?.switchedTab && data?.tab && data.tab !== tab) {
          const synced = new URLSearchParams(searchParamsRef.current);
          synced.set('tab', data.tab);
          skipAutoSwitchFetchRef.current = `${trimmed}|${data.tab}|${sort || 'relevance'}|${date || 'any'}|${duration || 'any'}`;
          setSearchParams(synced, { replace: true });
        }

        const nextPosts = Array.isArray(data?.posts) ? data.posts : [];
        const nextPeople = Array.isArray(data?.people) ? data.people : [];
        const nextTags = Array.isArray(data?.tags) ? data.tags : [];

        setResults((prev) => {
          if (!append) {
            return {
              posts: nextPosts,
              people: nextPeople,
              tags: nextTags,
              total: Number(data?.total ?? (nextPosts.length + nextPeople.length + nextTags.length)),
              nextCursor: data?.nextCursor || null,
              didYouMean: data?.didYouMean || null,
              tabNote: data?.tabNote || null,
              switchedTab: data?.switchedTab && data?.tab ? data.tab : null,
            };
          }
          const seenPosts = new Set(prev.posts.map((p) => String(p.id)));
          const mergedPosts = [...prev.posts, ...nextPosts.filter((p) => !seenPosts.has(String(p.id)))];
          const seenPeople = new Set(prev.people.map((u) => String(u.id)));
          const mergedPeople = [...prev.people, ...nextPeople.filter((u) => !seenPeople.has(String(u.id)))];
          const seenTags = new Set(prev.tags.map((t) => String(t.name)));
          const mergedTags = [...prev.tags, ...nextTags.filter((t) => !seenTags.has(String(t.name)))];
          return {
            posts: mergedPosts,
            people: mergedPeople,
            tags: mergedTags,
            total: Math.max(prev.total, Number(data?.total ?? (mergedPosts.length + mergedPeople.length + mergedTags.length))),
            nextCursor: data?.nextCursor || null,
            didYouMean: prev.didYouMean || data?.didYouMean || null,
            tabNote: data?.tabNote || prev.tabNote || null,
            switchedTab: prev.switchedTab || null,
          };
        });
      } catch (err) {
        if (err?.name !== 'AbortError' && !controller.signal.aborted) {
          setResults({ posts: [], people: [], tags: [], total: 0, nextCursor: null, didYouMean: null, tabNote: null });
          setSearchError(err?.message || 'Could not load search results. Please try again.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setResultsLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [setSearchParams]
  );

  useEffect(() => {
    const sig = `${urlQ.trim()}|${urlTab || 'all'}|${urlSort || 'relevance'}|${urlDateParam || 'any'}|${urlDurationParam || 'any'}`;
    if (skipAutoSwitchFetchRef.current === sig) {
      skipAutoSwitchFetchRef.current = null;
      return;
    }
    fetchSearchResults({
      q: urlQ,
      tab: urlTab,
      sort: urlSort,
      date: urlDateParam,
      duration: urlDurationParam,
      append: false,
    });
  }, [urlQ, urlTab, urlSort, urlDateParam, urlDurationParam, fetchSearchResults]);

  // Restore saved scroll position when returning via Back from Reels / Theatre / Post
  useEffect(() => {
    if (resultsLoading || !urlQ.trim()) return;
    if (restoredScrollRef.current === currentRouteKey) return;
    const savedY = consumeProfileScrollPosition(currentRouteKey);
    restoredScrollRef.current = currentRouteKey;
    if (savedY != null && savedY > 0 && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: savedY, behavior: 'auto' });
    }
  }, [currentRouteKey, resultsLoading, urlQ]);

  const updateQueryParams = useCallback(
    (patch) => {
      const next = new URLSearchParams(searchParams);
      for (const [k, v] of Object.entries(patch)) {
        if (v == null || v === '' || v === 'any' || (k === 'sort' && v === 'relevance')) {
          next.delete(k);
        } else {
          next.set(k, v);
        }
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  const commitSearch = useCallback(
    (rawQuery, nextTab = urlTab || 'all') => {
      const trimmed = String(rawQuery || '').trim();
      setShowSuggestions(false);
      setActiveSuggestIndex(-1);

      if (!trimmed) {
        setSearchParams({});
        return;
      }

      if (isAuthenticated) {
        fetch('/api/search/recent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: trimmed }),
        })
          .then((r) => (r.ok ? safeJson(r, null) : null))
          .then((d) => {
            if (d && Array.isArray(d.recent)) setRecentItems(d.recent);
          })
          .catch(() => {});
      }

      const next = new URLSearchParams(searchParams);
      next.set('q', trimmed);
      next.set('tab', nextTab || 'all');
      setSearchParams(next);
    },
    [isAuthenticated, searchParams, setSearchParams, urlTab]
  );

  const handleRemoveOperatorChip = useCallback(
    (chip) => {
      const nextQ = removeOperatorToken(inputValue, chip.rawToken);
      setInputValue(nextQ);
      commitSearch(nextQ, urlTab);
    },
    [commitSearch, inputValue, urlTab]
  );

  const handleToggleDateChip = useCallback(
    (dateId) => {
      const next = urlDateList.includes(dateId)
        ? urlDateList.filter((d) => d !== dateId)
        : [...urlDateList, dateId];
      updateQueryParams({ date: next.length > 0 ? next.join(',') : null });
    },
    [updateQueryParams, urlDateList]
  );

  const handleToggleDurationChip = useCallback(
    (durId) => {
      const next = urlDurationList.includes(durId)
        ? urlDurationList.filter((d) => d !== durId)
        : [...urlDurationList, durId];
      updateQueryParams({ duration: next.length > 0 ? next.join(',') : null });
    },
    [updateQueryParams, urlDurationList]
  );

  const handleClearFilters = useCallback(() => {
    updateQueryParams({ sort: null, date: null, duration: null });
  }, [updateQueryParams]);

  const handleClearSearch = useCallback(() => {
    setInputValue('');
    setShowSuggestions(true);
    setActiveSuggestIndex(-1);
    setSuggestions({ people: [], tags: [], queries: [] });
    setSearchParams({});
  }, [setSearchParams]);

  const handleSelectPerson = useCallback(
    (person) => {
      setShowSuggestions(false);
      if (person?.username) {
        navigate(`/u/${person.username}`);
      }
    },
    [navigate]
  );

  const handleSelectTag = useCallback(
    (tag) => {
      setShowSuggestions(false);
      const name = String(tag?.name || '').replace(/^#+/, '');
      if (name) {
        navigate(`/tag/${encodeURIComponent(name)}`);
      }
    },
    [navigate]
  );

  const handleSelectSuggestion = useCallback(
    (entry) => {
      if (!entry) return;
      if (entry.kind === 'person') return handleSelectPerson(entry.item);
      if (entry.kind === 'tag') return handleSelectTag(entry.item);
      return commitSearch(entry.item.q);
    },
    [commitSearch, handleSelectPerson, handleSelectTag]
  );

  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'ArrowDown') {
        if (!flatSuggestions.length) return;
        e.preventDefault();
        setShowSuggestions(true);
        setActiveSuggestIndex((prev) => (prev + 1 >= flatSuggestions.length ? 0 : prev + 1));
      } else if (e.key === 'ArrowUp') {
        if (!flatSuggestions.length) return;
        e.preventDefault();
        setShowSuggestions(true);
        setActiveSuggestIndex((prev) => (prev <= 0 ? flatSuggestions.length - 1 : prev - 1));
      } else if (e.key === 'Escape') {
        setShowSuggestions(false);
        setActiveSuggestIndex(-1);
      } else if (e.key === 'Enter') {
        if (isSuggestDropdownOpen && activeSuggestIndex >= 0 && flatSuggestions[activeSuggestIndex]) {
          e.preventDefault();
          handleSelectSuggestion(flatSuggestions[activeSuggestIndex]);
        }
      }
    },
    [activeSuggestIndex, flatSuggestions, handleSelectSuggestion, isSuggestDropdownOpen]
  );

  // Saved search handlers (B1)
  const matchingSavedEntry = useMemo(() => {
    const trimmed = urlQ.trim().toLowerCase();
    if (!trimmed) return null;
    const effectiveTab = results.switchedTab || urlTab;
    return savedItems.find((s) => {
      const sq = s?.query || {};
      return (
        String(sq.q || '').trim().toLowerCase() === trimmed &&
        (sq.tab || 'all') === effectiveTab &&
        (sq.sort || 'relevance') === urlSort &&
        (sq.date || 'any') === urlDateParam &&
        (sq.duration || 'any') === urlDurationParam
      );
    }) || null;
  }, [results.switchedTab, savedItems, urlDateParam, urlDurationParam, urlQ, urlSort, urlTab]);

  const handleToggleSaveSearch = useCallback(async () => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    if (matchingSavedEntry) {
      const id = matchingSavedEntry.id;
      setSavedItems((prev) => prev.filter((item) => item.id !== id));
      await fetch(`/api/search/saved/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      return;
    }
    try {
      const effectiveTab = results.switchedTab || urlTab;
      const res = await fetch('/api/search/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          q: urlQ.trim(),
          tab: effectiveTab,
          sort: urlSort,
          date: urlDateParam,
          duration: urlDurationParam,
        }),
      });
      const data = await safeJson(res, {});
      if (res.ok && data?.saved) {
        setSavedItems((prev) => [data.saved, ...prev]);
      } else if (data?.error) {
        setSearchError(data.error);
      }
    } catch {
      // ignore save error
    }
  }, [isAuthenticated, matchingSavedEntry, navigate, results.switchedTab, urlDateParam, urlDurationParam, urlQ, urlSort, urlTab]);

  const handleRestoreSaved = useCallback(
    (entry) => {
      const qObj = entry?.query || {};
      const next = new URLSearchParams();
      if (qObj.q) next.set('q', qObj.q);
      if (qObj.tab) next.set('tab', qObj.tab);
      if (qObj.sort && qObj.sort !== 'relevance') next.set('sort', qObj.sort);
      if (qObj.date && qObj.date !== 'any') next.set('date', qObj.date);
      if (qObj.duration && qObj.duration !== 'any') next.set('duration', qObj.duration);
      setShowSuggestions(false);
      setSearchParams(next);
    },
    [setSearchParams]
  );

  const handleRenameSaved = useCallback(async (id, label) => {
    setSavedItems((prev) => prev.map((x) => (x.id === id ? { ...x, label } : x)));
    await fetch(`/api/search/saved/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label }),
    }).catch(() => {});
  }, []);

  const handleDeleteSaved = useCallback(async (id) => {
    setSavedItems((prev) => prev.filter((x) => x.id !== id));
    await fetch(`/api/search/saved/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  }, []);

  const handleRemoveRecent = useCallback((q) => {
    setRecentItems((prev) => prev.filter((item) => (item.q || item) !== q));
    fetch(`/api/search/recent?q=${encodeURIComponent(q)}`, { method: 'DELETE' }).catch(() => {});
  }, []);

  const handleClearAllRecent = useCallback(() => {
    setRecentItems([]);
    fetch('/api/search/recent', { method: 'DELETE' }).catch(() => {});
  }, []);

  const handleLoadMore = useCallback(() => {
    if (!results.nextCursor || resultsLoading || loadingMore) return;
    fetchSearchResults({
      q: urlQ,
      tab: urlTab,
      sort: urlSort,
      date: urlDateParam,
      duration: urlDurationParam,
      cursor: results.nextCursor,
      append: true,
    });
  }, [fetchSearchResults, loadingMore, results.nextCursor, resultsLoading, urlDateParam, urlDurationParam, urlQ, urlSort, urlTab]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !results.nextCursor || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          handleLoadMore();
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [handleLoadMore, results.nextCursor]);

  const handleToggleFollow = useCallback(
    async (person) => {
      if (!isAuthenticated) {
        navigate('/login');
        return;
      }
      const idKey = String(person.id);
      const currentlyFollowing =
        followOverrides[idKey] !== undefined
          ? followOverrides[idKey]
          : Boolean(person.is_following || (user?.following || []).some((f) => String(f) === idKey));
      setFollowOverrides((prev) => ({ ...prev, [idKey]: !currentlyFollowing }));
      try {
        if (currentlyFollowing && typeof unfollowUser === 'function') {
          await unfollowUser(person.id);
        } else if (!currentlyFollowing && typeof followUser === 'function') {
          await followUser(person.id);
        }
      } catch {
        setFollowOverrides((prev) => ({ ...prev, [idKey]: currentlyFollowing }));
      }
    },
    [followOverrides, followUser, isAuthenticated, navigate, unfollowUser, user?.following]
  );

  // Partition posts by kind preserving normalized content_type for openPostFromGrid
  const partitionedPosts = useMemo(() => {
    const reels = [];
    const theatre = [];
    const photos = [];
    const textPosts = [];

    for (const raw of results.posts) {
      const normalized = normalizePost(raw) || raw;
      const kind = getPostKind(normalized);
      if (kind === 'reel') reels.push({ ...normalized, content_type: 'reel' });
      else if (kind === 'theatre') theatre.push({ ...normalized, content_type: 'long_form' });
      else if (kind === 'text') textPosts.push(normalized);
      else photos.push(normalized);
    }

    return { reels, theatre, photos, textPosts };
  }, [results.posts]);

  const hasActiveQuery = Boolean(urlQ.trim());
  const showFilterRow = hasActiveQuery && urlTab !== 'people' && urlTab !== 'tags';

  const openGridTarget = useCallback(
    (item, queue = []) => {
      const scrollTop = typeof window !== 'undefined' ? window.scrollY : 0;
      openPostFromGrid(item, {
        navigate,
        queue,
        fromPath: currentRouteKey,
        scrollTop,
      });
    },
    [currentRouteKey, navigate]
  );

  const renderPersonRow = (person) => {
    const idKey = String(person.id);
    const isFollowing =
      followOverrides[idKey] !== undefined
        ? followOverrides[idKey]
        : Boolean(person.is_following || (user?.following || []).some((f) => String(f) === idKey));
    const isSelf = isAuthenticated && String(user?.id) === idKey;

    return (
      <div
        key={`person-card-${person.id}`}
        data-testid={`search-person-row-${person.username}`}
        className="flex min-h-[56px] items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2.5"
      >
        <button
          type="button"
          onClick={() => navigate(`/u/${person.username}`)}
          className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left"
        >
          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--bg-primary)]">
            {person.profile_pic ? (
              <SafeImage
                src={person.profile_pic}
                alt={person.username}
                width={44}
                height={44}
                className="h-full w-full object-cover"
                fallback="tile"
              />
            ) : (
              <User size={18} className="text-[var(--text-muted)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                <HighlightText text={person.name || person.username} query={urlQ} />
              </span>
              {person.is_verified && (
                <CheckCircle2 size={14} className="shrink-0 text-[var(--text-primary)]" aria-label="Verified" />
              )}
            </div>
            <div className="truncate text-[12px] text-[var(--text-muted)]">
              @<HighlightText text={person.username} query={urlQ} />
              {person.follower_count > 0 ? ` · ${formatNumber(Number(person.follower_count))} followers` : ''}
            </div>
          </div>
        </button>

        {!isSelf && (
          <button
            type="button"
            onClick={() => handleToggleFollow(person)}
            data-testid={`follow-btn-${person.username}`}
            className="min-h-[44px] shrink-0 rounded-full px-4 text-[13px] font-semibold transition-colors"
            style={
              isFollowing
                ? {
                    backgroundColor: 'transparent',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }
                : {
                    backgroundColor: '#FF073A',
                    border: '1px solid #FF073A',
                    color: '#FFFFFF',
                  }
            }
          >
            {isFollowing ? 'Following' : 'Follow'}
          </button>
        )}
      </div>
    );
  };

  const renderTagRow = (tag) => {
    const tagName = String(tag.name || '').replace(/^#+/, '');
    const count = Number(tag.count || 0);
    return (
      <button
        key={`tag-card-${tagName}`}
        type="button"
        data-testid={`search-tag-row-${tagName}`}
        onClick={() => navigate(`/tag/${encodeURIComponent(tagName)}`)}
        className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-2 text-left hover:border-[var(--text-muted)]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--bg-primary)] text-[var(--text-primary)]">
            <Hash size={16} />
          </span>
          <span className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
            #<HighlightText text={tagName} query={urlQ} />
          </span>
        </div>
        <span className="shrink-0 text-[12px] text-[var(--text-muted)]">
          {formatNumber(count)} {count === 1 ? 'post' : 'posts'}
        </span>
      </button>
    );
  };

  const renderReelGrid = (reels) => (
    <div className="search-video-grid" data-testid="search-reels-grid">
      {reels.map((reel) => {
        const thumbs = getPostThumbSources(reel);
        const creatorUsername = reel.creatorUsername || reel.creator?.username || 'creator';
        return (
          <button
            key={`reel-tile-${reel.id}`}
            type="button"
            className="search-video-tile"
            data-testid={`search-reel-card-${reel.id}`}
            onClick={() => openGridTarget(reel, reels)}
            aria-label={`Open reel by @${creatorUsername}`}
          >
            <MediaThumb
              src={thumbs.src}
              fallbackSrc={thumbs.fallbackSrc}
              videoSrc={thumbs.videoSrc}
              kind="video"
              alt={reel.caption || `Reel by @${creatorUsername}`}
              className="search-video-tile-media"
            />
            <div className="search-video-tile-scrim" />
            <span
              className="search-card-type-badge absolute left-2 top-2 rounded bg-black/55 px-1.5 py-0.5"
              data-testid={`card-type-badge-${reel.id}`}
            >
              Reel
            </span>
            <div className="absolute right-2 top-2 rounded-full bg-black/55 p-1 text-white" aria-hidden="true">
              <Play size={12} fill="currentColor" />
            </div>
            <div className="absolute inset-x-2 bottom-2 flex flex-col gap-0.5 text-white">
              {reel.caption && (
                <div className="line-clamp-2 text-[11px] font-medium leading-tight text-white/95">
                  <HighlightText text={reel.caption} query={urlQ} />
                </div>
              )}
              <div className="flex items-center justify-between text-[10px] text-white/80">
                <span className="truncate">@{creatorUsername}</span>
                <span>{formatNumber(Number(reel.totalRespects ?? reel.respects ?? 0))}</span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );

  const renderTheatreGrid = (videos) => (
    <div className="search-theatre-grid" data-testid="search-theatre-grid">
      {videos.map((video) => {
        const thumbs = getPostThumbSources(video);
        const durationText = formatDurationLabel(video.duration);
        const creatorUsername = video.creatorUsername || video.creator?.username || 'creator';
        return (
          <button
            key={`theatre-card-${video.id}`}
            type="button"
            data-testid={`search-theatre-card-${video.id}`}
            onClick={() => openGridTarget(video, videos)}
            className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] text-left transition-colors hover:border-[var(--text-muted)]"
          >
            <div className="relative aspect-video w-full overflow-hidden bg-[#121215]">
              <MediaThumb
                src={thumbs.src}
                fallbackSrc={thumbs.fallbackSrc}
                videoSrc={thumbs.videoSrc}
                kind="video"
                alt={video.caption || `Video by @${creatorUsername}`}
                className="h-full w-full object-cover"
              />
              <span
                className="search-card-type-badge absolute left-2 top-2 rounded bg-black/55 px-1.5 py-0.5"
                data-testid={`card-type-badge-${video.id}`}
              >
                Theatre
              </span>
              <div className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white" aria-hidden="true">
                <Play size={13} fill="currentColor" />
              </div>
              {durationText && (
                <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                  {durationText}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1 p-3">
              <div className="line-clamp-2 text-[14px] font-semibold text-[var(--text-primary)]">
                <HighlightText text={video.caption || 'Untitled video'} query={urlQ} />
              </div>
              <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
                <Film size={13} aria-hidden="true" />
                <span className="truncate">@{creatorUsername}</span>
                <span>· {formatNumber(Number(video.totalRespects ?? video.respects ?? 0))} Respects</span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );

  const renderPhotoGrid = (photos) => (
    <div className="search-photo-grid" data-testid="search-photos-grid">
      {photos.map((photo) => {
        const thumbs = getPostThumbSources(photo);
        const creatorUsername = photo.creatorUsername || photo.creator?.username || 'creator';
        return (
          <button
            key={`photo-card-${photo.id}`}
            type="button"
            data-testid={`search-photo-card-${photo.id}`}
            onClick={() => openGridTarget(photo, photos)}
            className="group relative aspect-[4/5] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] text-left"
          >
            <MediaThumb
              src={thumbs.src}
              fallbackSrc={thumbs.fallbackSrc}
              videoSrc={null}
              kind="image"
              alt={photo.caption || `Photo by @${creatorUsername}`}
              className="h-full w-full object-cover"
            />
            <div className="search-video-tile-scrim" />
            <span
              className="search-card-type-badge absolute left-2 top-2 rounded bg-black/55 px-1.5 py-0.5"
              data-testid={`card-type-badge-${photo.id}`}
            >
              Photo
            </span>
            <div className="absolute inset-x-2.5 bottom-2.5 text-white">
              {photo.caption && (
                <div className="line-clamp-2 text-[12px] font-medium leading-snug">
                  <HighlightText text={photo.caption} query={urlQ} />
                </div>
              )}
              <div className="mt-0.5 text-[11px] text-white/80">@{creatorUsername}</div>
            </div>
          </button>
        );
      })}
    </div>
  );

  const renderTextPosts = (textPosts) => (
    <div className="flex flex-col gap-3" data-testid="search-text-list">
      {textPosts.map((post) => (
        <div
          key={`text-card-${post.id}`}
          data-testid={`search-text-card-${post.id}`}
          onClick={() => openGridTarget(post, textPosts)}
          className="relative cursor-pointer overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)]"
        >
          <span
            className="search-card-type-badge pointer-events-none absolute right-3 top-2.5 z-10"
            data-testid={`card-type-badge-${post.id}`}
          >
            Text
          </span>
          <TextPostCard
            post={post}
            interactionProps={{
              onRespect: (postId) => {
                if (!isAuthenticated) return navigate('/login');
                return giveRespect?.(postId);
              },
              onSave: (postId) => {
                if (!isAuthenticated) return navigate('/login');
                return savePost?.(postId);
              },
              onShare: (postId) => incrementShare?.(postId),
              onComment: (postId) => navigate(`/post/${postId}`),
              onFollow: (creatorId) => {
                if (!isAuthenticated) return navigate('/login');
                return followUser?.(creatorId);
              },
            }}
          />
        </div>
      ))}
    </div>
  );

  const isCurrentTabEmpty = useMemo(() => {
    if (!hasActiveQuery || resultsLoading) return false;
    const effectiveTab = results.switchedTab || urlTab;
    if (effectiveTab === 'people') return results.people.length === 0;
    if (effectiveTab === 'tags') return results.tags.length === 0;
    if (effectiveTab === 'reels') return partitionedPosts.reels.length === 0;
    if (effectiveTab === 'theatre') return partitionedPosts.theatre.length === 0;
    if (effectiveTab === 'photos') return partitionedPosts.photos.length === 0;
    if (effectiveTab === 'text') return partitionedPosts.textPosts.length === 0;
    return results.posts.length === 0 && results.people.length === 0 && results.tags.length === 0;
  }, [hasActiveQuery, partitionedPosts, results, resultsLoading, urlTab]);

  return (
    <div className="search-page-shell pb-[calc(80px+env(safe-area-inset-bottom,0px))] lg:pl-[240px] lg:pt-16">
      <Navbar />

      <SearchBar
        value={inputValue}
        onChange={(nextVal) => {
          setInputValue(nextVal);
          setShowSuggestions(true);
        }}
        onSubmit={(val) => commitSearch(val)}
        onClear={handleClearSearch}
        onFocus={() => setShowSuggestions(true)}
        onKeyDown={handleKeyDown}
        onBack={() => navigate(-1)}
        autoFocus={!hasActiveQuery}
        inputRef={inputRef}
        suggestionsOpen={isSuggestDropdownOpen}
        activeDescendantId={activeDescendantId}
        listboxId="search-suggest-listbox"
      />

      {operatorChips.length > 0 && (
        <div
          className="border-b border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5 sm:px-4"
          data-testid="search-operator-chips"
        >
          <div className="mx-auto flex w-full max-w-[820px] flex-wrap items-center gap-1.5">
            {operatorChips.map((chip) => (
              <span
                key={chip.id}
                data-testid={`operator-chip-${chip.key}`}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 text-[12px] font-medium text-[var(--text-primary)]"
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  aria-label={`Remove operator ${chip.label}`}
                  data-testid={`remove-operator-${chip.key}`}
                  onClick={() => handleRemoveOperatorChip(chip)}
                  className="grid h-5 w-5 place-items-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {isSuggestDropdownOpen && (
        <div className="relative z-20 px-3 sm:px-4">
          <SuggestList
            query={inputValue}
            suggestions={suggestions}
            loading={suggestLoading}
            activeIndex={activeSuggestIndex}
            onSelectPerson={handleSelectPerson}
            onSelectTag={handleSelectTag}
            onSelectQuery={(q) => commitSearch(q)}
            listboxId="search-suggest-listbox"
          />
        </div>
      )}

      {hasActiveQuery && (
        <div
          className="sticky top-[61px] z-20 border-b border-[var(--border)] bg-[var(--bg-primary)] px-3 sm:px-4"
          data-testid="search-tabs-bar"
        >
          <div className="mx-auto w-full max-w-[820px]">
            <div className="flex items-center justify-between gap-2">
              <div role="tablist" aria-label="Search categories" className="search-tabs-scroll flex-1">
                {SEARCH_TABS.map((t) => {
                  const isSelected = urlTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      id={`search-tab-${t.id}`}
                      data-testid={`search-tab-${t.id}`}
                      aria-selected={isSelected}
                      onClick={() => updateQueryParams({ tab: t.id })}
                      className="search-tab-btn"
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {showFilterRow && (
                <button
                  type="button"
                  data-testid="search-filters-toggle-btn"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((prev) => !prev)}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-3 text-[12px] font-semibold text-[var(--text-primary)]"
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span
                      data-testid="search-filter-count-badge"
                      className="grid h-4 min-w-[16px] place-items-center rounded-full bg-[#FF073A] px-1 text-[10px] font-bold text-white"
                    >
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              )}
            </div>

            {showFilterRow && filtersOpen && (
              <div
                className="search-filters-scroll border-t border-[var(--border)] py-2"
                data-testid="search-filter-row"
              >
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sort by">
                  {SORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={urlSort === opt.id}
                      data-testid={`search-filter-sort-${opt.id}`}
                      onClick={() => updateQueryParams({ sort: opt.id })}
                      className="search-filter-pill"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range">
                  {DATE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={urlDateList.includes(opt.id)}
                      data-testid={`search-filter-date-${opt.id}`}
                      onClick={() => handleToggleDateChip(opt.id)}
                      className="search-filter-pill"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Duration">
                  {DURATION_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={urlDurationList.includes(opt.id)}
                      data-testid={`search-filter-duration-${opt.id}`}
                      onClick={() => handleToggleDurationChip(opt.id)}
                      className="search-filter-pill"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    data-testid="search-clear-filters-btn"
                    onClick={handleClearFilters}
                    className="min-h-[36px] px-2 text-[12px] font-semibold text-[#FF073A]"
                  >
                    Clear all
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[820px] px-4 py-4">
        {!hasActiveQuery ? (
          <div data-testid="search-empty-discovery">
            {isAuthenticated && (
              <SavedSearches
                items={savedItems}
                onSelect={handleRestoreSaved}
                onRename={handleRenameSaved}
                onDelete={handleDeleteSaved}
              />
            )}

            {isAuthenticated && (
              <RecentSearches
                items={recentItems}
                onSelect={(q) => commitSearch(q)}
                onRemove={handleRemoveRecent}
                onClearAll={handleClearAllRecent}
              />
            )}

            <TrendingSearches
              items={trendingItems}
              loading={trendingLoading}
              onSelect={(q) => commitSearch(q)}
            />

            {!trendingLoading && trendingItems.length === 0 && recentItems.length === 0 && savedItems.length === 0 && (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-6 text-center">
                <SearchIcon size={28} className="mx-auto mb-2 text-[var(--text-muted)]" />
                <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                  Search Drandee in any language
                </p>
                <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                  Try operators like <code className="text-[var(--text-primary)]">from:user</code>,{' '}
                  <code className="text-[var(--text-primary)]">tag:tamil</code>, or{' '}
                  <code className="text-[var(--text-primary)]">type:reel</code>.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div role="tabpanel" aria-labelledby={`search-tab-${urlTab}`} data-testid="search-results-panel">
            {results.tabNote && (
              <div
                role="status"
                data-testid="search-tab-conflict-note"
                className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3.5 py-2 text-[13px] text-[var(--text-secondary)]"
              >
                {results.tabNote}
              </div>
            )}

            {searchError && (
              <div
                role="alert"
                data-testid="search-error-banner"
                className="mb-4 rounded-2xl border border-[#FF073A]/40 bg-[#FF073A]/10 px-4 py-3 text-[13px] text-[#FF073A]"
              >
                {searchError}
              </div>
            )}

            {!resultsLoading && !searchError && !isCurrentTabEmpty && (
              <div
                className="mb-4 flex items-center justify-between gap-2 text-[13px] text-[var(--text-muted)]"
                data-testid="search-results-header"
              >
                <span className="min-w-0 truncate">
                  Showing results for &ldquo;<strong className="text-[var(--text-primary)]">{urlQ}</strong>&rdquo;
                  {' · '}
                  {formatNumber(Number(results.total || 0))} {results.total === 1 ? 'result' : 'results'}
                </span>

                <button
                  type="button"
                  data-testid="save-search-btn"
                  aria-label={matchingSavedEntry ? 'Remove saved search' : 'Save this search'}
                  title={matchingSavedEntry ? 'Remove saved search' : 'Save this search'}
                  onClick={handleToggleSaveSearch}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-3 text-[12px] font-semibold text-[var(--text-primary)]"
                >
                  <Bookmark
                    size={16}
                    style={{ color: matchingSavedEntry ? '#FF073A' : 'currentColor' }}
                    fill={matchingSavedEntry ? '#FF073A' : 'none'}
                  />
                  <span className="hidden sm:inline">{matchingSavedEntry ? 'Saved' : 'Save search'}</span>
                </button>
              </div>
            )}

            {resultsLoading ? (
              <div className="space-y-3" data-testid="search-loading-skeleton">
                {[1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-24 w-full animate-pulse rounded-2xl bg-[var(--bg-secondary)]"
                  />
                ))}
              </div>
            ) : !searchError && isCurrentTabEmpty ? (
              <div
                className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-8 text-center"
                data-testid="search-no-results"
              >
                <SearchIcon size={28} className="mx-auto mb-2 text-[var(--text-muted)]" />
                <p className="text-[16px] font-semibold text-[var(--text-primary)]">
                  No results for &ldquo;{urlQ}&rdquo;
                </p>

                {results.didYouMean && (
                  <p className="mt-2 text-[14px] text-[var(--text-muted)]">
                    Did you mean{' '}
                    <button
                      type="button"
                      data-testid="did-you-mean-btn"
                      onClick={() => commitSearch(results.didYouMean)}
                      style={{ color: '#FF073A' }}
                      className="min-h-[44px] px-1 font-semibold underline underline-offset-2"
                    >
                      {results.didYouMean}
                    </button>
                    ?
                  </p>
                )}

                <p className="mt-2 text-[13px] text-[var(--text-muted)]">
                  Try fewer words, check spelling, or switch to another tab.
                </p>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="mt-4 min-h-[44px] rounded-full border border-[var(--border)] bg-[var(--bg-primary)] px-4 text-[13px] font-semibold text-[var(--text-primary)]"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {(urlTab === 'people' || (urlTab === 'all' && results.people.length > 0)) && (
                  <section aria-label="People results" className="space-y-2.5">
                    {urlTab === 'all' && (
                      <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        People
                      </h2>
                    )}
                    {results.people.map(renderPersonRow)}
                  </section>
                )}

                {(urlTab === 'tags' || (urlTab === 'all' && results.tags.length > 0)) && (
                  <section aria-label="Tag results" className="space-y-2.5">
                    {urlTab === 'all' && (
                      <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Tags
                      </h2>
                    )}
                    {results.tags.map(renderTagRow)}
                  </section>
                )}

                {urlTab === 'reels' && renderReelGrid(partitionedPosts.reels)}
                {urlTab === 'theatre' && renderTheatreGrid(partitionedPosts.theatre)}
                {urlTab === 'photos' && renderPhotoGrid(partitionedPosts.photos)}
                {urlTab === 'text' && renderTextPosts(partitionedPosts.textPosts)}

                {urlTab === 'all' && (
                  <>
                    {partitionedPosts.reels.length > 0 && (
                      <section aria-label="Reel results" className="space-y-2.5">
                        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Reels
                        </h2>
                        {renderReelGrid(partitionedPosts.reels)}
                      </section>
                    )}

                    {partitionedPosts.theatre.length > 0 && (
                      <section aria-label="Theatre results" className="space-y-2.5">
                        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Theatre
                        </h2>
                        {renderTheatreGrid(partitionedPosts.theatre)}
                      </section>
                    )}

                    {partitionedPosts.photos.length > 0 && (
                      <section aria-label="Photo results" className="space-y-2.5">
                        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Photos
                        </h2>
                        {renderPhotoGrid(partitionedPosts.photos)}
                      </section>
                    )}

                    {partitionedPosts.textPosts.length > 0 && (
                      <section aria-label="Text results" className="space-y-2.5">
                        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Posts
                        </h2>
                        {renderTextPosts(partitionedPosts.textPosts)}
                      </section>
                    )}
                  </>
                )}

                {results.nextCursor && (
                  <div ref={sentinelRef} className="flex justify-center pt-2">
                    <button
                      type="button"
                      data-testid="search-load-more-btn"
                      onClick={handleLoadMore}
                      disabled={loadingMore}
                      className="min-h-[44px] rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-5 text-[13px] font-semibold text-[var(--text-primary)] disabled:opacity-60"
                    >
                      {loadingMore ? 'Loading more…' : 'Load more'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default SearchPage;
