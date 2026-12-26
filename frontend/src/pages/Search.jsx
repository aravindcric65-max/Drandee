import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { trackEvent } from "../utils/analytics";
import {
  Search as SearchIcon,
  X,
  Clock,
  TrendingUp,
  ArrowLeft,
  ChevronRight,
  Hash,
  Music,
  Heart,
  Loader2,
  User as UserIcon,
} from "lucide-react";
import { UserContext } from "../context/UserContext";
import { API_URL } from "../api";
import { MediaThumb } from "../components/common/MediaThumb";
import Navbar from "../components/Navbar";
import { resolveMediaUrl } from "../utils/mediaUrl";
import { HighlightText } from "../utils/highlightText";
import { SearchReelsModal } from "../components/search/SearchReelsModal";
import "./Search.css";

const TABS = [
  { id: "all", label: "All" },
  { id: "people", label: "People" },
  { id: "videos", label: "Videos" },
  { id: "tags", label: "Tags" },
  { id: "audio", label: "Audio" },
];

const HISTORY_KEY = "drandee_search_history";
const HISTORY_MAX = 8;
const PAGE_LIMIT = 20;
const DEBOUNCE_MS = 250;

const fmtCount = (n) => {
  const v = parseInt(n, 10) || 0;
  if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(v);
};

const loadHistory = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((t) => typeof t === "string") : [];
  } catch {
    return [];
  }
};

const saveHistory = (terms) => {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(terms.slice(0, HISTORY_MAX)));
  } catch {
    /* localStorage unavailable */
  }
};

const formatDurationMs = (ms) => {
  const totalSec = Math.floor(Number(ms) / 1000);
  if (!Number.isFinite(totalSec) || totalSec <= 0) return null;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
};

const isDesktopFinePointer = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(hover: hover) and (pointer: fine)").matches;

const VideoTile = ({ item, index = 0, onTap }) => {
  const thumbSrc = item.thumbnail_url || item.thumbnailUrl || item.thumbnail;
  const fallbackImg = item.image_url || item.imageUrl || item.media_url || item.mediaUrl;
  const videoUrl = resolveMediaUrl(item.video_url || item.videoUrl || item.media_url || item.mediaUrl);
  const durationLabel = formatDurationMs(item.durationMs ?? item.duration_ms);
  const [hoverPlaying, setHoverPlaying] = useState(false);
  const hoverTimerRef = useRef(null);
  const previewVideoRef = useRef(null);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const handleMouseEnter = () => {
    if (!videoUrl || !isDesktopFinePointer()) return;
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      setHoverPlaying(true);
    }, 400);
  };

  const handleMouseLeave = () => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (previewVideoRef.current) {
      try {
        previewVideoRef.current.pause();
        previewVideoRef.current.currentTime = 0;
      } catch {
        /* ignore video reset errors */
      }
    }
    setHoverPlaying(false);
  };

  return (
    <button
      type="button"
      data-testid={`search-video-tile-${item.id}`}
      data-post-id={String(item.id)}
      aria-label={item.caption ? `Watch reel: ${item.caption}` : "Watch reel"}
      onClick={() => onTap?.(item)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="search-video-tile"
      style={{ animationDelay: `${(index % 15) * 30}ms` }}
    >
      {hoverPlaying && videoUrl ? (
        <video
          ref={previewVideoRef}
          data-testid="search-video-hover-preview"
          src={videoUrl}
          muted
          playsInline
          loop
          autoPlay
          className="w-full h-full object-cover block"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <MediaThumb
          kind="video"
          src={thumbSrc}
          fallbackSrc={fallbackImg}
          videoSrc={videoUrl}
          alt={item.caption || "Video thumbnail"}
          loading="lazy"
          testId={`search-video-thumb-${item.id}`}
          className="w-full h-full"
        />
      )}

      <div className="search-video-tile-scrim" aria-hidden="true" />

      <span
        className="absolute bottom-1.5 left-1.5 z-10 inline-flex items-center gap-1 text-white font-semibold"
        style={{ fontSize: 11, lineHeight: 1 }}
      >
        <Heart size={11} fill="#FFFFFF" color="#FFFFFF" aria-hidden="true" />
        <span>{fmtCount(item.respects)}</span>
      </span>

      {durationLabel && (
        <span
          data-testid="search-video-duration"
          className="absolute bottom-1.5 right-1.5 z-10 px-1 py-0.5 rounded bg-black/65 text-white font-semibold"
          style={{ fontSize: 10, lineHeight: 1 }}
        >
          {durationLabel}
        </span>
      )}
    </button>
  );
};

const Search = () => {
  const navigate = useNavigate();
  const { user, followUser, unfollowUser } = useContext(UserContext) || {};

  const [inputValue, setInputValue] = useState("");
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [queryId, setQueryId] = useState(null);
  const [emptyScopes, setEmptyScopes] = useState([]);
  const [suggestion, setSuggestion] = useState(null);
  const [suggestionsList, setSuggestionsList] = useState([]);
  const [showSuggestDropdown, setShowSuggestDropdown] = useState(false);
  const [trendingData, setTrendingData] = useState([]);
  const [recent, setRecent] = useState(loadHistory);

  const [loadingSearch, setLoadingSearch] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingTrending, setLoadingTrending] = useState(true);
  const [searchError, setSearchError] = useState(null);
  const [retryToken, setRetryToken] = useState(0);
  const [followOverrides, setFollowOverrides] = useState({});
  const [modalPostId, setModalPostId] = useState(null);
  const [modalVideos, setModalVideos] = useState([]);

  const inputRef = useRef(null);
  const debounceRef = useRef(null);
  const abortRef = useRef(null);
  const suggestAbortRef = useRef(null);
  const loadMoreSentinelRef = useRef(null);
  const skipNextDebounceRef = useRef(false);
  const savedScrollYRef = useRef(0);

  useEffect(() => {
    document.title = "Search — Drandee";
  }, []);

  const pushRecent = useCallback((term) => {
    const t = term.trim().slice(0, 80);
    if (t.length < 2) return;
    setRecent((prev) => {
      const next = [t, ...prev.filter((r) => r.toLowerCase() !== t.toLowerCase())].slice(0, HISTORY_MAX);
      saveHistory(next);
      return next;
    });
  }, []);

  const removeRecent = (term) => {
    setRecent((prev) => {
      const next = prev.filter((r) => r !== term);
      saveHistory(next);
      return next;
    });
  };

  const clearRecent = () => {
    setRecent([]);
    saveHistory([]);
  };

  /* ---- Trending fetches once on mount ---- */
  useEffect(() => {
    const controller = new AbortController();
    setLoadingTrending(true);

    fetch(`${API_URL}/api/search/trending`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (controller.signal.aborted) return;
        const list = Array.isArray(data) ? data : Array.isArray(data?.trending) ? data.trending : [];
        setTrendingData(list.slice(0, 8));
      })
      .catch(() => {
        if (!controller.signal.aborted) setTrendingData([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingTrending(false);
      });

    return () => controller.abort();
  }, []);

  /* ---- Prefix autocomplete suggestions ---- */
  useEffect(() => {
    if (suggestAbortRef.current) suggestAbortRef.current.abort();
    const q = inputValue.trim();
    if (!q) {
      setSuggestionsList([]);
      return;
    }

    const controller = new AbortController();
    suggestAbortRef.current = controller;

    fetch(`${API_URL}/api/search/suggest?q=${encodeURIComponent(q)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!controller.signal.aborted) {
          setSuggestionsList(Array.isArray(data) ? data.slice(0, 8) : []);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSuggestionsList([]);
      });

    return () => controller.abort();
  }, [inputValue]);

  /* ---- Execute search request ---- */
  const executeSearch = useCallback(
    async ({ qTerm, targetScope, targetPage, append = false, controller }) => {
      try {
        const res = await fetch(
          `${API_URL}/api/search?q=${encodeURIComponent(qTerm)}&scope=${encodeURIComponent(targetScope)}&page=${targetPage}&limit=${PAGE_LIMIT}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        if (controller.signal.aborted) return;

        const nextItems = Array.isArray(data?.results) ? data.results : [];
        // Preserve server score order directly; never sort or cap client-side
        setResults((prev) => (append ? [...prev, ...nextItems] : nextItems));
        setHasMore(Boolean(data?.hasMore));
        setQueryId(data?.queryId ?? null);
        setEmptyScopes(Array.isArray(data?.emptyScopes) ? data.emptyScopes : []);
        setSuggestion(data?.suggestion || null);
        setSearchError(null);

        if (!append && nextItems.length > 0) {
          const total = nextItems.length;
          const resultsBucket = total < 10 ? "1-9" : "10+";
          trackEvent("search_submitted", { results_bucket: resultsBucket });
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        if (!append) {
          setResults([]);
          setHasMore(false);
          setQueryId(null);
          setEmptyScopes([]);
          setSuggestion(null);
          setSearchError("Search failed. Please try again.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingSearch(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  /* ---- Debounced unified search on query / scope / retryToken ---- */
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (abortRef.current) abortRef.current.abort();

    const q = query.trim().slice(0, 80);
    if (q.length < 2) {
      setResults([]);
      setHasMore(false);
      setQueryId(null);
      setEmptyScopes([]);
      setSuggestion(null);
      setSearchError(null);
      setLoadingSearch(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    if (page === 1) {
      setLoadingSearch(true);
    } else {
      setLoadingMore(true);
    }
    setSearchError(null);

    const delay = skipNextDebounceRef.current || page > 1 ? 0 : DEBOUNCE_MS;
    skipNextDebounceRef.current = false;

    debounceRef.current = setTimeout(() => {
      executeSearch({
        qTerm: q,
        targetScope: scope,
        targetPage: page,
        append: page > 1,
        controller,
      });
    }, delay);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      controller.abort();
    };
  }, [query, scope, page, retryToken, executeSearch]);

  /* ---- Infinite scroll at 80% / bottom sentinel ---- */
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !hasMore || loadingSearch || loadingMore || scope === "all") return;
    if (typeof IntersectionObserver !== "function") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setPage((p) => p + 1);
        }
      },
      { rootMargin: "20% 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadingSearch, loadingMore, scope]);

  const submitQueryNow = useCallback(
    (term) => {
      const clean = String(term ?? inputValue).trim().slice(0, 80);
      setInputValue(clean);
      setShowSuggestDropdown(false);
      if (clean.length < 2) return;
      pushRecent(clean);
      skipNextDebounceRef.current = true;
      setPage(1);
      if (clean === query) {
        setRetryToken((t) => t + 1);
      } else {
        setQuery(clean);
      }
    },
    [inputValue, query, pushRecent]
  );

  const resetSearch = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (abortRef.current) abortRef.current.abort();
    setInputValue("");
    setQuery("");
    setPage(1);
    setResults([]);
    setHasMore(false);
    setQueryId(null);
    setEmptyScopes([]);
    setSuggestion(null);
    setSuggestionsList([]);
    setShowSuggestDropdown(false);
    setSearchError(null);
    inputRef.current?.focus();
  }, []);

  const handleScopeChange = (nextScope) => {
    if (nextScope === scope) return;
    skipNextDebounceRef.current = true;
    setScope(nextScope);
    setPage(1);
  };

  const isFollowingPerson = (person) => {
    if (person.id in followOverrides) return followOverrides[person.id];
    if ((user?.following || []).includes(person.id)) return true;
    return Boolean(person.isFollowing);
  };

  const handleToggleFollow = (e, person) => {
    e.stopPropagation();
    const currentlyFollowing = isFollowingPerson(person);
    setFollowOverrides((prev) => ({ ...prev, [person.id]: !currentlyFollowing }));
    if (currentlyFollowing) {
      unfollowUser?.(person.id);
    } else {
      followUser?.(person.id);
    }
  };

  const trackResultClick = useCallback((activeQueryId, clickedId) => {
    if (!activeQueryId || clickedId == null) return;
    try {
      const req = fetch(`${API_URL}/api/search/click`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queryId: activeQueryId, clickedId }),
        keepalive: true,
      });
      if (req && typeof req.catch === "function") {
        req.catch(() => {});
      }
    } catch {
      /* fire-and-forget click tracking */
    }
  }, []);

  const openVideoInModal = useCallback(
    (item, listOverride) => {
      trackResultClick(queryId, item.id);
      savedScrollYRef.current = typeof window !== "undefined" ? window.scrollY : 0;
      const vidList =
        Array.isArray(listOverride) && listOverride.length > 0
          ? listOverride
          : results.filter((r) => r.type === "video");
      setModalVideos(vidList.length > 0 ? vidList : [item]);
      setModalPostId(item.id);
      try {
        window.history.replaceState(null, "", `/reels?post=${encodeURIComponent(item.id)}`);
      } catch {
        /* ignore history error in restricted environments */
      }
    },
    [queryId, results, trackResultClick]
  );

  const handleCloseVideoModal = useCallback(() => {
    setModalPostId(null);
    setModalVideos([]);
    try {
      window.history.replaceState(null, "", "/search");
    } catch {
      /* ignore history error */
    }
    const y = savedScrollYRef.current || 0;
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => window.scrollTo(0, y));
    }
  }, []);

  const handleModalPostChange = useCallback((nextPost) => {
    if (!nextPost) return;
    setModalPostId(nextPost.id);
    try {
      window.history.replaceState(null, "", `/reels?post=${encodeURIComponent(nextPost.id)}`);
    } catch {
      /* ignore history error */
    }
  }, []);

  const navigateToResult = (item) => {
    if (item.type === "video") {
      openVideoInModal(item);
      return;
    }
    trackResultClick(queryId, item.id);
    if (item.type === "person") {
      if (item.username) navigate(`/u/${encodeURIComponent(item.username)}`);
      else navigate(`/profile/${item.id}`);
    } else if (item.type === "tag") {
      navigate(`/tag/${encodeURIComponent(item.name)}`);
    } else if (item.type === "audio") {
      navigate(`/audio/${encodeURIComponent(item.id)}`);
    }
  };

  const hasEmptyCategoryInAll = useMemo(() => {
    if (scope !== "all" || results.length === 0) return false;
    if (emptyScopes.length > 0) return true;
    const present = new Set(results.map((r) => r.type));
    return ["person", "video", "tag", "audio"].some((t) => !present.has(t));
  }, [scope, results, emptyScopes]);

  const trimmedQuery = query.trim();
  const hasActiveQuery = trimmedQuery.length >= 2;

  /* ---- Row Renderers ---- */
  const renderPersonRow = (item) => {
    const following = isFollowingPerson(item);
    return (
      <div
        key={`person-${item.id}`}
        data-testid={`search-result-person-${item.id}`}
        role="button"
        tabIndex={0}
        onClick={() => navigateToResult(item)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            navigateToResult(item);
          }
        }}
        className="w-full flex items-center gap-3 px-3.5 py-3 text-left cursor-pointer hover:bg-[var(--bg-secondary)] transition-colors"
        style={{
          minHeight: 64,
          borderBottom: "1px solid var(--border-light, rgba(255,255,255,0.06))",
        }}
      >
        <MediaThumb
          kind="avatar"
          src={item.profile_pic || item.profilePic || item.avatarUrl}
          username={item.username || item.name || ""}
          alt={item.username ? `@${item.username}` : item.name || "User avatar"}
          loading="lazy"
          testId={`search-person-avatar-${item.id}`}
          style={{ width: 44, height: 44, flexShrink: 0 }}
        />
        <span className="flex-1 min-w-0">
          <span
            className="block text-[14px] font-bold truncate"
            style={{ color: "var(--text-primary)" }}
          >
            @{item.username}
          </span>
          {item.name && (
            <span
              className="block text-[13px] truncate"
              style={{ color: "var(--text-muted)" }}
            >
              <HighlightText highlight={item.highlight} fallback={item.name} />
            </span>
          )}
        </span>
        {!following ? (
          <button
            type="button"
            onClick={(e) => handleToggleFollow(e, item)}
            className="shrink-0 rounded-full text-[13px] font-semibold px-4 min-h-[36px] text-white transition-colors"
            style={{ background: "#CC002B" }}
          >
            Follow
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => handleToggleFollow(e, item)}
            className="shrink-0 rounded-full text-[13px] font-semibold px-3.5 min-h-[36px] transition-colors"
            style={{
              background: "var(--bg-secondary)",
              color: "var(--text-secondary)",
              border: "1px solid var(--border)",
            }}
          >
            Following
          </button>
        )}
      </div>
    );
  };

  const renderTagRow = (item) => (
    <button
      key={`tag-${item.name}`}
      type="button"
      data-testid={`search-result-tag-${item.name}`}
      onClick={() => navigateToResult(item)}
      className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-[var(--bg-secondary)] transition-colors"
      style={{
        minHeight: 60,
        borderBottom: "1px solid var(--border-light, rgba(255,255,255,0.06))",
      }}
    >
      <span
        className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center"
        style={{
          background: "var(--bg-secondary)",
          border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
        }}
        aria-hidden="true"
      >
        <Hash size={18} style={{ color: "#FF073A" }} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] font-semibold truncate" style={{ color: "var(--text-primary)" }}>
          <HighlightText highlight={item.highlight} fallback={`#${item.name}`} />
        </span>
        <span className="block text-[12px]" style={{ color: "var(--text-muted)" }}>
          {fmtCount(item.postCount)} posts
        </span>
      </span>
      <ChevronRight size={18} style={{ color: "var(--text-muted)" }} className="shrink-0" aria-hidden="true" />
    </button>
  );

  const renderAudioRow = (item) => {
    const cover = item.thumbnail_url || item.thumbnailUrl || item.coverUrl;
    return (
      <button
        key={`audio-${item.id}`}
        type="button"
        data-testid={`search-result-audio-${item.id}`}
        onClick={() => navigateToResult(item)}
        className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-[var(--bg-secondary)] transition-colors"
        style={{
          minHeight: 64,
          borderBottom: "1px solid var(--border-light, rgba(255,255,255,0.06))",
        }}
      >
        <span
          className="shrink-0 w-11 h-11 rounded-[10px] overflow-hidden flex items-center justify-center"
          style={{
            background: "var(--bg-secondary)",
            border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
          }}
          aria-hidden="true"
        >
          <MediaThumb
            kind="audio"
            src={cover}
            alt=""
            loading="lazy"
            audioIcon={<Music size={18} style={{ color: "var(--text-primary)" }} aria-hidden="true" />}
            className="w-full h-full"
          />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] font-semibold truncate" style={{ color: "var(--text-primary)" }}>
            <HighlightText highlight={item.highlight} fallback={item.name} />
          </span>
          <span className="block text-[12px] truncate" style={{ color: "var(--text-muted)" }}>
            {item.artistOrCreator ? `${item.artistOrCreator} · ` : ""}
            {fmtCount(item.usageCount)} uses
          </span>
        </span>
        <ChevronRight size={18} style={{ color: "var(--text-muted)" }} className="shrink-0" aria-hidden="true" />
      </button>
    );
  };

  const renderResultItem = (item) => {
    if (item.type === "person") return renderPersonRow(item);
    if (item.type === "tag") return renderTagRow(item);
    if (item.type === "audio") return renderAudioRow(item);
    return null;
  };

  const renderVideoGridSkeletons = (count = 10) => (
    <div data-testid="search-video-grid-skeleton" className="search-video-grid">
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={idx}
          className="animate-pulse rounded-[8px]"
          style={{
            aspectRatio: "9 / 16",
            background: "var(--bg-elevated)",
            border: "1px solid rgba(255,255,255,0.06)",
          }}
        />
      ))}
    </div>
  );

  const renderSkeletons = (count = 6) => (
    <div
      data-testid="search-skeleton"
      className="rounded-[12px] overflow-hidden"
      style={{
        background: "var(--bg-elevated)",
        border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
      }}
    >
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={idx}
          className="flex items-center gap-3 px-3.5 py-3 animate-pulse"
          style={{
            minHeight: 64,
            borderBottom: "1px solid var(--border-light, rgba(255,255,255,0.06))",
          }}
        >
          <div className="w-11 h-11 rounded-full shrink-0" style={{ background: "var(--bg-secondary)" }} />
          <div className="flex-1">
            <div className="h-3.5 rounded w-1/2 mb-2" style={{ background: "var(--bg-secondary)" }} />
            <div className="h-3 rounded w-1/3" style={{ background: "var(--bg-secondary)" }} />
          </div>
        </div>
      ))}
    </div>
  );

  const renderEmptyQueryView = () => (
    <div className="space-y-6">
      {/* Trending Searches Chips */}
      <section aria-labelledby="trending-heading">
        <div className="flex items-center gap-2 px-1 mb-2.5">
          <TrendingUp size={15} style={{ color: "#FF073A" }} aria-hidden="true" />
          <h2 id="trending-heading" className="text-[13px] font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
            Trending searches
          </h2>
        </div>

        {loadingTrending ? (
          renderSkeletons(3)
        ) : trendingData.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {trendingData.map((item, idx) => (
              <button
                key={`${item.query}-${idx}`}
                type="button"
                onClick={() => submitQueryNow(item.query)}
                className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-[12px] text-[13px] font-medium transition-colors hover:bg-[var(--bg-secondary)]"
                style={{
                  background: "var(--bg-elevated)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
                }}
              >
                <TrendingUp size={13} style={{ color: "#FF073A" }} aria-hidden="true" />
                <span>{item.query}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[13px] px-1" style={{ color: "var(--text-muted)" }}>
            No trending searches yet.
          </p>
        )}
      </section>

      {/* Recent Searches */}
      {recent.length > 0 && (
        <section aria-labelledby="recent-heading">
          <div className="flex items-center justify-between px-1 mb-2">
            <div className="flex items-center gap-2">
              <Clock size={15} style={{ color: "var(--text-muted)" }} aria-hidden="true" />
              <h2 id="recent-heading" className="text-[13px] font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                Recent searches
              </h2>
            </div>
            <button
              type="button"
              onClick={clearRecent}
              className="text-[13px] font-semibold min-h-[36px] px-2"
              style={{ color: "#FF073A" }}
            >
              Clear all
            </button>
          </div>
          <div
            className="rounded-[12px] overflow-hidden"
            style={{
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
            }}
          >
            {recent.map((term) => (
              <div
                key={term}
                className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-[var(--bg-secondary)] transition-colors"
                style={{
                  minHeight: 50,
                  borderBottom: "1px solid var(--border-light, rgba(255,255,255,0.06))",
                }}
              >
                <button
                  type="button"
                  onClick={() => submitQueryNow(term)}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left"
                >
                  <Clock size={16} className="shrink-0" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                  <span className="truncate text-[14px]" style={{ color: "var(--text-primary)" }}>
                    {term}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${term} from recent searches`}
                  onClick={() => removeRecent(term)}
                  className="shrink-0 w-10 h-10 flex items-center justify-center rounded-full"
                  style={{ color: "var(--text-muted)" }}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );

  const renderMainBody = () => {
    if (!hasActiveQuery) {
      return renderEmptyQueryView();
    }

    if (searchError) {
      return (
        <div
          className="rounded-[12px] px-6 py-10 text-center"
          style={{
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
          }}
        >
          <p className="text-[15px] font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
            Something went wrong
          </p>
          <p className="text-[13px] mb-4" style={{ color: "var(--text-muted)" }}>
            {searchError}
          </p>
          <button
            type="button"
            onClick={() => setRetryToken((t) => t + 1)}
            className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-full text-[13px] font-semibold text-white"
            style={{ background: "#CC002B" }}
          >
            Retry
          </button>
        </div>
      );
    }

    if (loadingSearch) {
      return scope === "videos" ? renderVideoGridSkeletons(10) : renderSkeletons(6);
    }

    if (results.length === 0) {
      return (
        <div
          data-testid="search-no-results"
          className="rounded-[12px] px-6 py-12 flex flex-col items-center text-center"
          style={{
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
          }}
        >
          <span
            className="w-12 h-12 rounded-full flex items-center justify-center mb-3"
            style={{ background: "var(--bg-secondary)", color: "var(--text-muted)" }}
            aria-hidden="true"
          >
            <SearchIcon size={22} />
          </span>
          <p className="text-[15px] font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
            No results for '{trimmedQuery}'
          </p>
          <p className="text-[13px] mb-4" style={{ color: "var(--text-muted)" }}>
            Try checking the spelling or using another keyword.
          </p>
          {suggestion && (
            <button
              type="button"
              data-testid="search-did-you-mean"
              onClick={() => submitQueryNow(suggestion)}
              className="mb-4 px-4 min-h-[40px] rounded-full text-[13px] font-semibold"
              style={{
                background: "var(--bg-secondary)",
                color: "var(--text-primary)",
                border: "1px solid #FF073A",
              }}
            >
              Did you mean: <span style={{ color: "#FF073A" }}>{suggestion}</span>?
            </button>
          )}
          <button
            type="button"
            onClick={resetSearch}
            className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-full text-[13px] font-semibold text-white"
            style={{ background: "#CC002B" }}
          >
            Reset search
          </button>
        </div>
      );
    }

    const videoItems = results.filter((r) => r.type === "video");
    const nonVideoItems = results.filter((r) => r.type !== "video");

    return (
      <>
        {hasEmptyCategoryInAll && (
          <p
            data-testid="search-other-categories"
            className="text-[12px] px-1 mb-2"
            style={{ color: "var(--text-muted)" }}
          >
            Showing results in other categories
          </p>
        )}

        {scope === "videos" ? (
          <div data-testid="search-video-grid" className="search-video-grid">
            {videoItems.map((item, idx) => (
              <VideoTile
                key={`video-${item.id}`}
                item={item}
                index={idx}
                onTap={(tapped) => openVideoInModal(tapped, videoItems)}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {nonVideoItems.length > 0 && (
              <div
                data-testid="search-results-list"
                className="rounded-[12px] overflow-hidden"
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
                }}
              >
                {nonVideoItems.map((item) => renderResultItem(item))}
              </div>
            )}

            {videoItems.length > 0 && (
              <section aria-label="Videos">
                <div data-testid="search-video-mini-grid" className="search-video-mini-grid">
                  {videoItems.slice(0, 6).map((item, idx) => (
                    <VideoTile
                      key={`mini-video-${item.id}`}
                      item={item}
                      index={idx}
                      onTap={(tapped) => openVideoInModal(tapped, videoItems)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="search-see-all-videos"
                  onClick={() => handleScopeChange("videos")}
                  className="mt-2 w-full flex items-center justify-between px-3.5 rounded-[12px] text-[13px] font-semibold hover:bg-[var(--bg-secondary)] transition-colors"
                  style={{
                    minHeight: 44,
                    background: "var(--bg-elevated)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
                  }}
                >
                  <span>See all videos</span>
                  <ChevronRight size={16} style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                </button>
              </section>
            )}
          </div>
        )}

        {hasMore && scope !== "all" && (
          <div ref={loadMoreSentinelRef} className="py-4 text-center">
            {loadingMore && (
              <span className="inline-flex items-center gap-2 text-[13px]" style={{ color: "var(--text-muted)" }}>
                <Loader2 size={16} className="animate-spin" />
                Loading more…
              </span>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <div
      className="min-h-[100dvh] flex flex-col lg:pl-[240px] lg:pt-16"
      style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}
    >
      {/* Top sticky header: Search bar + Scope tabs */}
      <header
        className="sticky top-0 z-20"
        style={{
          background: "var(--bg-primary)",
          borderBottom: "1px solid var(--border-light, rgba(255,255,255,0.06))",
          paddingTop: "env(safe-area-inset-top)",
        }}
      >
        <div className="max-w-3xl mx-auto px-3 pt-2.5 pb-2">
          <div className="flex items-center gap-2 relative">
            <button
              type="button"
              aria-label="Go back"
              onClick={() => navigate(-1)}
              className="shrink-0 w-11 h-11 flex items-center justify-center rounded-full hover:bg-[var(--bg-secondary)]"
              style={{ color: "var(--text-primary)" }}
            >
              <ArrowLeft size={20} />
            </button>

            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                submitQueryNow(inputValue);
              }}
              className="flex-1 min-w-0 flex items-center gap-2 rounded-[12px] px-3 min-h-[44px] focus-within:ring-2 focus-within:ring-[#FF073A]"
              style={{
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
              }}
            >
              <SearchIcon size={17} className="shrink-0" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
              <label htmlFor="search-input" className="sr-only">
                Search creators, videos, tags, audio
              </label>
              <input
                id="search-input"
                ref={inputRef}
                type="text"
                maxLength={80}
                placeholder="Search creators, posts, tags"
                value={inputValue}
                onFocus={() => setShowSuggestDropdown(true)}
                onBlur={() => setTimeout(() => setShowSuggestDropdown(false), 150)}
                onChange={(e) => {
                  const val = e.target.value;
                  setInputValue(val);
                  setPage(1);
                  setQuery(val);
                  setShowSuggestDropdown(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    resetSearch();
                  }
                }}
                autoComplete="off"
                className="flex-1 min-w-0 bg-transparent outline-none border-none text-[14px] sm:text-[15px]"
                style={{ color: "var(--text-primary)" }}
              />

              {loadingSearch && (
                <Loader2
                  size={16}
                  data-testid="search-loading-spinner"
                  className="shrink-0 animate-spin"
                  style={{ color: "var(--text-muted)" }}
                  aria-label="Searching"
                />
              )}

              {inputValue && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={resetSearch}
                  className="shrink-0 w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--bg-secondary)]"
                  style={{ color: "var(--text-muted)" }}
                >
                  <X size={16} />
                </button>
              )}
            </form>

            {/* Prefix autocomplete dropdown */}
            {showSuggestDropdown && suggestionsList.length > 0 && inputValue.trim().length >= 1 && !loadingSearch && (
              <div
                data-testid="search-suggest-dropdown"
                className="absolute left-12 right-0 top-[48px] z-30 rounded-[12px] overflow-hidden shadow-lg"
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
                }}
              >
                {suggestionsList.map((s, idx) => (
                  <button
                    key={`${s.type}-${s.value}-${idx}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      submitQueryNow(s.value);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-[var(--bg-secondary)]"
                    style={{
                      minHeight: 44,
                      borderBottom: "1px solid var(--border-light, rgba(255,255,255,0.06))",
                    }}
                  >
                    {s.type === "person" ? (
                      <UserIcon size={15} style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                    ) : (
                      <Music size={15} style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                    )}
                    <span className="truncate text-[13px]" style={{ color: "var(--text-primary)" }}>
                      {s.label}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {inputValue.trim().length === 1 && (
            <p className="text-[12px] pl-14 pt-1" style={{ color: "var(--text-muted)" }}>
              Type at least 2 characters to search.
            </p>
          )}
        </div>

        {/* Scrollable Scope Tabs */}
        <div className="max-w-3xl mx-auto px-3">
          <div
            role="tablist"
            aria-label="Search categories"
            className="flex items-center gap-4 overflow-x-auto"
            style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
          >
            {TABS.map((tab) => {
              const active = scope === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleScopeChange(tab.id)}
                  className="shrink-0 min-h-[42px] px-1.5 text-[14px] font-semibold whitespace-nowrap transition-colors"
                  style={{
                    color: active ? "var(--text-primary)" : "var(--text-muted)",
                    borderBottom: active ? "2px solid #FF073A" : "2px solid transparent",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main content */}
      <main
        className="flex-1 w-full max-w-3xl mx-auto px-3 pt-4"
        style={{ paddingBottom: "calc(88px + env(safe-area-inset-bottom))" }}
      >
        {/* Screen-reader live result announcement */}
        <div aria-live="polite" className="sr-only" data-testid="search-live-count">
          {hasActiveQuery && !loadingSearch && !searchError
            ? results.length === 0
              ? `No results for ${trimmedQuery}`
              : `${results.length} results for ${trimmedQuery}`
            : ""}
        </div>

        {renderMainBody()}
      </main>

      <Navbar />

      {modalPostId !== null && (
        <SearchReelsModal
          videos={modalVideos}
          initialPostId={modalPostId}
          onClose={handleCloseVideoModal}
          onActivePostChange={handleModalPostChange}
        />
      )}
    </div>
  );
};

export default Search;
