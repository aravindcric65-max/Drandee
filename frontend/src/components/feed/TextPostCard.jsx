import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ExternalLink, MoreHorizontal } from 'lucide-react';
import DefaultAvatar from '../DefaultAvatar';
import { PostActions } from '../home/PostActions';
import PollBlock from './PollBlock';
import { UserContext } from '../../context/UserContext';
import { useRelativeTime } from '../../hooks/useRelativeTime';
import { renderMarkdownLiteBody } from '../../utils/textFormat';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import {
  applyEngagementEventToPosts,
  applyPollEventToPosts,
  overlayCachedPost,
} from '../../utils/engagementSync';

const TRUNCATE_CHARS = 280;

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
  post: initialPost,
  interactionProps = {},
  isDetail = false,
  onPollUpdated,
}) {
  const navigate = useNavigate();
  const { user: currentUser } = useContext(UserContext) || {};
  const [expanded, setExpanded] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const touchStartXRef = useRef(null);
  const [syncedPost, setSyncedPost] = useState(() => overlayCachedPost(initialPost));

  useEffect(() => {
    setSyncedPost(overlayCachedPost(initialPost));
  }, [initialPost]);

  useEffect(() => {
    setSlideIndex(0);
  }, [initialPost?.id]);

  useEffect(() => {
    const pid = initialPost?.id;
    if (!pid) return undefined;
    const onEng = (e) => {
      if (String(e.detail?.postId) !== String(pid)) return;
      setSyncedPost((prev) => (prev ? applyEngagementEventToPosts([prev], e.detail)[0] : prev));
    };
    const onPoll = (e) => {
      if (String(e.detail?.postId) !== String(pid)) return;
      setSyncedPost((prev) => (prev ? applyPollEventToPosts([prev], e.detail)[0] : prev));
    };
    window.addEventListener('engagement_updated', onEng);
    window.addEventListener('poll_updated', onPoll);
    return () => {
      window.removeEventListener('engagement_updated', onEng);
      window.removeEventListener('poll_updated', onPoll);
    };
  }, [initialPost?.id]);

  const post = syncedPost || initialPost;
  const postTypeRaw = String(post?.post_type || post?.postType || post?.content_type || post?.type || '').toLowerCase();
  const isTextOrPoll = postTypeRaw === 'text' || postTypeRaw === 'poll' || Boolean(post?.text_body);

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
    const raw = post?.images || post?.content?.images || (post?.imageUrl || post?.image_url ? [post.imageUrl || post.image_url] : []);
    if (!Array.isArray(raw)) return [];
    const limit = isDetail ? 10 : 4;
    return raw
      .map((item) => resolveMediaUrl(typeof item === 'string' ? item : item?.url || item?.imageUrl))
      .filter(Boolean)
      .slice(0, limit);
  }, [post?.images, post?.content?.images, post?.imageUrl, post?.image_url, isDetail]);

  const videoUrl = useMemo(
    () => resolveMediaUrl(post?.videoUrl || post?.video_url || post?.content?.videoUrl),
    [post?.videoUrl, post?.video_url, post?.content?.videoUrl]
  );

  const linkPreview = post?.link_preview || post?.linkPreview || null;

  const handleOpenDetail = () => {
    if (isDetail) return;
    if (interactionProps?.onOpenPost) {
      interactionProps.onOpenPost(post);
      return;
    }
    navigate(`/post/${post.id}`, { state: { post } });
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
      aria-label={`${isTextOrPoll ? 'Text post' : 'Post'} by ${creatorName}`}
    >
      {/* Signature Drandee 3px vertical #FF073A accent bar on LEFT edge — text/poll posts only */}
      {isTextOrPoll && (
        <span
          aria-hidden="true"
          data-testid="text-post-accent-bar"
          className="absolute left-0 top-0 bottom-0"
          style={{ width: 3, backgroundColor: '#FF073A' }}
        />
      )}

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
          <ul className="flex flex-wrap gap-1.5 list-none m-0 p-0" aria-label="Post hashtags">
            {tags.map((tag) => (
              <li key={tag}>
                <button
                  type="button"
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
                </button>{' '}
              </li>
            ))}
          </ul>
        )}

        {/* Poll UI: neutral grey progress fill (300ms anim), winning/selected option in #FF073A text */}
        <PollBlock
          post={post}
          onPollUpdated={(nextPoll) => {
            setSyncedPost((prev) => (prev ? { ...prev, poll_data: nextPoll } : prev));
            onPollUpdated?.(nextPoll);
          }}
        />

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

        {/* Media: Swipeable detail carousel with dots for photo/carousel posts on /post/:id, grid on feed */}
        {attachedImages.length > 0 && isDetail && (
          <div
            className="relative w-full rounded-[12px] overflow-hidden border border-[var(--border)] bg-[#080808]"
            data-testid="post-detail-media-carousel"
            onTouchStart={(e) => {
              touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const startX = touchStartXRef.current;
              const endX = e.changedTouches?.[0]?.clientX ?? null;
              touchStartXRef.current = null;
              if (startX === null || endX === null) return;
              const diff = startX - endX;
              if (Math.abs(diff) < 36) return;
              if (diff > 0 && slideIndex < attachedImages.length - 1) {
                setSlideIndex((s) => s + 1);
              } else if (diff < 0 && slideIndex > 0) {
                setSlideIndex((s) => s - 1);
              }
            }}
          >
            <div
              className="flex transition-transform duration-300 ease-out"
              style={{ transform: `translateX(-${slideIndex * 100}%)` }}
            >
              {attachedImages.map((src, idx) => (
                <div
                  key={`${src}-${idx}`}
                  className="w-full flex-shrink-0 flex items-center justify-center bg-[#080808]"
                  style={{ minHeight: '220px', maxHeight: '72vh' }}
                >
                  <img
                    src={src}
                    alt={`Post media ${idx + 1}`}
                    className="w-full max-h-[72vh] object-contain block"
                    decoding="async"
                  />
                </div>
              ))}
            </div>
            {attachedImages.length > 1 && (
              <>
                <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/70 text-white text-[12px] font-semibold tabular-nums">
                  {slideIndex + 1} / {attachedImages.length}
                </span>
                {slideIndex > 0 && (
                  <button
                    type="button"
                    aria-label="Previous image"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSlideIndex((s) => Math.max(0, s - 1));
                    }}
                    className="absolute left-2 top-1/2 -translate-y-1/2 w-[44px] h-[44px] rounded-full bg-black/60 text-white flex items-center justify-center"
                  >
                    <ChevronLeft size={20} />
                  </button>
                )}
                {slideIndex < attachedImages.length - 1 && (
                  <button
                    type="button"
                    aria-label="Next image"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSlideIndex((s) => Math.min(attachedImages.length - 1, s + 1));
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-[44px] h-[44px] rounded-full bg-black/60 text-white flex items-center justify-center"
                  >
                    <ChevronRight size={20} />
                  </button>
                )}
                <div className="flex items-center justify-center gap-1.5 py-2.5 bg-[#080808]" data-testid="carousel-dots">
                  {attachedImages.map((_, idx) => (
                    <button
                      key={`dot-${idx}`}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSlideIndex(idx);
                      }}
                      className="rounded-full transition-all"
                      style={{
                        width: slideIndex === idx ? '16px' : '6px',
                        height: '6px',
                        backgroundColor: slideIndex === idx ? '#FF073A' : 'rgba(255,255,255,0.35)',
                      }}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Images Grid: 1 -> full, 2 -> 2-col, 3-4 -> 2x2 grid, 12px radius */}
        {attachedImages.length > 0 && !isDetail && (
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
