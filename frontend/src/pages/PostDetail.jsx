import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import TextPostCard from '../components/feed/TextPostCard';
import { ShareModal } from '../components/home/ShareModal';
import { UserContext } from '../context/UserContext';
import { normalizePost } from '../utils/normalizePost';
import {
  applyEngagementEventToPosts,
  applyPollEventToPosts,
  dispatchEngagementUpdated,
  getCachedPost,
  overlayCachedPost,
  upsertCachedPost,
  usePostFocusSync,
} from '../utils/engagementSync';
import { API_URL } from '../api';
import NotFoundView from '../components/common/NotFoundView';
import { applySeoHead } from '../utils/seoHead';
import { resolveMediaUrl } from '../utils/mediaUrl';
import { safeJson } from '../utils/safeFetch';
import { useVisibilityRefresh } from '../hooks/useVisibilityRefresh';
import { DEFAULT_OG_IMAGE, SITE_URL, buildCanonical, extractPostIdFromParam } from '../config/seo';

export default function PostDetail() {
  const { id } = useParams();
  const postId = extractPostIdFromParam(id);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, giveRespect, savePost, incrementShare } = useContext(UserContext) || {};
  const replyInputRef = useRef(null);
  const postAbortRef = useRef(null);
  const postSeqRef = useRef(0);
  const commentsAbortRef = useRef(null);
  const commentsSeqRef = useRef(0);

  const [post, setPost] = useState(() => {
    if (!postId) return null;
    const passed = location.state?.post;
    const base = passed && String(passed.id) === String(postId) ? normalizePost(passed) || passed : null;
    const cached = getCachedPost(postId);
    if (base) return overlayCachedPost(base);
    return cached ? normalizePost(cached) || cached : null;
  });
  usePostFocusSync(postId);
  const [loading, setLoading] = useState(Boolean(postId) && !post);
  const [error, setError] = useState(postId ? '' : 'Post not found');

  const [comments, setComments] = useState([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [shareOpen, setShareOpen] = useState(false);

  const loadComments = useCallback(async (targetPostId) => {
    if (!targetPostId) return;
    if (commentsAbortRef.current) commentsAbortRef.current.abort();
    const controller = new AbortController();
    commentsAbortRef.current = controller;
    const seq = ++commentsSeqRef.current;
    try {
      const res = await fetch(`${API_URL}/api/engagement/comments/${encodeURIComponent(targetPostId)}`, {
        signal: controller.signal,
      });
      if (seq !== commentsSeqRef.current || controller.signal.aborted || !res.ok) return;
      const data = await safeJson(res, null);
      if (seq === commentsSeqRef.current && data?.success && Array.isArray(data.comments)) {
        setComments(data.comments);
      }
    } catch {
      // ignore offline comments load failure or aborts
    }
  }, []);

  const loadPost = useCallback(async (targetPostId, { silent = false } = {}) => {
    if (!targetPostId) return;
    if (postAbortRef.current) postAbortRef.current.abort();
    const controller = new AbortController();
    postAbortRef.current = controller;
    const seq = ++postSeqRef.current;
    try {
      const res = await fetch(`${API_URL}/api/posts/${encodeURIComponent(targetPostId)}`, {
        signal: controller.signal,
      });
      if (seq !== postSeqRef.current || controller.signal.aborted) return;
      if (!res.ok) {
        throw new Error('Post not found');
      }
      const data = await safeJson(res, null);
      if (seq !== postSeqRef.current || controller.signal.aborted) return;
      if (data?.success && data.post) {
        const hydrated = upsertCachedPost(normalizePost(data.post) || data.post);
        setPost(hydrated);
        setError('');
      } else if (!silent) {
        setPost((prev) => {
          if (!prev) setError('Post not found');
          return prev;
        });
      }
    } catch (err) {
      if (err?.name === 'AbortError' || seq !== postSeqRef.current) return;
      if (!silent) {
        setPost((prev) => {
          if (!prev) setError(err?.message || 'Could not load post');
          return prev;
        });
      }
    } finally {
      if (seq === postSeqRef.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!postId) {
      setLoading(false);
      setError('Post not found');
      return undefined;
    }
    loadPost(postId, { silent: false });
    loadComments(postId);

    const onEng = (e) => {
      if (String(e.detail?.postId) !== String(postId)) return;
      setPost((prev) => (prev ? applyEngagementEventToPosts([prev], e.detail)[0] : prev));
    };
    const onPoll = (e) => {
      if (String(e.detail?.postId) !== String(postId)) return;
      setPost((prev) => (prev ? applyPollEventToPosts([prev], e.detail)[0] : prev));
    };
    window.addEventListener('engagement_updated', onEng);
    window.addEventListener('poll_updated', onPoll);
    return () => {
      postAbortRef.current?.abort();
      commentsAbortRef.current?.abort();
      window.removeEventListener('engagement_updated', onEng);
      window.removeEventListener('poll_updated', onPoll);
    };
  }, [postId, loadPost, loadComments]);

  useVisibilityRefresh(
    () => {
      loadPost(postId, { silent: true });
      loadComments(postId);
    },
    { enabled: Boolean(postId), staleMs: 30 * 1000 }
  );

  const replyPolicy =
    post?.reply_policy ||
    (post?.privacy?.commentsEnabled === false ? 'no_one' : 'everyone');

  useEffect(() => {
    if (!post) return;
    const baseUrl = (SITE_URL || 'https://drandee.in').replace(/\/+$/, '');
    const creatorName = post.creatorName || post.creator?.displayName || post.creatorUsername || 'Creator';
    const creatorUsername = post.creatorUsername || post.creator?.username || '';
    const rawText = String(post.caption || post.text_body || '').trim();
    const snippet = rawText.length > 70 ? `${rawText.slice(0, 69)}…` : rawText;
    const title = snippet ? `${creatorName} on Drandee — "${snippet}"` : `${creatorName} on Drandee`;
    const description = rawText ? rawText.slice(0, 155) : `Explore post by ${creatorName} on Drandee.`;
    const canonicalPath = location.pathname.startsWith('/v/')
      ? `/v/${encodeURIComponent(String(post.id))}`
      : `/post/${encodeURIComponent(String(post.id))}`;
    const canonicalFull = buildCanonical(canonicalPath, baseUrl);
    const resolvedVideo = resolveMediaUrl(post.videoUrl || post.video_url || post.content?.videoUrl);
    const resolvedThumb =
      resolveMediaUrl(post.thumbnailUrl || post.thumbnail_url || post.content?.thumbnailUrl || post.imageUrl || post.image_url) ||
      DEFAULT_OG_IMAGE;
    const uploadDate = post.created_at ? new Date(post.created_at).toISOString() : undefined;
    const authorUrl = creatorUsername ? buildCanonical(`/u/${encodeURIComponent(creatorUsername)}`, baseUrl) : buildCanonical('/', baseUrl);
    const durSec = Number(post.duration) > 0
      ? Math.round(Number(post.duration))
      : Number(post.duration_ms) > 0
        ? Math.round(Number(post.duration_ms) / 1000)
        : 0;

    const mainSchema = resolvedVideo
      ? {
          '@context': 'https://schema.org',
          '@type': 'VideoObject',
          name: title,
          description,
          thumbnailUrl: resolvedThumb,
          uploadDate,
          contentUrl: resolvedVideo,
          url: canonicalFull,
          embedUrl: buildCanonical(`/v/${encodeURIComponent(String(post.id))}`, baseUrl),
          ...(durSec > 0 ? { duration: `PT${durSec}S` } : {}),
          creator: { '@type': 'Person', name: creatorName, url: authorUrl },
          author: { '@type': 'Person', name: creatorName, url: authorUrl },
        }
      : {
          '@context': 'https://schema.org',
          '@type': post.text_body || post.post_type === 'text' || post.post_type === 'poll' ? 'DiscussionForumPosting' : 'Article',
          headline: title,
          description,
          image: resolvedThumb,
          datePublished: uploadDate,
          url: canonicalFull,
          author: { '@type': 'Person', name: creatorName, url: authorUrl },
        };

    const breadcrumbSchema = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: buildCanonical('/', baseUrl) },
        ...(creatorUsername
          ? [{ '@type': 'ListItem', position: 2, name: creatorName, item: authorUrl }]
          : []),
        {
          '@type': 'ListItem',
          position: creatorUsername ? 3 : 2,
          name: snippet || `Post #${post.id}`,
          item: canonicalFull,
        },
      ],
    };

    applySeoHead({
      title,
      description,
      canonicalPath,
      image: resolvedThumb,
      type: resolvedVideo ? 'video.other' : 'article',
      jsonLd: [mainSchema, breadcrumbSchema],
    });
  }, [post, location.pathname]);
  const repliesDisabled = replyPolicy === 'no_one';

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (repliesDisabled || !replyText.trim() || sendingReply || !post?.id) return;
    setSendingReply(true);
    setReplyError('');
    try {
      const res = await fetch(`${API_URL}/api/engagement/comments/${encodeURIComponent(post.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: replyText.trim() }),
      });
      const data = await safeJson(res, {});
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not post reply');
      }
      const added = data.comment || {
        id: Date.now(),
        text: replyText.trim(),
        user_name: user?.name || user?.username || 'You',
        created_at: new Date().toISOString(),
      };
      setComments((prev) => [...prev, added]);
      const nextCommentCount = Number(
        post?.engagement?.commentCount ?? post?.comments ?? post?.commentCount ?? comments.length
      ) + 1;
      dispatchEngagementUpdated(post.id, { commentCount: nextCommentCount });
      setReplyText('');
    } catch (err) {
      setReplyError(err?.message || 'Could not post reply');
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <main
      className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] pb-24"
      aria-label="Post detail"
    >
      <header className="sticky top-0 z-20 bg-[var(--bg-primary)]/90 backdrop-blur-md border-b border-[var(--border)] px-4 py-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-[var(--border-light)]"
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[17px] font-bold m-0">Post</h1>
      </header>

      <div className="max-w-[600px] mx-auto px-4 pt-4 flex flex-col gap-4">
        {loading && !post && (
          <div className="p-6 text-center text-[var(--text-muted)]" role="status">
            Loading post...
          </div>
        )}

        {error && !post && (
          <NotFoundView
            title="Post not found"
            message="This post does not exist or has been removed."
          />
        )}

        {post && (
          <>
            <TextPostCard
              post={post}
              isDetail
              interactionProps={{
                onRespect: (pid) => giveRespect?.(pid),
                onSave: (pid) => savePost?.(pid),
                onShare: () => setShareOpen(true),
                onComment: () => replyInputRef.current?.focus(),
              }}
              onPollUpdated={(nextPoll) => setPost((p) => (p ? { ...p, poll_data: nextPoll } : p))}
            />

            {/* Replies thread */}
            <section
              className="rounded-[16px] p-4 bg-[var(--bg-elevated,var(--bg-primary))] border border-[var(--border)] flex flex-col gap-3"
              aria-label="Replies"
            >
              <h2 className="text-[15px] font-bold m-0">Replies</h2>

              {repliesDisabled ? (
                <div
                  className="py-4 px-3 rounded-xl bg-[var(--bg-primary)]/50 border border-[var(--border)] text-[14px] text-[var(--text-muted)] font-medium text-center"
                  data-testid="replies-turned-off"
                >
                  Replies are turned off
                </div>
              ) : (
                <form onSubmit={handleSendReply} className="flex gap-2">
                  <input
                    ref={replyInputRef}
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a reply..."
                    aria-label="Write a reply"
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] text-[14px] text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    disabled={sendingReply || !replyText.trim()}
                    className="min-h-[44px] px-4 rounded-xl text-white font-semibold text-[14px] disabled:opacity-40"
                    style={{ backgroundColor: '#FF073A' }}
                  >
                    {sendingReply ? 'Sending' : 'Reply'}
                  </button>
                </form>
              )}

              {replyError && (
                <div role="alert" className="text-[13px] text-[#FF073A] font-medium">
                  {replyError}
                </div>
              )}

              {comments.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)] m-0">No replies yet.</p>
              ) : (
                <div className="flex flex-col gap-2.5" data-testid="post-replies-list">
                  {comments.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-xl bg-[var(--bg-primary)]/40 border border-[var(--border)]"
                    >
                      <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                        {c.user_name || c.username || 'User'}
                      </div>
                      <div className="text-[14px] text-[var(--text-secondary)] mt-0.5">
                        {c.text}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {post && (
        <ShareModal
          isOpen={shareOpen}
          onClose={() => setShareOpen(false)}
          postId={post.id}
          post={post}
          onShareComplete={() => incrementShare?.(post.id)}
        />
      )}
    </main>
  );
}
