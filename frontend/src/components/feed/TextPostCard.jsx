import React, { useContext, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, MoreHorizontal } from 'lucide-react';
import DefaultAvatar from '../DefaultAvatar';
import { PostActions } from '../home/PostActions';
import { UserContext } from '../../context/UserContext';
import { useRelativeTime } from '../../hooks/useRelativeTime';
import { renderMarkdownLiteBody } from '../../utils/textFormat';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { API_URL } from '../../api';

const TRUNCATE_CHARS = 280;

function formatPollTimeRemaining(expiresAt) {
  if (!expiresAt) return 'Poll active';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Final results';
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days >= 1) return `${days} ${days === 1 ? 'day' : 'days'} left`;
  const hours = Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000)));
  return `${hours} ${hours === 1 ? 'hour' : 'hours'} left`;
}

function resolvePostText(post) {
  if (!post) return '';
  const candidates = [
    post.text_body,
    post.textBody,
    post.content?.text,
    post.text,
    post.content?.caption,
    post.caption,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c;
  }
  return '';
}

export function TextPostCard({
  post,
  interactionProps = {},
  isDetail = false,
  onPollUpdated,
}) {
  const navigate = useNavigate();
  const { user: currentUser } = useContext(UserContext) || {};
  const [expanded, setExpanded] = useState(false);
  const [pollState, setPollState] = useState(() => post?.poll_data || post?.pollData || null);
  const [voting, setVoting] = useState(false);

  const creator = post?.creator || {};
  const resolvedCreatorId = creator.id ?? post?.creatorId ?? post?.user_id ?? post?.creator_id ?? null;
  const isSelfAuthor = Boolean(
    currentUser?.id && resolvedCreatorId && String(currentUser.id) === String(resolvedCreatorId)
  );
  const creatorName =
    creator.displayName ||
    post?.creatorName ||
    creator.username ||
    post?.creatorUsername ||
    (isSelfAuthor ? currentUser?.name || currentUser?.username : '') ||
    'Creator';
  const creatorHandle =
    creator.username ||
    post?.creatorUsername ||
    (isSelfAuthor ? currentUser?.username : '') ||
    String(creatorName || 'creator').toLowerCase().replace(/[^a-z0-9_]+/g, '') ||
    'creator';
  const creatorAvatarSrc =
    creator.avatarUrl ||
    post?.creatorAvatarUrl ||
    (isSelfAuthor ? currentUser?.profile_pic || currentUser?.avatarUrl : null);
  const relativeTime = useRelativeTime(post?.created_at || post?.createdAt);

  const fullText = useMemo(() => resolvePostText(post), [post]);
  const isTruncatable = !isDetail && fullText.length > TRUNCATE_CHARS;
  const visibleText = isTruncatable && !expanded ? `${fullText.slice(0, TRUNCATE_CHARS)}…` : fullText;

  const tags = useMemo(() => {
    const raw = post?.tags || post?.hashtags || [];
    if (!Array.isArray(raw)) return [];
    return Array.from(
      new Set(raw.map((t) => String(t || '').replace(/^#+/, '').trim()).filter(Boolean))
    );
  }, [post?.tags, post?.hashtags]);

  const attachedImages = useMemo(() => {
    const raw = post?.images || post?.content?.images || (post?.imageUrl ? [post.imageUrl] : []);
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => resolveMediaUrl(typeof item === 'string' ? item : item?.url || item?.imageUrl))
      .filter(Boolean)
      .slice(0, 4);
  }, [post?.images, post?.content?.images, post?.imageUrl]);

  const videoUrl = useMemo(
    () => resolveMediaUrl(post?.videoUrl || post?.video_url || post?.content?.videoUrl),
    [post?.videoUrl, post?.video_url, post?.content?.videoUrl]
  );

  const linkPreview = post?.link_preview || post?.linkPreview || null;
  const poll = pollState || post?.poll_data || post?.pollData || null;

  const totalVotes = useMemo(() => {
    if (!poll || !Array.isArray(poll.options)) return 0;
    if (Number.isFinite(Number(poll.totalVotes))) return Number(poll.totalVotes);
    return poll.options.reduce((sum, opt) => sum + Number(opt?.votes || 0), 0);
  }, [poll]);

  const maxVotes = useMemo(() => {
    if (!poll || !Array.isArray(poll.options)) return 0;
    return poll.options.reduce((max, opt) => Math.max(max, Number(opt?.votes || 0)), 0);
  }, [poll]);

  const handleOpenDetail = () => {
    if (isDetail) return;
    if (interactionProps?.onOpenPost) {
      interactionProps.onOpenPost(post);
      return;
    }
    navigate(`/post/${post.id}`, { state: { post } });
  };

  const handleVote = async (optionIndex, e) => {
    e.stopPropagation();
    if (!poll || voting) return;
    const expiresAt = post?.poll_expires_at || poll.expiresAt;
    if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) return;
    if (poll.userVote !== null && poll.userVote !== undefined) return;

    setVoting(true);
    try {
      const res = await fetch(`${API_URL}/api/posts/${post.id}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optionIndex }),
      });
      const data = await res.json();
      if (res.ok && data?.poll_data) {
        setPollState(data.poll_data);
        onPollUpdated?.(data.poll_data);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setVoting(false);
    }
  };

  const imageGridClass =
    attachedImages.length === 1
      ? 'grid-cols-1'
      : 'grid-cols-2';

  return (
    <article
      className="relative w-full rounded-[16px] p-4 bg-[var(--bg-elevated,var(--bg-primary))] border border-[var(--border)] overflow-hidden transition-colors"
      style={{ cursor: isDetail ? 'default' : 'pointer' }}
      onClick={handleOpenDetail}
      data-testid={`text-post-card-${post.id}`}
      aria-label={`Text post by ${creatorName}`}
    >
      {/* Signature Drandee 3px vertical #FF073A accent bar on LEFT edge — never on video cards */}
      <span
        aria-hidden="true"
        data-testid="text-post-accent-bar"
        className="absolute left-0 top-0 bottom-0"
        style={{ width: 3, backgroundColor: '#FF073A' }}
      />

      <div className="pl-2 flex flex-col gap-3">
        {/* Header: 28px avatar + display name + @handle + "· 2h" + small "Aa" glyph in 40% grey */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (creator.username) navigate(`/u/${creator.username}`);
              else if (creator.id) navigate(`/profile/${creator.id}`);
            }}
            className="flex items-center gap-2 min-w-0 bg-transparent border-none p-0 text-left cursor-pointer min-h-[44px]"
            aria-label={`View profile of ${creatorName}`}
          >
            <DefaultAvatar
              size={28}
              src={resolveMediaUrl(creatorAvatarSrc)}
              creatorId={resolvedCreatorId}
              creatorName={creatorName}
              fallbackBg="rgba(255, 7, 58, 0.15)"
              fallbackColor="#FF073A"
              className="flex-shrink-0"
            />
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span className="font-semibold text-[14px] text-[var(--text-primary)] truncate max-w-[140px]">
                {creatorName}
              </span>
              <span className="text-[13px] text-[var(--text-muted)] truncate max-w-[120px]">
                @{creatorHandle}
              </span>
              {relativeTime && (
                <span className="text-[13px] text-[var(--text-muted)] whitespace-nowrap">
                  · {relativeTime}
                </span>
              )}
              <span
                aria-label="Text post indicator"
                className="text-[12px] font-bold tracking-tight"
                style={{ color: 'rgba(156, 163, 175, 0.4)' }}
              >
                Aa
              </span>
            </div>
          </button>

          {interactionProps?.onMore && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                interactionProps.onMore(post.id, creator.id);
              }}
              aria-label="More options"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--border-light)]"
            >
              <MoreHorizontal size={18} />
            </button>
          )}
        </div>

        {/* Body: 17px, line-height 1.65, 5 markdown-lite rules */}
        {visibleText && (
          <div
            className="text-[17px] text-[var(--text-primary)] space-y-1.5 break-words"
            style={{ lineHeight: 1.65 }}
            data-testid="text-post-body"
          >
            {renderMarkdownLiteBody(visibleText, {
              onTagClick: (tag) => navigate(`/tag/${tag}`),
            })}
            {isTruncatable && !expanded && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded(true);
                }}
                className="mt-1 inline-block text-[14px] font-semibold bg-transparent border-none p-0 cursor-pointer"
                style={{ color: '#FF073A' }}
              >
                See more
              </button>
            )}
          </div>
        )}

        {/* Hashtag chips in #FF073A at bottom of body */}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="list" aria-label="Post hashtags">
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                role="listitem"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/tag/${tag}`);
                }}
                className="px-2.5 py-1 rounded-full text-[12px] font-semibold border cursor-pointer"
                style={{
                  color: '#FF073A',
                  borderColor: 'rgba(255, 7, 58, 0.35)',
                  backgroundColor: 'rgba(255, 7, 58, 0.08)',
                }}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}

        {/* Poll UI: neutral grey progress fill (300ms anim), winning option in #FF073A text */}
        {poll && Array.isArray(poll.options) && poll.options.length >= 2 && (
          <div
            className="flex flex-col gap-2 pt-1"
            onClick={(e) => e.stopPropagation()}
            data-testid="text-post-poll"
          >
            {poll.options.map((opt, idx) => {
              const votes = Number(opt?.votes || 0);
              const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
              const isWinner = maxVotes > 0 && votes === maxVotes;
              const hasVoted = poll.userVote !== null && poll.userVote !== undefined;
              const isUserChoice = Number(poll.userVote) === idx;
              return (
                <button
                  key={`${idx}-${opt.text || idx}`}
                  type="button"
                  disabled={voting || hasVoted}
                  onClick={(e) => handleVote(idx, e)}
                  className="relative w-full min-h-[44px] rounded-[10px] border border-[var(--border)] bg-[var(--bg-primary)]/40 overflow-hidden px-3 py-2 flex items-center justify-between text-left"
                  aria-label={`Vote for ${opt.text || opt.label}`}
                >
                  {/* Neutral grey fill — NEVER #FF073A */}
                  <span
                    aria-hidden="true"
                    data-testid={`poll-bar-${idx}`}
                    className="absolute left-0 top-0 bottom-0"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: 'rgba(156, 163, 175, 0.28)',
                      transition: 'width 300ms ease-out',
                    }}
                  />
                  <span
                    className="relative z-10 text-[14px] font-semibold"
                    style={{ color: isWinner ? '#FF073A' : 'var(--text-primary)' }}
                  >
                    {opt.text || opt.label} {isUserChoice ? '✓' : ''}
                  </span>
                  <span className="relative z-10 text-[13px] font-semibold tabular-nums text-[var(--text-muted)]">
                    {pct}%
                  </span>
                </button>
              );
            })}
            <div className="text-[12px] text-[var(--text-muted)] font-medium">
              {totalVotes.toLocaleString()} {totalVotes === 1 ? 'vote' : 'votes'} ·{' '}
              {formatPollTimeRemaining(post?.poll_expires_at || poll.expiresAt)}
            </div>
          </div>
        )}

        {/* Link Preview: 16:9 image + 40px footer with domain + title */}
        {linkPreview && (
          <a
            href={linkPreview.url || '#'}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="block rounded-[12px] overflow-hidden border border-[var(--border)] bg-[var(--bg-primary)]/40 no-underline"
            data-testid="text-post-link-preview"
          >
            {linkPreview.image && (
              <div className="w-full aspect-video bg-black overflow-hidden">
                <img
                  src={linkPreview.image}
                  alt={linkPreview.title || 'Link preview'}
                  className="w-full h-full object-cover block"
                />
              </div>
            )}
            <div className="h-[40px] px-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] truncate max-w-[100px]">
                  {linkPreview.site || 'Link'}
                </span>
                <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                  {linkPreview.title}
                </span>
              </div>
              <ExternalLink size={14} className="text-[var(--text-muted)] flex-shrink-0" />
            </div>
          </a>
        )}

        {/* Images Grid: 1 -> full, 2 -> 2-col, 3-4 -> 2x2 grid, 12px radius */}
        {attachedImages.length > 0 && (
          <div className={`grid ${imageGridClass} gap-2`} data-testid="text-post-images">
            {attachedImages.map((src, idx) => (
              <div
                key={`${src}-${idx}`}
                className="rounded-[12px] overflow-hidden border border-[var(--border)] bg-black"
                style={{ aspectRatio: attachedImages.length === 1 ? '16 / 10' : '1 / 1' }}
              >
                <img
                  src={src}
                  alt={`Attachment ${idx + 1}`}
                  className="w-full h-full object-cover block"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            ))}
          </div>
        )}

        {/* Attached video */}
        {videoUrl && (
          <div
            className="rounded-[12px] overflow-hidden border border-[var(--border)] bg-black"
            onClick={(e) => e.stopPropagation()}
          >
            <video
              src={videoUrl}
              poster={resolveMediaUrl(post?.thumbnailUrl || post?.thumbnail_url) || undefined}
              controls
              playsInline
              preload="metadata"
              className="w-full max-h-[360px] object-contain block"
            />
          </div>
        )}

        {/* Actions row: exact same PostActions component & order as video cards */}
        <div onClick={(e) => e.stopPropagation()}>
          <PostActions
            post={post}
            onViews={interactionProps?.onViewsClick}
            {...interactionProps}
          />
        </div>
      </div>
    </article>
  );
}

export default TextPostCard;
