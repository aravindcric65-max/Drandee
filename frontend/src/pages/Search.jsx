import { trackEvent } from '../utils/analytics';
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { UserContext } from "../context/UserContext";
import DefaultAvatar from "../components/DefaultAvatar";
import { resolveMediaUrl, isMediaFailed, markMediaFailed } from "../utils/mediaUrl";
import { SafeImage } from "../components/common/SafeImage";
import Navbar from "../components/Navbar";
import {
  Search as SearchIcon,
  X,
  Clock,
  TrendingUp,
  ArrowLeft,
  ChevronRight,
  Hash,
  User as UserIcon,
  FileText,
  Sparkles,
  Users,
  Flame,
} from "lucide-react";

const TABS = [
  { id: "top", label: "Top", icon: Sparkles },
  { id: "people", label: "People", icon: Users },
  { id: "posts", label: "Posts", icon: FileText },
  { id: "hashtags", label: "Hashtags", icon: Hash },
  { id: "trending", label: "Trending", icon: Flame },
  { id: "creators", label: "Creators", icon: Sparkles },
];

const HISTORY_KEY = "drandee_search_history";
const HISTORY_MAX = 8;
const POSTS_PAGE = 20;
const DEBOUNCE_MS = 300;

const fmtCount = (n) => {
  const v = parseInt(n, 10) || 0;
  if (v >= 1000000) return (v / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
  if (v >= 1000) return (v / 1000).toFixed(1).replace(/\.0$/, "") + "k";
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
    /* storage unavailable — history is best-effort */
  }
};

const Search = () => {
  const navigate = useNavigate();
  const { user, followUser, unfollowUser } = useContext(UserContext) || {};

  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState("top");

  useEffect(() => { document.title = 'Search — Drandee'; }, []);

  const [results, setResults] = useState({ users: [], posts: [], hashtags: [] });
  const [trendingData, setTrendingData] = useState([]);
  const [creatorsData, setCreatorsData] = useState([]);

  const [loadingSearch, setLoadingSearch] = useState(false);
  const [loadingTrending, setLoadingTrending] = useState(true);
  const [loadingCreators, setLoadingCreators] = useState(true);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [trendingError, setTrendingError] = useState(null);
  const [creatorsError, setCreatorsError] = useState(null);

  const [postOffset, setPostOffset] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const [recent, setRecent] = useState(loadHistory);
  const [inputValue, setInputValue] = useState("");

  const inputRef = useRef(null);
  const debounceRef = useRef(null);
  const searchAbortRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  /* ---- Debounced search: users + posts + hashtags in parallel ---- */
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (searchAbortRef.current) searchAbortRef.current.abort();

    const q = query.trim();

    if (!q) {
      setResults({ users: [], posts: [], hashtags: [] });
      setPostOffset(0);
      setHasMorePosts(false);
      setSearchError(null);
      setLoadingSearch(false);
      return;
    }

    setLoadingSearch(true);
    setSearchError(null);

    const controller = new AbortController();
    searchAbortRef.current = controller;

    debounceRef.current = setTimeout(async () => {
      try {
        const [usersRes, postsRes, hashtagsRes] = await Promise.all([
          fetch(`/api/search/users?q=${encodeURIComponent(q)}&limit=20`, { signal: controller.signal }),
          fetch(`/api/search/posts?q=${encodeURIComponent(q)}&limit=${POSTS_PAGE}&offset=0`, { signal: controller.signal }),
          fetch(`/api/search/hashtags?q=${encodeURIComponent(q)}&limit=20`, { signal: controller.signal }),
        ]);

        const [usersData, postsData, hashtagsData] = await Promise.all([
          usersRes.json(),
          postsRes.json(),
          hashtagsRes.json(),
        ]);

        const users = usersData.success && Array.isArray(usersData.users) ? usersData.users : [];
        const posts = postsData.success && Array.isArray(postsData.posts) ? postsData.posts : [];
        const hashtags = hashtagsData.success && Array.isArray(hashtagsData.hashtags) ? hashtagsData.hashtags : [];

        setResults({ users, posts, hashtags });
        setPostOffset(posts.length);
        setHasMorePosts(Boolean(postsData.pagination?.hasMore));

        // GA4: search_submitted — no search term sent; results_bucket is aggregate only
        if (users.length > 0 || posts.length > 0 || hashtags.length > 0) {
          const total = users.length + posts.length + hashtags.length;
          const resultsBucket = total < 1 ? '0' : total < 10 ? '1-9' : '10+';
          trackEvent('search_submitted', { results_bucket: resultsBucket });
        }

        if (!usersData.success && !postsData.success && !hashtagsData.success) {
          setSearchError("Search failed. Please try again.");
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        setSearchError("Search failed. Please try again.");
        setResults({ users: [], posts: [], hashtags: [] });
      } finally {
        if (!controller.signal.aborted) setLoadingSearch(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      controller.abort();
    };
  }, [query, retryToken]);

  /* ---- Trending searches + creators: fetch once on mount ---- */
  useEffect(() => {
    const controller = new AbortController();

    const fetchTrending = async () => {
      setLoadingTrending(true);
      try {
        const res = await fetch("/api/search/trending?limit=10", { signal: controller.signal });
        const data = await res.json();
        if (!controller.signal.aborted) {
          setTrendingData(data.success && Array.isArray(data.trending) ? data.trending : []);
          setTrendingError(data.success ? null : "Could not load trending searches.");
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        if (!controller.signal.aborted) setTrendingError("Could not load trending searches.");
      } finally {
        if (!controller.signal.aborted) setLoadingTrending(false);
      }
    };

    const fetchCreators = async () => {
      setLoadingCreators(true);
      try {
        const res = await fetch("/api/discover/creators?type=emerging&limit=20", { signal: controller.signal });
        const data = await res.json();
        if (!controller.signal.aborted) {
          setCreatorsData(data.success && Array.isArray(data.creators) ? data.creators : []);
          setCreatorsError(data.success ? null : "Could not load creators.");
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        if (!controller.signal.aborted) setCreatorsError("Could not load creators.");
      } finally {
        if (!controller.signal.aborted) setLoadingCreators(false);
      }
    };

    fetchTrending();
    fetchCreators();

    return () => controller.abort();
  }, []);

  /* ---- Load more posts (offset-based pagination) ---- */
  const loadMorePosts = useCallback(async () => {
    const q = query.trim();
    if (!q || loadingMorePosts || !hasMorePosts) return;

    const controller = new AbortController();
    setLoadingMorePosts(true);
    try {
      const res = await fetch(
        `/api/search/posts?q=${encodeURIComponent(q)}&limit=${POSTS_PAGE}&offset=${postOffset}`,
        { signal: controller.signal }
      );
      const data = await res.json();
      if (data.success && Array.isArray(data.posts)) {
        setResults((prev) => ({ ...prev, posts: [...prev.posts, ...data.posts] }));
        setPostOffset((prev) => prev + data.posts.length);
        setHasMorePosts(Boolean(data.pagination?.hasMore));
      }
    } catch (err) {
      if (err?.name !== "AbortError") {
        /* best-effort — keep current list, user can tap Load more again */
      }
    } finally {
      setLoadingMorePosts(false);
    }
  }, [query, postOffset, hasMorePosts, loadingMorePosts]);

  /* ---- Handlers ---- */
  const pushRecent = (term) => {
    const t = term.trim();
    if (!t) return;
    setRecent((prev) => {
      const next = [t, ...prev.filter((r) => r !== t)].slice(0, HISTORY_MAX);
      saveHistory(next);
      return next;
    });
  };

  const handleSubmit = (term) => {
    const t = (term ?? inputValue).trim();
    if (!t) return;
    setInputValue(t);
    setQuery(t);
    pushRecent(t);
    setActiveTab("top");
  };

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

  const toggleFollow = (creatorId) => {
    const isFollowing = (user?.following || []).includes(creatorId);
    if (isFollowing) {
      unfollowUser(creatorId);
    } else {
      followUser(creatorId);
    }
  };

  const goToProfile = (username, id) => {
    if (username) navigate(`/u/${username}`);
    else if (id) navigate(`/profile/${id}`);
  };

  const retrySearch = () => {
    setRetryToken((t) => t + 1);
  };

  /* ---- Derived ---- */
  const hasQuery = query.trim().length > 0;
  const isFollowingCreator = (id) => (user?.following || []).includes(id);

  /* ---- Render helpers ---- */

  const UserRow = ({ user: u }) => (
    <button
      type="button"
      onClick={() => goToProfile(u.username, u.id)}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors text-left"
      style={{ minHeight: 56 }}
    >
      <DefaultAvatar
        size={44}
        src={resolveMediaUrl(u.avatar)}
        creatorId={u.id}
        creatorName={u.name || u.username}
      />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="text-[15px] font-semibold truncate" style={{ color: "var(--text-primary)" }}>
            {u.name || u.username}
          </span>
          {u.isVerified && (
            <span
              className="inline-flex items-center justify-center rounded-full"
              style={{ width: 14, height: 14, background: "var(--primary)", color: "var(--bg-primary)" }}
              aria-label="Verified"
            >
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M4 12l5 5L20 6" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          )}
        </span>
        <span className="block text-[13px] truncate" style={{ color: "var(--text-secondary)" }}>
          @{u.username}
          {u.bio ? ` · ${u.bio}` : ""}
        </span>
      </span>
      <ChevronRight size={18} style={{ color: "var(--text-muted)" }} className="shrink-0" />
    </button>
  );

  const isVideoMediaUrl = (u) => typeof u === "string" && /\.(mp4|webm|mov|m3u8)(\?|$)/i.test(u);

  const PostRow = ({ post }) => {
    const thumbRaw = post.thumbnailUrl || post.content?.thumbnailUrl || post.imageUrl || post.content?.imageUrl ||
      (Array.isArray(post.images) && (post.images[0]?.url || post.images[0])) ||
      (Array.isArray(post.content?.images) && (post.content.images[0]?.url || post.content.images[0])) || null;
    const videoRaw = post.videoUrl || post.content?.videoUrl || post.video_url;
    const videoUrl = resolveMediaUrl(videoRaw);
    const [videoThumbErr, setVideoThumbErr] = useState(() => !videoUrl || isMediaFailed(videoUrl));
    const username = post.creator?.username || post.creator_username;
    const creatorId = post.creatorId || post.user_id;
    const name = post.creatorName || post.creator?.displayName || username || "Creator";
    const thumb = typeof thumbRaw === "string" && thumbRaw.trim() && !isVideoMediaUrl(thumbRaw) ? thumbRaw : null;
    const thumbUrl = resolveMediaUrl(thumb);
    const caption = post.caption || post.content?.caption || post.content?.text || "No caption";
    const respectTotal = post.totalRespects ?? post.total_respects ?? post.stats?.totalRespects ?? 0;
    const viewTotal = post.views ?? post.watchCount ?? post.watch_count ?? post.stats?.views ?? 0;

    return (
      <button
        type="button"
        onClick={() => goToProfile(username, creatorId)}
        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors text-left"
        style={{ minHeight: 56 }}
      >
        {thumbUrl ? (
          <div
            className="shrink-0 rounded-lg overflow-hidden relative"
            style={{ width: 44, height: 44, background: "var(--bg-secondary)", border: "1px solid var(--border)" }}
          >
            <SafeImage
              src={thumbUrl}
              alt=""
              transformWidth={128}
              loading="lazy"
              showSkeleton={false}
              fallback={
                <span className="w-full h-full flex items-center justify-center" aria-hidden="true">
                  <FileText size={20} style={{ color: "var(--text-muted)" }} />
                </span>
              }
              className="w-full h-full object-cover"
            />
          </div>
        ) : videoUrl && !videoThumbErr ? (
          <div
            className="shrink-0 rounded-lg overflow-hidden relative"
            style={{ width: 44, height: 44, background: "var(--bg-secondary)", border: "1px solid var(--border)" }}
          >
            <video
              src={videoUrl}
              muted
              playsInline
              preload="metadata"
              onError={() => {
                if (videoUrl) markMediaFailed(videoUrl);
                setVideoThumbErr(true);
              }}
              className="w-full h-full object-cover"
            />
          </div>
        ) : (
          <span
            className="shrink-0 flex items-center justify-center rounded-lg"
            style={{ width: 44, height: 44, background: "var(--bg-secondary)", border: "1px solid var(--border)" }}
            aria-hidden="true"
          >
            <FileText size={20} style={{ color: "var(--text-muted)" }} />
          </span>
        )}
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-semibold truncate" style={{ color: "var(--text-primary)" }}>
            {caption}
          </span>
          <span className="block text-[13px] truncate" style={{ color: "var(--text-secondary)" }}>
            {name} · {fmtCount(respectTotal)} respects · {fmtCount(viewTotal)} views
          </span>
        </span>
        <ChevronRight size={18} style={{ color: "var(--text-muted)" }} className="shrink-0" />
      </button>
    );
  };

  const HashtagRow = ({ tag }) => (
    <button
      type="button"
      onClick={() => navigate(`/tag/${encodeURIComponent(tag.tag)}`)}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors text-left"
      style={{ minHeight: 56 }}
    >
      <span
        className="shrink-0 flex items-center justify-center rounded-full"
        style={{ width: 44, height: 44, background: "var(--bg-secondary)", border: "1px solid var(--border)" }}
        aria-hidden="true"
      >
        <Hash size={20} style={{ color: "var(--primary)" }} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-semibold truncate" style={{ color: "var(--text-primary)" }}>
          #{tag.tag}
        </span>
        <span className="block text-[13px]" style={{ color: "var(--text-secondary)" }}>
          {fmtCount(tag.postCount)} posts
        </span>
      </span>
      <ChevronRight size={18} style={{ color: "var(--text-muted)" }} className="shrink-0" />
    </button>
  );

  const CreatorRow = ({ creator }) => {
    const following = isFollowingCreator(creator.id);
    return (
      <div className="flex items-center gap-3 px-3 py-2.5" style={{ minHeight: 60 }}>
        <button
          type="button"
          onClick={() => goToProfile(creator.username, creator.id)}
          className="flex items-center gap-3 flex-1 min-w-0 text-left"
        >
          <DefaultAvatar
            size={48}
            src={resolveMediaUrl(creator.avatar)}
            creatorId={creator.id}
            creatorName={creator.name}
          />
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-semibold truncate" style={{ color: "var(--text-primary)" }}>
              {creator.name || creator.username}
            </span>
            <span className="block text-[13px] truncate" style={{ color: "var(--text-secondary)" }}>
              @{creator.username} · {fmtCount(creator.followerCount)} followers · {fmtCount(creator.postCount)} posts
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => toggleFollow(creator.id)}
          aria-pressed={following}
          className="shrink-0 rounded-full text-[13px] font-semibold transition-colors"
          style={{
            minWidth: 84,
            minHeight: 34,
            padding: "0 14px",
            background: following ? "var(--bg-secondary)" : "var(--primary)",
            color: following ? "var(--text-secondary)" : "var(--bg-primary)",
            border: `1px solid ${following ? "var(--border)" : "transparent"}`,
          }}
        >
          {following ? "Following" : "Follow"}
        </button>
      </div>
    );
  };

  const TrendingQueryRow = ({ item }) => (
    <button
      type="button"
      onClick={() => handleSubmit(item.query)}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors text-left"
      style={{ minHeight: 56 }}
    >
      <span
        className="shrink-0 flex items-center justify-center rounded-full"
        style={{ width: 44, height: 44, background: "var(--bg-secondary)", border: "1px solid var(--border)" }}
        aria-hidden="true"
      >
        <TrendingUp size={20} style={{ color: "var(--primary)" }} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-semibold truncate" style={{ color: "var(--text-primary)" }}>
          {item.query}
        </span>
        <span className="block text-[13px]" style={{ color: "var(--text-secondary)" }}>
          {fmtCount(item.searchCount)} searches · {fmtCount(item.userCount)} people
        </span>
      </span>
      <ChevronRight size={18} style={{ color: "var(--text-muted)" }} className="shrink-0" />
    </button>
  );

  const SkeletonRow = () => (
    <div className="flex items-center gap-3 px-3 py-2.5 animate-pulse" style={{ minHeight: 56 }}>
      <div className="rounded-full shrink-0" style={{ width: 44, height: 44, background: "var(--bg-secondary)" }} />
      <div className="flex-1">
        <div className="rounded mb-2" style={{ height: 12, width: "55%", background: "var(--bg-secondary)" }} />
        <div className="rounded" style={{ height: 10, width: "35%", background: "var(--bg-secondary)" }} />
      </div>
    </div>
  );

  const SkeletonList = ({ count = 6 }) => (
    <div className="px-1">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );

  const EmptyState = ({ icon: Icon, title, sub, actionLabel, onAction }) => (
    <div className="flex flex-col items-center justify-center text-center px-8" style={{ paddingTop: 64, paddingBottom: 64 }}>
      <span
        className="flex items-center justify-center rounded-full mb-4"
        style={{ width: 56, height: 56, background: "var(--bg-secondary)", color: "var(--text-muted)" }}
        aria-hidden="true"
      >
        <Icon size={26} />
      </span>
      <p className="text-[15px] font-semibold mb-1" style={{ color: "var(--text-primary)" }}>{title}</p>
      {sub && <p className="text-[13px] mb-5" style={{ color: "var(--text-secondary)" }}>{sub}</p>}
      {actionLabel && typeof onAction === "function" && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-full bg-[#FF073A] hover:bg-[#991B1B] text-white text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/60"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );

  const resetSearch = useCallback(() => {
    setInputValue("");
    setQuery("");
    setActiveTab("top");
    setSearchError(null);
    inputRef.current?.focus();
  }, []);

  const ErrorState = ({ message, onRetry }) => (
    <div className="flex flex-col items-center justify-center text-center px-8" style={{ paddingTop: 48, paddingBottom: 48 }}>
      <p className="text-[15px] font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Something went wrong</p>
      <p className="text-[13px] mb-4" style={{ color: "var(--text-secondary)" }}>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-full text-[13px] font-semibold"
        style={{
          background: "var(--primary)",
          color: "var(--bg-primary)",
          padding: "8px 20px",
          minHeight: 36,
        }}
      >
        Retry
      </button>
    </div>
  );

  const SectionHeader = ({ icon: Icon, title, action }) => (
    <div className="flex items-center justify-between px-3.5 mb-1.5">
      <span className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
        {Icon && <Icon size={14} />}
        {title}
      </span>
      {action}
    </div>
  );

  const RecentList = () => (
    <div className="mb-4">
      <SectionHeader
        icon={Clock}
        title="Recent"
        action={
          <button
            type="button"
            onClick={clearRecent}
            className="text-[13px] font-semibold"
            style={{ color: "var(--primary)", minHeight: 32, padding: "0 4px" }}
          >
            Clear all
          </button>
        }
      />
      <div className="rounded-xl" style={{ border: "1px solid var(--border)" }}>
        {recent.map((term) => (
          <div
            key={term}
            className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-[var(--bg-secondary)] transition-colors"
            style={{ minHeight: 52 }}
            onClick={() => handleSubmit(term)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && handleSubmit(term)}
          >
            <Clock size={18} className="shrink-0" style={{ color: "var(--text-muted)" }} />
            <span className="flex-1 text-[15px] truncate" style={{ color: "var(--text-primary)" }}>
              {term}
            </span>
            <button
              type="button"
              aria-label={`Remove ${term} from recent searches`}
              onClick={(e) => {
                e.stopPropagation();
                removeRecent(term);
              }}
              className="shrink-0 flex items-center justify-center rounded-full"
              style={{ width: 44, height: 44, color: "var(--text-muted)" }}
            >
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );

  const PostList = ({ posts, showMore }) => (
    <div className="rounded-xl" style={{ border: "1px solid var(--border)" }}>
      {posts.map((p) => (
        <PostRow key={`post-${p.id}`} post={p} />
      ))}
      {showMore && (
        <div className="flex justify-center py-3">
          <button
            type="button"
            onClick={loadMorePosts}
            disabled={loadingMorePosts}
            className="rounded-full text-[13px] font-semibold transition-opacity disabled:opacity-60"
            style={{
              background: "var(--bg-secondary)",
              color: "var(--text-primary)",
              border: "1px solid var(--border)",
              padding: "8px 20px",
              minHeight: 36,
            }}
          >
            {loadingMorePosts ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </div>
  );

  /* ---- Tab content ---- */
  const renderTabContent = () => {
    if (activeTab === "trending") {
      if (loadingTrending) return <SkeletonList count={5} />;
      if (trendingError) return <ErrorState message={trendingError} onRetry={() => window.location.reload()} />;
      if (trendingData.length === 0) {
        return <EmptyState icon={TrendingUp} title="No trending searches yet" sub="Popular searches will appear here." />;
      }
      return (
        <div className="rounded-xl" style={{ border: "1px solid var(--border)" }}>
          {trendingData.map((t, i) => (
            <TrendingQueryRow key={`trend-${t.query}-${i}`} item={t} />
          ))}
        </div>
      );
    }

    if (activeTab === "creators") {
      if (loadingCreators) return <SkeletonList count={6} />;
      if (creatorsError) return <ErrorState message={creatorsError} onRetry={() => window.location.reload()} />;
      if (creatorsData.length === 0) {
        return <EmptyState icon={UserIcon} title="No creators to discover" sub="Check back later for new creators." />;
      }
      return (
        <div className="rounded-xl" style={{ border: "1px solid var(--border)" }}>
          {creatorsData.map((c) => (
            <CreatorRow key={`creator-${c.id}`} creator={c} />
          ))}
        </div>
      );
    }

    // Search-driven tabs
    if (!hasQuery) {
      if (activeTab === "top") {
        return (
          <>
            {recent.length > 0 && <RecentList />}
            {loadingTrending ? (
              <SkeletonList count={5} />
            ) : trendingData.length > 0 ? (
              <>
                <SectionHeader icon={TrendingUp} title="Trending searches" />
                <div className="rounded-xl mb-4" style={{ border: "1px solid var(--border)" }}>
                  {trendingData.map((t, i) => (
                    <TrendingQueryRow key={`trend-home-${t.query}-${i}`} item={t} />
                  ))}
                </div>
              </>
            ) : null}
            {loadingCreators ? (
              <SkeletonList count={3} />
            ) : creatorsData.length > 0 ? (
              <>
                <SectionHeader icon={Sparkles} title="Creators to follow" />
                <div className="rounded-xl" style={{ border: "1px solid var(--border)" }}>
                  {creatorsData.slice(0, 5).map((c) => (
                    <CreatorRow key={`creator-home-${c.id}`} creator={c} />
                  ))}
                </div>
              </>
            ) : null}
          </>
        );
      }
      return (
        <EmptyState
          icon={SearchIcon}
          title="Start typing to search"
          sub={`Search ${activeTab === "people" ? "people" : activeTab === "posts" ? "posts" : "hashtags"} on Drandee.`}
        />
      );
    }

    if (searchError) {
      return <ErrorState message={searchError} onRetry={retrySearch} />;
    }

    if (loadingSearch) {
      return <SkeletonList count={activeTab === "top" ? 8 : 6} />;
    }

    if (activeTab === "top") {
      const total = results.users.length + results.posts.length + results.hashtags.length;
      if (total === 0) {
        return (
          <EmptyState
            icon={SearchIcon}
            title="No results found"
            sub={`Nothing matches "${query}". Try a different term.`}
            actionLabel="Reset search"
            onAction={resetSearch}
          />
        );
      }
      return (
        <>
          {results.users.length > 0 && (
            <>
              <SectionHeader icon={UserIcon} title="People" />
              <div className="rounded-xl mb-4" style={{ border: "1px solid var(--border)" }}>
                {results.users.slice(0, 5).map((u) => (
                  <UserRow key={`user-${u.id}`} user={u} />
                ))}
              </div>
            </>
          )}
          {results.posts.length > 0 && (
            <>
              <SectionHeader icon={FileText} title="Posts" />
              <PostList posts={results.posts.slice(0, 5)} showMore={false} />
              <div className="mb-4" />
            </>
          )}
          {results.hashtags.length > 0 && (
            <>
              <SectionHeader icon={Hash} title="Hashtags" />
              <div className="rounded-xl" style={{ border: "1px solid var(--border)" }}>
                {results.hashtags.slice(0, 5).map((h) => (
                  <HashtagRow key={`tag-${h.id}`} tag={h} />
                ))}
              </div>
            </>
          )}
        </>
      );
    }

    if (activeTab === "people") {
      if (results.users.length === 0) {
        return (
          <EmptyState
            icon={UserIcon}
            title="No people found"
            sub={`No one matches "${query}".`}
            actionLabel="Reset search"
            onAction={resetSearch}
          />
        );
      }
      return (
        <div className="rounded-xl" style={{ border: "1px solid var(--border)" }}>
          {results.users.map((u) => (
            <UserRow key={`user-${u.id}`} user={u} />
          ))}
        </div>
      );
    }

    if (activeTab === "posts") {
      if (results.posts.length === 0) {
        return (
          <EmptyState
            icon={FileText}
            title="No posts found"
            sub={`No posts match "${query}".`}
            actionLabel="Reset search"
            onAction={resetSearch}
          />
        );
      }
      return <PostList posts={results.posts} showMore={hasMorePosts} />;
    }

    // hashtags
    if (results.hashtags.length === 0) {
      return (
        <EmptyState
          icon={Hash}
          title="No hashtags found"
          sub={`No hashtags match "${query}".`}
          actionLabel="Reset search"
          onAction={resetSearch}
        />
      );
    }
    return (
      <div className="rounded-xl" style={{ border: "1px solid var(--border)" }}>
        {results.hashtags.map((h) => (
          <HashtagRow key={`tag-${h.id}`} tag={h} />
        ))}
      </div>
    );
  };

  return (
    <div
      className="h-[100dvh] overflow-hidden flex flex-col lg:pl-[240px] lg:pt-16"
      style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}
    >
      {/* Top bar */}
      <div
        className="flex-none z-20"
        style={{
          background: "var(--bg-primary)",
          borderBottom: "1px solid var(--border)",
          paddingTop: "env(safe-area-inset-top)",
        }}
      >
        <div className="flex items-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-3 py-2 sm:py-2.5">
          <button
            type="button"
            aria-label="Go back"
            onClick={() => navigate(-1)}
            className="shrink-0 flex items-center justify-center rounded-full"
            style={{ width: 44, height: 44, color: "var(--text-primary)" }}
          >
            <ArrowLeft size={22} />
          </button>

          <form
            className="flex-1 min-w-0 flex items-center gap-1.5 sm:gap-2 rounded-full"
            style={{
              background: "var(--bg-secondary)",
              border: "1px solid var(--border)",
              padding: "7px 12px",
            }}
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit(inputValue);
            }}
            role="search"
          >
            <SearchIcon size={17} className="shrink-0" style={{ color: "var(--text-muted)" }} />
            <label htmlFor="search-input" className="sr-only">Search Drandee</label>
            <input
              id="search-input"
              ref={inputRef}
              type="text"
              placeholder="Search creators, posts, tags"
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                setQuery(e.target.value);
              }}
              autoComplete="off"
              className="flex-1 min-w-0 bg-transparent outline-none border-none text-[14px] sm:text-[15px]"
              style={{ color: "var(--text-primary)" }}
            />
            {inputValue && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setInputValue("");
                  setQuery("");
                  inputRef.current?.focus();
                }}
                className="shrink-0 flex items-center justify-center rounded-full"
                style={{ width: 44, height: 44, color: "var(--text-muted)" }}
              >
                <X size={15} />
              </button>
            )}
          </form>

          <button
            type="button"
            onClick={() => navigate(-1)}
            className="shrink-0 text-[13px] sm:text-[14px] font-medium"
            style={{ color: "var(--primary)", minHeight: 44, padding: "0 4px" }}
          >
            Cancel
          </button>
        </div>

        {/* Tab bar */}
        <div
          className="flex gap-1.5 overflow-x-auto px-3 pb-2.5"
          style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
          role="tablist"
          aria-label="Search categories"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className="shrink-0 flex items-center gap-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap transition-colors"
                style={{
                  padding: "7px 14px",
                  minHeight: 36,
                  background: isActive ? "color-mix(in srgb, var(--primary) 18%, transparent)" : "var(--bg-secondary)",
                  color: isActive ? "var(--primary)" : "var(--text-secondary)",
                  border: `1px solid ${isActive ? "color-mix(in srgb, var(--primary) 40%, transparent)" : "var(--border)"}`,
                }}
              >
                <Icon size={14} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <main
        className="flex-1 overflow-y-auto px-3 pt-3"
        style={{ WebkitOverflowScrolling: "touch", paddingBottom: "calc(80px + env(safe-area-inset-bottom))" }}
      >
        {renderTabContent()}
      </main>

      <Navbar />
    </div>
  );
};

export default Search;
