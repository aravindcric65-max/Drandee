import React, { useState, useEffect, useCallback, useContext, useRef } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Hash, Eye, Heart, Video, Image as ImageIcon, Music, RefreshCw } from 'lucide-react';
import { ProfileContentViewer } from '../components/profile/ProfileContentViewer';
import DefaultAvatar from '../components/DefaultAvatar';
import { SafeImage } from '../components/common/SafeImage';
import { MediaThumb } from '../components/common/MediaThumb';
import { getPostThumbSources } from '../utils/media';
import { UserContext } from '../context/UserContext';
import { applySeoHead } from '../utils/seoHead';
import { safeJson } from '../utils/safeFetch';
import { SITE_URL } from '../config/seo';
import NicheStrengthBadge from '../components/common/NicheStrengthBadge';

const fmt = (n) => {
  if (n == null || n === 0) return '0';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
};

const TABS = [
  { id: 'top',      label: 'Top' },
  { id: 'recent',   label: 'Recent' },
  { id: 'video',    label: 'Reels' },
  { id: 'image',    label: 'Images' },
  { id: 'text',     label: 'Text' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'audio',    label: 'Audio' },
];

export const HashtagPage = () => {
  const { tag } = useParams();
  const navigate = useNavigate();
  const { followUser, unfollowUser, user: currentUser } = useContext(UserContext) || {};

  const tagStr = String(tag || '').replace(/^#+/, '').toLowerCase();

  const [activeTab, setActiveTab] = useState('top');
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState(null);

  const [posts, setPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postsError, setPostsError] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [offset, setOffset] = useState(0);
  const [openPostIndex, setOpenPostIndex] = useState(null);
  const [followedMap, setFollowedMap] = useState({});

  const fetchSummary = useCallback(async (signal) => {
    if (!tagStr) return;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await fetch(`/api/hashtags/${encodeURIComponent(tagStr)}/summary`, { signal });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        setSummary({
          success: true,
          tag: tagStr,
          postCount: 0,
          totalViews: 0,
          totalRespects: 0,
          relatedTags: [],
          topCreators: [],
        });
        return;
      }
      const data = await safeJson(res, null);
      if (!res.ok) {
        if (res.status >= 500) {
          throw new Error('Unable to load tag overview right now');
        }
        setSummary({
          success: true,
          tag: tagStr,
          postCount: 0,
          totalViews: 0,
          totalRespects: 0,
          relatedTags: [],
          topCreators: [],
        });
        return;
      }
      if (data?.success) {
        setSummary(data);
      } else {
        setSummary({
          success: true,
          tag: tagStr,
          postCount: 0,
          totalViews: 0,
          totalRespects: 0,
          relatedTags: [],
          topCreators: [],
        });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setSummaryError(err.message || 'Unable to load tag stats');
      }
    } finally {
      if (!signal?.aborted) setSummaryLoading(false);
    }
  }, [tagStr]);

  // Store offset in a ref so fetchPosts always reads the current value
  // without offset needing to be a useCallback dependency (which caused
  // stale-closure re-fires on every successful fetch).
  const offsetRef = useRef(offset);
  useEffect(() => { offsetRef.current = offset; }, [offset]);

  const fetchPosts = useCallback(async (reset = false, signal) => {
    if (!tagStr || activeTab === 'accounts' || activeTab === 'audio') return;
    setPostsLoading(true);
    setPostsError(null);
    const currentOffset = reset ? 0 : offsetRef.current;
    const sort = activeTab === 'recent' ? 'recent' : 'top';
    const type = activeTab === 'video' ? 'video'
               : activeTab === 'image' ? 'image'
               : activeTab === 'text' ? 'text'
               : 'all';
    try {
      const res = await fetch(
        `/api/hashtags/${encodeURIComponent(tagStr)}/posts?sort=${sort}&type=${type}&limit=30&offset=${currentOffset}`,
        { signal }
      );
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        if (reset) {
          setPosts([]);
          setOffset(0);
          offsetRef.current = 0;
        }
        setHasMore(false);
        return;
      }
      const data = await safeJson(res, null);
      if (!res.ok) {
        if (res.status >= 500) {
          throw new Error('Could not load posts right now');
        }
        if (reset) setPosts([]);
        setHasMore(false);
        return;
      }
      if (!data?.success) {
        if (reset) setPosts([]);
        setHasMore(false);
        return;
      }
      const incoming = data.posts || [];
      if (reset) {
        setPosts(incoming);
        setOffset(incoming.length);
        offsetRef.current = incoming.length;
      } else {
        setPosts(prev => {
          const ids = new Set(prev.map(p => p.id));
          return [...prev, ...incoming.filter(p => !ids.has(p.id))];
        });
        setOffset(currentOffset + incoming.length);
        offsetRef.current = currentOffset + incoming.length;
      }
      setHasMore(data.pagination?.hasMore ?? false);
    } catch (err) {
      if (err?.name !== 'AbortError') setPostsError(err.message || 'Unable to load posts');
    } finally {
      if (!signal?.aborted) setPostsLoading(false);
    }
  }, [tagStr, activeTab]); // offset removed — read via offsetRef

  useEffect(() => {
    const controller = new AbortController();
    fetchSummary(controller.signal);
    return () => controller.abort();
  }, [fetchSummary]);

  useEffect(() => {
    setPosts([]);
    setOffset(0);
    setHasMore(true);
    setPostsError(null);
    setOpenPostIndex(null);
    const controller = new AbortController();
    if (activeTab !== 'accounts' && activeTab !== 'audio') {
      fetchPosts(true, controller.signal);
    }
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagStr, activeTab]);

  useEffect(() => {
    const handler = (e) => {
      const { postId, action, delta } = e.detail || {};
      if (!postId) return;
      setPosts(prev => prev.map(p => {
        if (String(p.id) !== String(postId)) return p;
        const u = { ...p };
        if (action === 'respect') u.totalRespects = Math.max(0, (u.totalRespects || 0) + delta);
        if (action === 'comment') u.comments = Math.max(0, (u.comments || 0) + delta);
        if (action === 'share') u.shares = Math.max(0, (u.shares || 0) + delta);
        if (action === 'save') u.saves = Math.max(0, (u.saves || 0) + delta);
        return u;
      }));
    };
    const delHandler = (e) => {
      const { postId } = e.detail || {};
      if (postId) setPosts(prev => prev.filter(p => String(p.id) !== String(postId)));
    };
    window.addEventListener('engagement_updated', handler);
    window.addEventListener('post_deleted', delHandler);
    return () => {
      window.removeEventListener('engagement_updated', handler);
      window.removeEventListener('post_deleted', delHandler);
    };
  }, []);

  const handleFollow = useCallback(async (userId, isCurrentlyFollowing) => {
    setFollowedMap(prev => ({ ...prev, [userId]: !isCurrentlyFollowing }));
    try {
      if (isCurrentlyFollowing) await unfollowUser?.(userId);
      else await followUser?.(userId);
    } catch {
      setFollowedMap(prev => ({ ...prev, [userId]: isCurrentlyFollowing }));
    }
  }, [followUser, unfollowUser]);

  const isContentTab = !['accounts', 'audio'].includes(activeTab);

  // SEO metadata & CollectionPage JSON-LD for public topic pages
  useEffect(() => {
    if (!tagStr) return;
    const postCountText = summary?.postCount ? ` · ${fmt(summary.postCount)} posts` : '';
    const respectsText = summary?.totalRespects ? ` · ${fmt(summary.totalRespects)} respects` : '';
    const canonicalPath = `/tag/${encodeURIComponent(tagStr)}`;
    const baseUrl = (SITE_URL || 'https://drandee.in').replace(/\/+$/, '');

    applySeoHead({
      title: `#${tagStr} — Creators & Posts | Drandee`,
      description: `Explore #${tagStr} posts, reels, and authentic creators on Drandee${postCountText}${respectsText}.`,
      canonicalPath,
      type: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: `#${tagStr} on Drandee`,
        url: `${baseUrl}${canonicalPath}`,
        about: {
          '@type': 'Thing',
          name: tagStr,
        },
        ...(summary?.topCreators?.length
          ? {
              hasPart: summary.topCreators.slice(0, 6).map((c) => ({
                '@type': 'Person',
                name: c.displayName || c.username,
                url: `${baseUrl}/u/${encodeURIComponent(c.username || c.id)}`,
              })),
            }
          : {}),
      },
    });
  }, [tagStr, summary?.postCount, summary?.totalRespects, summary?.topCreators]);

  return (
    <div className="w-full h-[100dvh] bg-[var(--bg-primary)] flex flex-col overflow-hidden lg:pl-[240px] lg:pt-16">
      {/* Header */}
      <div className="flex-none z-30 bg-[var(--bg-primary)] border-b border-[var(--border)] px-4 pt-[calc(12px+env(safe-area-inset-top))] lg:pt-3 pb-0">
        <div className="flex items-center gap-3 mb-2">
          <button
            onClick={() => navigate(-1)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 hover:bg-[var(--bg-elevated)] rounded-full transition-colors"
            aria-label="Back"
          >
            <ArrowLeft size={24} className="text-[var(--text-primary)]" />
          </button>
          <div className="w-10 h-10 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-center text-[var(--primary)]">
            <Hash size={20} strokeWidth={2.5} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[18px] font-bold text-[var(--text-primary)] truncate">#{tagStr}</h1>
              <NicheStrengthBadge niche={tagStr} compact />
            </div>
            {!summaryLoading && summary && (
              <p className="text-[12px] text-[var(--text-muted)]">
                {fmt(summary.postCount)} posts · {fmt(summary.totalViews)} views · {fmt(summary.totalRespects)} respects
              </p>
            )}
            {!summaryLoading && !summary && summaryError && (
              <p className="text-[12px] text-[var(--text-muted)]">
                Tag overview unavailable · <button type="button" onClick={() => fetchSummary()} className="underline text-[var(--text-link)]">Retry</button>
              </p>
            )}
          </div>
          <Link
            to="/explore"
            className="shrink-0 inline-flex items-center min-h-[44px] px-3 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[12px] font-semibold text-[var(--text-primary)] no-underline hover:border-[#FF073A]"
          >
            Explore
          </Link>
        </div>

        {/* Related tag chips (always >= 3 related tags + /explore link) & top creator links */}
        <div className="flex flex-wrap items-center gap-2 overflow-x-auto pb-2 hide-scrollbar">
          {(() => {
            const fromApi = Array.isArray(summary?.relatedTags)
              ? summary.relatedTags.map((rt) => String(rt?.tag || '').replace(/^#+/, '').trim()).filter(Boolean)
              : [];
            const relatedList = [];
            for (const candidate of [...fromApi, 'filmmaking', 'music', 'design', 'tamil']) {
              if (candidate.toLowerCase() !== tagStr && !relatedList.some((x) => x.toLowerCase() === candidate.toLowerCase())) {
                relatedList.push(candidate);
              }
              if (relatedList.length >= 6 && fromApi.length >= 3) break;
              if (relatedList.length >= 3 && fromApi.length === 0) break;
            }
            return (
              <ul className="flex flex-wrap gap-2 list-none m-0 p-0" aria-label="Related hashtags">
                {relatedList.map((relTag) => (
                  <li key={relTag} className="shrink-0">
                    <Link
                      to={`/tag/${encodeURIComponent(relTag)}`}
                      className="inline-flex items-center px-3 py-1 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-link)] text-[13px] font-medium hover:border-[var(--primary)] transition-colors no-underline"
                    >
                      #{relTag}
                    </Link>{' '}
                  </li>
                ))}
              </ul>
            );
          })()}
          {summary?.topCreators?.slice(0, 4).map(c => {
            const creatorHref = c.username ? `/u/${encodeURIComponent(c.username)}` : `/profile/${c.id}`;
            return (
              <Link
                key={`cr-${c.id}`}
                to={creatorHref}
                className="shrink-0 inline-flex items-center px-3 py-1 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-secondary)] text-[12px] font-medium hover:border-[var(--primary)] hover:text-[var(--text-primary)] transition-colors no-underline"
              >
                @{c.username || c.displayName}
              </Link>
            );
          })}
        </div>

        {/* Tabs */}
        <div className="flex overflow-x-auto hide-scrollbar border-t border-[var(--border)]">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 px-4 py-2.5 text-[13px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-[var(--primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content area */}
      <div className="flex-1 overflow-y-auto p-3 pb-[calc(80px+env(safe-area-inset-bottom))] lg:pb-6">

        {/* Grid for content tabs */}
        {isContentTab && (
          <>
            {postsLoading && posts.length === 0 ? (
              <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: 9 }).map((_, i) => (
                  <div key={i} className="aspect-square bg-[var(--bg-elevated)] rounded-lg animate-pulse" />
                ))}
              </div>
            ) : postsError && posts.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <p className="text-[var(--text-muted)] text-[14px]">{postsError}</p>
                <button
                  onClick={() => { setPosts([]); setOffset(0); fetchPosts(true); }}
                  className="flex items-center gap-2 px-5 py-2 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-primary)] text-[13px] font-semibold"
                >
                  <RefreshCw size={14} />Retry
                </button>
              </div>
            ) : posts.length === 0 && !postsLoading ? (
              <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
                <div className="w-16 h-16 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-center mb-4 text-[var(--text-muted)]">
                  <Hash size={32} />
                </div>
                <p className="text-[20px] font-bold text-[var(--text-primary)] mb-1">No posts found for #{tagStr} yet.</p>
                <p className="text-[var(--text-muted)] text-[14px] mb-5">Discover active topics and creators across Drandee.</p>
                <Link
                  to="/explore"
                  className="inline-flex items-center min-h-[44px] px-5 rounded-full bg-[#FF073A] text-white text-[13px] font-semibold no-underline mb-4"
                >
                  Explore Drandee
                </Link>
                <ul className="flex flex-wrap justify-center gap-2 list-none m-0 p-0" aria-label="Suggested hashtags">
                  {['filmmaking', 'music', 'design', 'tamil']
                    .filter((t) => t !== tagStr)
                    .slice(0, 3)
                    .map((relTag) => (
                      <li key={relTag}>
                        <Link
                          to={`/tag/${encodeURIComponent(relTag)}`}
                          className="inline-flex items-center min-h-[38px] px-3.5 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-link)] text-[13px] font-medium no-underline hover:border-[#FF073A]"
                        >
                          #{relTag}
                        </Link>{' '}
                      </li>
                    ))}
                </ul>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-1">
                  {posts.map((post, idx) => {
                    const { src: thumbImg, fallbackSrc: thumbFallback, videoSrc: vidUrl } = getPostThumbSources(post);
                    const isText = post.type === 'text' || post.content_type === 'text';
                    const ctLower = String(post.content_type || '').toLowerCase();
                    const isVid = post.type === 'video' || ctLower === 'video' || ctLower === 'reel' || ctLower === 'long_form';
                    return (
                      <button
                        key={post.id}
                        onClick={() => setOpenPostIndex(post.id)}
                        className="relative aspect-square rounded-lg overflow-hidden bg-[var(--bg-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/50"
                        aria-label={`Open post ${idx + 1}`}
                      >
                        {isText ? (
                          <div className="w-full h-full bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-center p-2">
                            <p className="text-[var(--text-primary)] text-[10px] line-clamp-4 text-center leading-tight">
                              {post.caption || post.content?.text || ''}
                            </p>
                          </div>
                        ) : isVid ? (
                          <MediaThumb
                            kind="post"
                            src={thumbImg}
                            fallbackSrc={thumbFallback}
                            videoSrc={vidUrl}
                            alt=""
                            loading="lazy"
                            className="w-full h-full"
                            style={{ aspectRatio: 'auto' }}
                          />
                        ) : thumbImg ? (
                          <SafeImage
                            src={thumbImg}
                            alt={post.caption || ''}
                            transformWidth={360}
                            loading="lazy"
                            showSkeleton={false}
                            fallback={
                              <div className="w-full h-full bg-[var(--bg-elevated)] flex items-center justify-center">
                                <ImageIcon size={24} className="text-[var(--text-muted)]" />
                              </div>
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-[var(--bg-elevated)] flex items-center justify-center">
                            <ImageIcon size={24} className="text-[var(--text-muted)]" />
                          </div>
                        )}
                        {isVid && (
                          <div className="absolute top-1.5 right-1.5 bg-black/60 rounded px-1 py-0.5">
                            <Video size={10} color="white" />
                          </div>
                        )}
                        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent px-1.5 py-1 flex items-center gap-2">
                          <span className="flex items-center gap-0.5 text-white text-[10px] font-semibold">
                            <Eye size={9} />{fmt(post.stats?.views ?? post.watchCount ?? 0)}
                          </span>
                          <span className="flex items-center gap-0.5 text-white text-[10px] font-semibold">
                            <Heart size={9} />{fmt(post.stats?.respects ?? post.totalRespects ?? 0)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {hasMore && (
                  <button
                    onClick={() => fetchPosts(false)}
                    disabled={postsLoading}
                    className="w-full mt-4 py-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-primary)] text-[14px] font-semibold hover:border-[var(--primary)] transition-colors disabled:opacity-50"
                  >
                    {postsLoading ? 'Loading...' : 'Load more'}
                  </button>
                )}
              </>
            )}
          </>
        )}

        {/* Accounts tab */}
        {activeTab === 'accounts' && (
          <div className="flex flex-col gap-3">
            {summaryLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 p-3 bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl animate-pulse">
                  <div className="w-11 h-11 rounded-full bg-[var(--bg-primary)] shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-32 bg-[var(--bg-primary)] rounded" />
                    <div className="h-2 w-20 bg-[var(--bg-primary)] rounded" />
                  </div>
                </div>
              ))
            ) : !summary?.topCreators?.length ? (
              <p className="text-center py-12 text-[var(--text-muted)]">No creators for #{tagStr}</p>
            ) : summary.topCreators.map(c => {
              const isFollowing = followedMap[c.id] !== undefined ? followedMap[c.id] : c.isFollowing;
              const isSelf = String(c.id) === String(currentUser?.id);
              return (
                <div key={c.id} className="flex items-center gap-3 p-3 bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl">
                  <a
                    href={c.username ? `/u/${encodeURIComponent(c.username)}` : `/profile/${c.id}`}
                    onClick={(e) => { e.preventDefault(); navigate(c.username ? `/u/${encodeURIComponent(c.username)}` : `/profile/${c.id}`); }}
                    className="shrink-0"
                  >
                    <DefaultAvatar src={c.avatarUrl} creatorName={c.displayName || c.username} size={44} />
                  </a>
                  <a
                    href={c.username ? `/u/${encodeURIComponent(c.username)}` : `/profile/${c.id}`}
                    onClick={(e) => { e.preventDefault(); navigate(c.username ? `/u/${encodeURIComponent(c.username)}` : `/profile/${c.id}`); }}
                    className="flex-1 min-w-0 cursor-pointer no-underline"
                  >
                    <p className="text-[var(--text-primary)] font-semibold text-[14px] truncate">{c.displayName || c.username}</p>
                    <p className="text-[var(--text-muted)] text-[12px]">@{c.username} · {c.postCount} posts</p>
                  </a>
                  {!isSelf && (
                    <button
                      onClick={() => handleFollow(c.id, isFollowing)}
                      className={`px-4 py-1.5 rounded-full text-[13px] font-bold transition-colors ${
                        isFollowing ? 'bg-[var(--bg-primary)] border border-[var(--border)] text-[var(--text-primary)]' : 'bg-[var(--primary)] text-white hover:bg-[var(--primary-dark)]'
                      }`}
                    >
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Audio tab */}
        {activeTab === 'audio' && (
          <div className="flex flex-col gap-3">
            {summaryLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 p-3 bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl animate-pulse">
                  <div className="w-11 h-11 rounded-xl bg-[var(--bg-primary)] shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-32 bg-[var(--bg-primary)] rounded" />
                    <div className="h-2 w-20 bg-[var(--bg-primary)] rounded" />
                  </div>
                </div>
              ))
            ) : !summary?.topAudio?.length ? (
              <div className="flex flex-col items-center justify-center py-12 gap-2">
                <Music size={40} className="text-[var(--text-muted)]" />
                <p className="text-[var(--text-muted)] text-[14px]">No audio for #{tagStr}</p>
              </div>
            ) : summary.topAudio.map(a => (
              <div key={a.audioId} className="flex items-center gap-3 p-3 bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl">
                <div className="w-11 h-11 rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] flex items-center justify-center shrink-0 overflow-hidden text-[var(--primary)]">
                  {a.thumbnailUrl
                    ? (
                      <SafeImage
                        src={a.thumbnailUrl}
                        alt=""
                        transformWidth={128}
                        loading="lazy"
                        showSkeleton={false}
                        fallback={<Music size={20} />}
                        className="w-full h-full object-cover"
                      />
                    )
                    : <Music size={20} />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[var(--text-primary)] font-semibold text-[14px] truncate">{a.audioName}</p>
                  <p className="text-[var(--text-muted)] text-[12px]">{a.artist || 'Unknown'} · {fmt(a.usageCount)} uses</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Post viewer */}
      {openPostIndex !== null && (
        <ProfileContentViewer
          posts={posts}
          selectedPostId={openPostIndex}
          selectedPostSnapshot={posts.find((p) => String(p.id) === String(openPostIndex)) || null}
          tab="all"
          onClose={() => setOpenPostIndex(null)}
          isOwn={false}
          onNavigate={() => {}}
        />
      )}
    </div>
  );
};

export default HashtagPage;
