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

export default function PostDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, giveRespect, savePost, incrementShare } = useContext(UserContext) || {};
  const replyInputRef = useRef(null);

  const [post, setPost] = useState(() => {
    const passed = location.state?.post;
    const base = passed && String(passed.id) === String(id) ? normalizePost(passed) || passed : null;
    const cached = getCachedPost(id);
    if (base) return overlayCachedPost(base);
    return cached ? normalizePost(cached) || cached : null;
  });
  usePostFocusSync(id);
  const [loading, setLoading] = useState(!post);
  const [error, setError] = useState('');

  const [comments, setComments] = useState([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [shareOpen, setShareOpen] = useState(false);

  const loadComments = useCallback(async (postId) => {
    try {
      const res = await fetch(`${API_URL}/api/engagement/comments/${encodeURIComponent(postId)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.comments)) {
        setComments(data.comments);
      }
    } catch {
      // ignore offline comments load failure
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadPost() {
      try {
        const res = await fetch(`${API_URL}/api/posts/${encodeURIComponent(id)}`);
        if (!res.ok) {
          throw new Error('Post not found');
        }
        const data = await res.json();
        if (!cancelled && data?.success && data.post) {
          const hydrated = upsertCachedPost(normalizePost(data.post) || data.post);
          setPost(hydrated);
          setError('');
        }
      } catch (err) {
        if (!cancelled && !post) {
          setError(err?.message || 'Could not load post');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadPost();
    loadComments(id);

    const onEng = (e) => {
      if (String(e.detail?.postId) !== String(id)) return;
      setPost((prev) => (prev ? applyEngagementEventToPosts([prev], e.detail)[0] : prev));
    };
    const onPoll = (e) => {
      if (String(e.detail?.postId) !== String(id)) return;
      setPost((prev) => (prev ? applyPollEventToPosts([prev], e.detail)[0] : prev));
    };
    window.addEventListener('engagement_updated', onEng);
    window.addEventListener('poll_updated', onPoll);
    return () => {
      cancelled = true;
      window.removeEventListener('engagement_updated', onEng);
      window.removeEventListener('poll_updated', onPoll);
    };
  }, [id, loadComments]); // eslint-disable-line react-hooks/exhaustive-deps

  const replyPolicy =
    post?.reply_policy ||
    (post?.privacy?.commentsEnabled === false ? 'no_one' : 'everyone');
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
      const data = await res.json();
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
          <div className="p-6 text-center text-[#FF073A]" role="alert">
            {error}
          </div>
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
