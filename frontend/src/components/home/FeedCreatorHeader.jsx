import React, { useState, useContext, useCallback, useMemo, useEffect, useRef } from 'react';
import { useRelativeTime } from '../../hooks/useRelativeTime';
import { MoreHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { UserContext } from '../../context/UserContext';
import DefaultAvatar from '../DefaultAvatar';
import { motion } from 'framer-motion';
import { resolveMediaUrl } from '../../utils/mediaUrl';

export const FeedCreatorHeader = ({ post, onFollow, onMore }) => {
  const navigate = useNavigate();
  const { creator, metadata } = post || {};
  
  const { followUser, unfollowUser, user } = useContext(UserContext) || {};
  
  const propIsFollowing =
    typeof post?.is_following === 'boolean'
      ? post.is_following
      : typeof post?.isFollowing === 'boolean'
        ? post.isFollowing
        : typeof creator?.isFollowing === 'boolean'
          ? creator.isFollowing
          : null;

  const contextIsFollowing = useMemo(() => {
    if (creator?.id == null) return false;
    const targetKey = String(creator.id);
    return (user?.following || []).some((id) => String(id) === targetKey);
  }, [user?.following, creator?.id]);

  const [localFollowing, setLocalFollowing] = useState(null);
  const [isFollowingPending, setIsFollowingPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const errorTimerRef = useRef(null);

  useEffect(() => {
    setLocalFollowing(null);
  }, [post?.id, creator?.id, propIsFollowing]);

  useEffect(() => () => {
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
  }, []);

  const isFollowing = localFollowing !== null
    ? localFollowing
    : (propIsFollowing !== null ? propIsFollowing : contextIsFollowing);

  const isOwnPost = user?.id != null && creator?.id != null && String(user.id) === String(creator.id);

  const showError = useCallback((msg) => {
    setErrorMessage(msg);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setErrorMessage(''), 3000);
  }, []);

  const handleToggleFollow = useCallback(async (e) => {
    e?.stopPropagation();

    if (isFollowingPending || creator?.id == null) return;

    const prevFollowing = isFollowing;
    setIsFollowingPending(true);
    setErrorMessage('');
    setLocalFollowing(!prevFollowing);

    try {
      const result = prevFollowing
        ? (unfollowUser ? await unfollowUser(creator.id) : { success: true })
        : (followUser ? await followUser(creator.id) : { success: true });

      if (result && (result.success === false || result.requestPending === true)) {
        setLocalFollowing(prevFollowing);
        showError(
          result.requestPending
            ? 'Follow request pending'
            : (result.error || 'Could not update follow')
        );
        return;
      }

      if (!prevFollowing && onFollow) {
        onFollow(creator.id);
      }
    } catch (err) {
      console.error('Follow error:', err);
      setLocalFollowing(prevFollowing);
      showError('Could not update follow');
    } finally {
      setIsFollowingPending(false);
    }
  }, [isFollowing, isFollowingPending, creator?.id, onFollow, followUser, unfollowUser, showError]);

  const handleNavigateToProfile = useCallback(() => {
    if (creator?.username) {
      navigate(`/u/${creator.username}`);
    } else if (creator?.id) {
      navigate(`/profile/${creator.id}`);
    }
  }, [navigate, creator?.id, creator?.username]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleNavigateToProfile();
    }
  }, [handleNavigateToProfile]);

  const creatorName = useMemo(() => {
    return creator?.displayName || creator?.username || 'User';
  }, [creator]);

  const creatorUsername = useMemo(() => {
    return creator?.username || 'user';
  }, [creator]);



  const isVerified = creator?.isVerified === true;
  const isLocal = metadata?.context === 'local';
  const isForYou = metadata?.context === 'for_you';

  const relativeTime = useRelativeTime(post?.created_at || post?.createdAt);

  return (
    <div 
      className="w-full py-2.5 sm:py-3 flex items-start justify-between gap-2 z-10 relative px-1"
      role="banner"
      aria-label={`Post by ${creatorName}`}
    >
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        <div
          className="flex items-center gap-2.5 sm:gap-3 cursor-pointer group min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/60"
          onClick={handleNavigateToProfile}
          onKeyDown={handleKeyDown}
          role="button"
          tabIndex={0}
          aria-label={`View profile of ${creatorName}`}
        >
          {/* Avatar */}
          <DefaultAvatar
            size={44}
            src={resolveMediaUrl(creator?.avatarUrl || creator?.profile_pic)}
            creatorId={creator?.id}
            creatorName={creatorName}
            className="flex-shrink-0 group-hover:ring-2 group-hover:ring-[var(--primary)]/50 transition-all duration-[150ms]"
          />

          {/* Name & Username */}
          <div className="flex flex-col justify-center min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[var(--text-primary)] font-semibold text-[length:var(--text-body)] leading-tight tracking-[-0.01em] truncate max-w-[140px] sm:max-w-[240px]">
                {creatorName}
              </span>
              {isVerified && (
                <span className="text-[var(--primary)] mt-0.5 flex-shrink-0" aria-label="Verified">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 sm:w-4 sm:h-4">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                  </svg>
                </span>
              )}
            </div>
            <div className="text-[var(--text-muted)] text-[length:var(--text-caption)] font-medium mt-0.5 truncate">
              @{creatorUsername} {relativeTime ? `· ${relativeTime}` : ''}
            </div>
          </div>
        </div>

        {/* Follow Button next to creator info */}
        {!isOwnPost && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={handleToggleFollow}
            disabled={isFollowingPending}
            className="group/follow relative flex-shrink-0 ml-1 inline-flex items-center justify-center min-h-[44px] min-w-[44px] -my-2 py-2 focus-visible:outline-none disabled:cursor-not-allowed"
            aria-pressed={isFollowing}
            aria-label={isFollowing ? `Unfollow ${creatorName}` : `Follow ${creatorName}`}
          >
            <span
              className={`px-3 py-1 min-h-[28px] inline-flex items-center justify-center rounded-full text-[11px] font-bold transition-colors duration-[150ms] group-focus-visible/follow:ring-2 group-focus-visible/follow:ring-[#FF073A]/40 ${
                isFollowing
                  ? 'bg-[#1C1C22] text-[#9CA3AF] border border-[#2E2E38] group-hover/follow:bg-[#121215] group-active/follow:bg-[#121215]'
                  : 'bg-[#FF073A] text-white border border-transparent group-hover/follow:bg-[#991B1B] group-active/follow:bg-[#991B1B]'
              } ${isFollowingPending ? 'opacity-70' : ''}`}
            >
              {isFollowingPending ? '...' : isFollowing ? 'Following' : 'Follow'}
            </span>
          </motion.button>
        )}
      </div>

      {/* Right Side Actions */}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
        {/* Context Badges */}
        {isLocal && (
          <div 
            className="flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)]"
            aria-label="Local creator"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
            <span className="text-[length:var(--text-caption)] font-medium text-[var(--text-secondary)]">Local</span>
          </div>
        )}
        {isForYou && (
          <div 
            className="bg-[var(--primary)]/15 text-[var(--primary)] text-[length:var(--text-caption)] font-semibold px-2 py-1 rounded-md hidden xs:block"
            aria-label="For you content"
          >
            For You
          </div>
        )}
        
        {/* Error Message */}
        {errorMessage && (
          <span className="text-[#FF073A] text-[10px] sm:text-[11px] font-medium mr-1" role="alert">
            {errorMessage}
          </span>
        )}
        
        {/* More Menu Button */}
        <button 
          onClick={(e) => {
            e.stopPropagation();
            onMore?.(post.id, post.creator?.id);
          }}
          className="p-1.5 sm:p-2 min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--border-light)] rounded-full transition-colors duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          aria-label="More options"
        >
          <MoreHorizontal size={18} strokeWidth={2} className="sm:w-5 sm:h-5" />
        </button>
      </div>
    </div>
  );
};

export default FeedCreatorHeader;