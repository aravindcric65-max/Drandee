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
  Film,
  Loader2,
  User as UserIcon,
} from "lucide-react";
import { UserContext } from "../context/UserContext";
import DefaultAvatar from "../components/DefaultAvatar";
import { SafeImage } from "../components/common/SafeImage";
import Navbar from "../components/Navbar";
import { resolveMediaUrl } from "../utils/mediaUrl";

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

const decodeBasicEntities = (str) =>
  String(str ?? "")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");

/**
 * Safely renders backend-escaped <mark>...</mark> snippets as React JSX nodes.
 */
const HighlightText = ({ highlight, fallback = "" }) => {
  const raw = typeof highlight === "string" && highlight.length > 0 ? highlight : fallback;
  if (!raw) return null;

  const parts = String(raw).split(/(<mark>[\s\S]*?<\/mark>)/gi);
  return (
    <>
      {parts.map((part, idx) => {
        if (/^<mark>[\s\S]*<\/mark>$/i.test(part)) {
          const inner = part.slice(6, -7);
          return (
            <mark
              key={idx}
              style={{
                backgroundColor: "rgba(255, 7, 58, 0.2)",
                color: "inherit",
                borderRadius: 2,
                padding: "0 2px",
              }}
            >
              {decodeBasicEntities(inner)}
            </mark>
          );
        }
        return <span key={idx}>{decodeBasicEntities(part)}</span>;
      })}
    </>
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

  const inputRef = useRef(null);
  const debounceRef = useRef(null);
  const abortRef = useRef(null);
  const suggestAbortRef = useRef(null);
  const loadMoreSentinelRef = useRef(null);
  const skipNextDebounceRef = useRef(false);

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

    fetch("/api/search/trending", { signal: controller.signal })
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

    fetch(`/api/search/suggest?q=${encodeURIComponent(q)}`, { signal: controller.signal })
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
          `/api/search?q=${encodeURIComponent(qTerm)}&scope=${encodeURIComponent(targetScope)}&page=${targetPage}&limit=${PAGE_LIMIT}`,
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
      const req = fetch("/api/search/click", {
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

  const navigateToResult = (item) => {
    trackResultClick(queryId, item.id);
    if (item.type === "person") {
      if (item.username) navigate(`/u/${encodeURIComponent(item.username)}`);
      else navigate(`/profile/${item.id}`);
    } else if (item.type === "video") {
      navigate(`/reels?postId=${encodeURIComponent(item.id)}`);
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
        <DefaultAvatar
          size={44}
          src={resolveMediaUrl(item.avatarUrl)}
          creatorId={item.id}
          creatorName={item.name || item.username}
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

  const renderVideoRow = (item) => {
    const thumb = resolveMediaUrl(item.thumbnail);
    const videoUrl = resolveMediaUrl(item.videoUrl);
    return (
      <button
        key={`video-${item.id}`}
        type="button"
        data-testid={`search-result-video-${item.id}`}
        onClick={() => navigateToResult(item)}
        className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-[var(--bg-secondary)] transition-colors"
        style={{
          minHeight: 80,
          borderBottom: "1px solid var(--border-light, rgba(255,255,255,0.06))",
        }}
      >
        <div
          className="shrink-0 w-16 h-16 rounded-[10px] overflow-hidden flex items-center justify-center"
          style={{
            background: "var(--bg-secondary)",
            border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
          }}
        >
          {thumb ? (
            <SafeImage
              src={thumb}
              alt={item.caption || "Video thumbnail"}
              transformWidth={160}
              loading="lazy"
              showSkeleton={false}
              className="w-full h-full object-cover"
              fallback={<Film size={22} style={{ color: "var(--text-muted)" }} aria-hidden="true" />}
            />
          ) : videoUrl ? (
            <video
              src={videoUrl}
              muted
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
            />
          ) : (
            <Film size={22} style={{ color: "var(--text-muted)" }} aria-hidden="true" />
          )}
        </div>
        <span className="flex-1 min-w-0">
          <span
            className="block text-[14px] font-medium line-clamp-2 leading-snug"
            style={{ color: "var(--text-primary)" }}
          >
            <HighlightText highlight={item.highlight} fallback={item.caption || "Untitled post"} />
          </span>
          <span
            className="block text-[12px] mt-1 truncate"
            style={{ color: "var(--text-muted)" }}
          >
            @{item.creator?.username || "creator"} · {fmtCount(item.respects)} respects · {fmtCount(item.comments)} comments
          </span>
        </span>
        <ChevronRight size={18} style={{ color: "var(--text-muted)" }} className="shrink-0" aria-hidden="true" />
      </button>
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
    const cover = resolveMediaUrl(item.coverUrl);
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
          {cover ? (
            <img src={cover} alt="" loading="lazy" className="w-full h-full object-cover" />
          ) : (
            <Music size={18} style={{ color: "var(--text-primary)" }} />
          )}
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
    if (item.type === "video") return renderVideoRow(item);
    if (item.type === "tag") return renderTagRow(item);
    if (item.type === "audio") return renderAudioRow(item);
    return null;
  };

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
      return renderSkeletons(6);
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
            No results for &lsquo;{trimmedQuery}&rsquo;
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

        <div
          data-testid="search-results-list"
          className="rounded-[12px] overflow-hidden"
          style={{
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-light, rgba(255,255,255,0.06))",
          }}
        >
          {results.map((item) => renderResultItem(item))}
        </div>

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
    </div>
  );
};

export default Search;
