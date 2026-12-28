import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Heart, Eye, Sparkles } from 'lucide-react';
import { MediaThumb } from '../common/MediaThumb';
import { getPostThumbSources } from '../../utils/media';

const TopPosts = ({ posts }) => {
  const navigate = useNavigate();

  if (!Array.isArray(posts) || posts.length === 0) {
    return (
      <div
        data-testid="studio-top-posts"
        className="rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-6"
      >
        <h3 className="text-lg font-bold text-[var(--text,var(--text-primary))] mb-2">
          Top Posts
        </h3>
        <p className="text-sm text-[var(--muted,var(--text-muted))]">
          No posts yet. Start creating content to see top performers!
        </p>
      </div>
    );
  }

  const truncateTitle = (text, maxLength = 72) => {
    const clean = String(text || '').trim();
    if (!clean) return 'Untitled post';
    return clean.length <= maxLength ? clean : `${clean.slice(0, maxLength)}...`;
  };

  return (
    <div
      data-testid="studio-top-posts"
      className="rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-5 sm:p-6"
    >
      <h3 className="text-lg sm:text-xl font-bold text-[var(--text,var(--text-primary))] mb-4">
        Top Posts by Respects
      </h3>
      <div className="divide-y divide-[var(--border)]">
        {posts.map((post, index) => {
          const postId = Number.isFinite(Number(post.id ?? post.post_id))
            ? Number(post.id ?? post.post_id)
            : (post.id ?? post.post_id);
          const title = post.title || post.caption;
          const { src: thumbUrl, fallbackSrc: thumbFallback, videoSrc: thumbVideo } = getPostThumbSources(post);
          const views = Number(post.views) || 0;
          const respects = Number(post.respects) || 0;
          const ratio =
            post.ratio !== null && post.ratio !== undefined && Number.isFinite(Number(post.ratio))
              ? `${Number(post.ratio).toFixed(1)}%`
              : '—';

          return (
            <button
              key={postId ?? index}
              type="button"
              onClick={() => {
                if (postId != null) navigate(`/post/${postId}`);
              }}
              className="w-full py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--bg,var(--bg-primary))]/60 rounded-xl px-2 transition-colors min-h-[64px]"
            >
              <span
                className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0"
                style={{
                  background: index < 3 ? 'var(--primary, #FF073A)' : 'var(--bg, var(--bg-primary))',
                  color: index < 3 ? '#FFFFFF' : 'var(--muted, var(--text-muted))',
                  border: index < 3 ? 'none' : '1px solid var(--border)',
                }}
              >
                {index + 1}
              </span>

              <div className="w-12 h-14 rounded-lg overflow-hidden bg-[var(--bg,var(--bg-primary))] border border-[var(--border)] shrink-0">
                <MediaThumb
                  kind="post"
                  src={thumbUrl}
                  fallbackSrc={thumbFallback}
                  videoSrc={thumbVideo}
                  alt={truncateTitle(title, 32)}
                  loading="lazy"
                  className="w-full h-full"
                  style={{ aspectRatio: 'auto' }}
                />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-[var(--text,var(--text-primary))] truncate">
                    {truncateTitle(title)}
                  </p>
                  {post.spotlight && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--primary,#FF073A)]/15 text-[var(--primary,#FF073A)] shrink-0">
                      <Sparkles size={11} />
                      Spotlight
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 mt-1 text-xs text-[var(--muted,var(--text-muted))] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Heart size={12} className="text-[var(--primary,#FF073A)]" />
                    {respects.toLocaleString()}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Eye size={12} />
                    {views.toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="text-right shrink-0">
                <p className="text-sm font-bold text-[var(--text,var(--text-primary))] tabular-nums">
                  {ratio}
                </p>
                <p className="text-[11px] text-[var(--muted,var(--text-muted))]">ratio</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default TopPosts;
