import React, { useContext, useMemo } from 'react';
import { VideoPost } from './VideoPost';
import { PhotoPost } from './PhotoPost';
import { CarouselPost } from './CarouselPost';
import { TextPost } from './TextPost';
import { DiscussionPost } from './DiscussionPost';
import { TrendingTopics } from './TrendingTopics';
import { RecommendedCreators } from './RecommendedCreators';
import { ContinueWatching } from './ContinueWatching';
import { LocalCreatorDiscovery } from './LocalCreatorDiscovery';
import { determineContentType } from '../../utils/contentType';
import { UserContext } from '../../context/UserContext';

const FeedItemInner = ({ post, isActive, index, mode, onRespect, onComment, onShare, onSave, onFollow, onMore, onRetryPublish, interactionProps: externalProps }) => {
  const { user } = useContext(UserContext) || {};
  const isOwner = Boolean(
    user?.id &&
    (post?.creatorId ?? post?.user_id ?? post?.creator?.id) &&
    String(user.id) === String(post.creatorId ?? post.user_id ?? post.creator?.id)
  );
  const postStatus = String(post?.status || 'ready').toLowerCase();
  const interactionProps = useMemo(() => ({
    onRespect,
    onComment,
    onShare,
    onSave,
    onFollow,
    onMore,
    userInteraction: {
      ...(post.userInteraction || {}),
      // Normalize active state from API field variants
      hasRespected: post.userInteraction?.hasRespected || post.hasRespected || post.has_respected || false,
      hasSaved: post.userInteraction?.hasSaved || post.hasSaved || post.has_saved || false,
    },
    stats: {
      ...(post.stats || {}),
      // Ensure all count fields are present with correct names
      respects: post.stats?.respects ?? post.totalRespects ?? 0,
      comments: post.stats?.comments ?? post.comments ?? 0,
      shares: post.stats?.shares ?? post.shares ?? 0,
      saves: post.stats?.saves ?? post.saves ?? 0,
      views: post.stats?.views ?? post.watchCount ?? 0,
    },
    ...externalProps
  }), [onRespect, onComment, onShare, onSave, onFollow, onMore, post.userInteraction, post.hasRespected, post.has_respected, post.hasSaved, post.has_saved, post.stats, post.totalRespects, post.comments, post.shares, post.saves, post.watchCount, externalProps]);

  const postType = post.type;

  // Algorithmic modules — preserve existing type field
  if (postType === 'module_local_creators') return <LocalCreatorDiscovery mode={mode} />;
  if (postType === 'module_trending') return <TrendingTopics mode={mode} />;
  if (postType === 'module_recommended_creators') return <RecommendedCreators mode={mode} />;
  if (postType === 'module_continue_watching') return <ContinueWatching />;
  if (postType === 'discussion') {
    return <DiscussionPost post={post} index={index} interactionProps={interactionProps} />;
  }

  const contentType = determineContentType(post);

  let innerCard;
  switch (contentType) {
    case 'video':
      innerCard = <VideoPost post={post} isActive={isActive} index={index} interactionProps={interactionProps} mode={mode} />;
      break;
    case 'carousel':
      innerCard = <CarouselPost post={post} isActive={isActive} index={index} interactionProps={interactionProps} mode={mode} />;
      break;
    case 'text':
      innerCard = <TextPost post={post} isActive={isActive} index={index} interactionProps={interactionProps} mode={mode} />;
      break;
    case 'image':
    default:
      innerCard = <PhotoPost post={post} isActive={isActive} index={index} interactionProps={interactionProps} mode={mode} />;
      break;
  }

  return (
    <div className="relative">
      {postStatus === 'processing' && (
        <div
          className="mx-3 mt-2 mb-1 inline-flex items-center gap-1.5 rounded-full bg-[#1C1C22] border border-white/10 px-3 py-1 text-[11px] font-semibold text-[#9CA3AF]"
          data-testid={`post-processing-badge-${post.id}`}
          role="status"
        >
          Processing…
        </div>
      )}
      {postStatus === 'failed' && isOwner && (
        <div
          className="mx-3 mt-2 mb-1 flex items-center justify-between gap-2 rounded-xl bg-[#FF073A]/10 border border-[#FF073A]/40 px-3 py-1.5 text-[12px] font-semibold text-[#FF073A]"
          data-testid={`post-failed-badge-${post.id}`}
          role="alert"
        >
          <span>Failed</span>
          {typeof onRetryPublish === 'function' && (
            <button
              type="button"
              onClick={() => onRetryPublish(post.id)}
              className="rounded-lg bg-[#FF073A] px-2.5 py-1 text-[11px] font-bold text-white"
            >
              Retry
            </button>
          )}
        </div>
      )}
      {innerCard}
    </div>
  );
};

export const FeedItem = React.memo(FeedItemInner, (prev, next) => (
  prev.post?.id === next.post?.id &&
  prev.post?.type === next.post?.type &&
  prev.post?.status === next.post?.status &&
  prev.post?.totalRespects === next.post?.totalRespects &&
  prev.post?.comments === next.post?.comments &&
  prev.post?.shares === next.post?.shares &&
  prev.post?.saves === next.post?.saves &&
  prev.post?.hasRespected === next.post?.hasRespected &&
  prev.post?.has_respected === next.post?.has_respected &&
  prev.post?.hasSaved === next.post?.hasSaved &&
  prev.post?.has_saved === next.post?.has_saved &&
  prev.post?.isFollowingCreator === next.post?.isFollowingCreator &&
  prev.post?.poll_data === next.post?.poll_data &&
  prev.post?.caption === next.post?.caption &&
  prev.isActive === next.isActive &&
  prev.index === next.index &&
  prev.mode === next.mode &&
  prev.interactionProps === next.interactionProps
));

export default FeedItem;