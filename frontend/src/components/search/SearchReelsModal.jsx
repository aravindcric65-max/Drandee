import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown } from "lucide-react";
import { UserContext } from "../../context/UserContext";
import { useSettings } from "../../context/SettingsContext";
import { useReelsSound, useReelsControls } from "../../hooks/useReelsSound";
import { VideoPlayer } from "../reels/VideoPlayer";
import { TopSection } from "../reels/TopSection";
import { RightActionBar } from "../reels/RightActionBar";
import { BottomSection } from "../reels/BottomSection";
import { ProgressBar } from "../reels/ProgressBar";
import { MediaThumb } from "../common/MediaThumb";
import { AudioPage } from "../reels/AudioPage";
import { PrivacyMenu } from "../reels/PrivacyMenu";
import { CommentModal } from "../home/CommentModal";
import {
  BookmarkSolidIcon,
  BookmarkSmIcon,
  ChevSmIcon,
  IGIcon,
  LinkIcon,
  LoopIcon,
  MoreIcon,
  TGIcon,
  WAIcon,
  XIcon,
} from "../reels/ReelsIcons";
import { HighlightText } from "../../utils/highlightText";
import {
  REEL_WHEEL_COOLDOWN_MS,
  REEL_WHEEL_DELTA_THRESHOLD,
  REEL_GESTURE_LOCK_MS,
  resolveVerticalSwipeDelta,
} from "../../utils/reelsGesture";
import "../../pages/Reels.css";

const SWIPE_HINT_KEY = "drandee_reels_swipe_hint_seen";

const normalizeSearchVideo = (item) => {
  if (!item) return null;
  const creatorId = item.creator?.id ?? item.creatorId ?? item.user_id ?? null;
  const creatorUsername = item.creator?.username || item.creatorUsername || item.creator_username || "";
  const creatorAvatar =
    item.creator?.profile_pic ||
    item.creator?.profilePic ||
    item.creator?.avatarUrl ||
    item.creator?.avatar ||
    item.creatorAvatarUrl ||
    null;

  return {
    ...item,
    type: "video",
    content_type: "video",
    videoUrl: item.video_url || item.videoUrl || item.media_url || item.mediaUrl || null,
    thumbnailUrl: item.thumbnail_url || item.thumbnailUrl || item.thumbnail || null,
    imageUrl: item.image_url || item.imageUrl || item.media_url || item.mediaUrl || null,
    creatorId,
    creatorUsername,
    creatorName: item.creator?.name || item.creator?.displayName || creatorUsername || "Creator",
    creatorAvatarUrl: creatorAvatar,
    creator: {
      id: creatorId,
      username: creatorUsername,
      displayName: item.creator?.name || creatorUsername || "Creator",
      avatarUrl: creatorAvatar,
    },
    totalRespects: item.respects ?? item.totalRespects ?? 0,
    comments: item.comments ?? 0,
    shares: item.shares ?? 0,
    saves: item.saves ?? 0,
  };
};

export const SearchReelsModal = ({
  videos = [],
  initialPostId,
  onClose,
  onActivePostChange,
}) => {
  const navigate = useNavigate();
  const {
    posts = [],
    user = null,
    giveRespect,
    savePost,
    followUser,
    unfollowUser,
    incrementShare,
    markNotInterested,
    muteCreator,
    blockUser,
    reportPost,
    userFeedback = {},
  } = useContext(UserContext) || {};

  const { preferences } = useSettings() || {};
  const dataSaverMode = Boolean(
    preferences?.dataSaverMode || user?.data_saver_mode || user?.dataSaverMode
  );

  const items = useMemo(
    () => (Array.isArray(videos) ? videos.map(normalizeSearchVideo).filter(Boolean) : []),
    [videos]
  );

  const initialIdx = useMemo(() => {
    const idx = items.findIndex((v) => String(v.id) === String(initialPostId));
    return idx >= 0 ? idx : 0;
  }, [items, initialPostId]);

  const [cur, setCur] = useState(initialIdx);
  const [paused, setPaused] = useState(false);
  const [showPauseIcon, setShowPauseIcon] = useState(false);
  const [readyVideoMap, setReadyVideoMap] = useState({});
  const [speed, setSpeed] = useState(1.0);
  const [expandedCaption, setExpandedCaption] = useState({});
  const [respectedTracker, setRespectedTracker] = useState({});
  const [savedTracker, setSavedTracker] = useState({});
  const [followTracker, setFollowTracker] = useState({});
  const [savedCollNames, setSavedCollNames] = useState({});

  const [openCmt, setOpenCmt] = useState(null);
  const [openShare, setOpenShare] = useState(null);
  const [openSave, setOpenSave] = useState(null);
  const [openPrivacy, setOpenPrivacy] = useState(null);
  const [openAudio, setOpenAudio] = useState(null);
  const [collectionName, setCollectionName] = useState("");
  const [copied, setCopied] = useState(false);
  const [showSwipeHint, setShowSwipeHint] = useState(false);

  const activeVideoRef = useRef(null);
  const pauseIndicatorTimerRef = useRef(null);
  const touchStartYRef = useRef(null);
  const touchMovedRef = useRef(false);
  const gestureLockUntilRef = useRef(0);
  const wheelLockUntilRef = useRef(0);
  const closeButtonRef = useRef(null);

  const anySheetOpen = Boolean(openCmt || openShare || openSave || openPrivacy || openAudio);
  const currentActiveId = items[cur]?.id ?? null;

  const {
    isMuted,
    handleToggleMute: handleMuteToggle,
    onAutoplayBlockedMute,
    onUnmutedPlaySuccess,
  } = useReelsSound({
    activePostId: currentActiveId,
    activeVideoRef,
    paused,
    dataSaverMode,
  });

  const {
    controlsVisible,
    revealControls,
    hideControls,
  } = useReelsControls(currentActiveId);

  const handleTopMuteClick = useCallback(() => {
    handleMuteToggle();
    revealControls();
  }, [handleMuteToggle, revealControls]);

  useEffect(() => () => {
    if (pauseIndicatorTimerRef.current) window.clearTimeout(pauseIndicatorTimerRef.current);
  }, []);

  useEffect(() => {
    setCur(initialIdx);
    setPaused(false);
  }, [initialIdx]);

  // First-open only swipe hint (1.2s, stored in localStorage)
  useEffect(() => {
    let seen = false;
    try {
      seen = window.localStorage.getItem(SWIPE_HINT_KEY) === "1";
    } catch {
      seen = true;
    }
    if (seen || items.length === 0) return undefined;

    try {
      window.localStorage.setItem(SWIPE_HINT_KEY, "1");
    } catch {
      /* ignore storage failure */
    }
    setShowSwipeHint(true);
    const tid = window.setTimeout(() => setShowSwipeHint(false), 1200);
    return () => window.clearTimeout(tid);
  }, [items.length]);

  const goTo = useCallback(
    (nextIndex) => {
      if (items.length === 0) return;
      const clamped = Math.max(0, Math.min(nextIndex, items.length - 1));
      if (clamped === cur) return;
      setCur(clamped);
      setPaused(false);
      setShowPauseIcon(false);
      hideControls();
      onActivePostChange?.(items[clamped]);
    },
    [items, cur, onActivePostChange, hideControls]
  );

  // Escape & ArrowUp/ArrowDown keyboard handling
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (openCmt) { setOpenCmt(null); return; }
        if (openShare) { setOpenShare(null); return; }
        if (openSave) { setOpenSave(null); return; }
        if (openPrivacy) { setOpenPrivacy(null); return; }
        if (openAudio) { setOpenAudio(null); return; }
        onClose?.();
        return;
      }
      if (anySheetOpen) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        goTo(cur + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        goTo(cur - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [anySheetOpen, cur, goTo, onClose, openAudio, openCmt, openPrivacy, openSave, openShare]);

  const handleSlideLoadedData = useCallback((postId) => {
    setReadyVideoMap((prev) => (prev[postId] ? prev : { ...prev, [postId]: true }));
  }, []);

  const handlePointerDown = (e) => {
    if (anySheetOpen) return;
    touchStartYRef.current = e.clientY;
    touchMovedRef.current = false;
  };

  const handlePointerMove = (e) => {
    if (touchStartYRef.current === null || anySheetOpen) return;
    if (Math.abs(e.clientY - touchStartYRef.current) > 10) {
      touchMovedRef.current = true;
    }
  };

  const handlePointerUp = (e) => {
    if (touchStartYRef.current === null || anySheetOpen) {
      touchStartYRef.current = null;
      return;
    }
    const startY = touchStartYRef.current;
    touchStartYRef.current = null;
    const now = Date.now();
    const rawDelta = startY - e.clientY; // positive = swipe up (next), negative = swipe down

    // Swipe down at the first item closes the modal cleanly
    if (cur === 0 && rawDelta <= -60) {
      onClose?.();
      return;
    }

    if (now < gestureLockUntilRef.current) return;
    const dir = resolveVerticalSwipeDelta(rawDelta);
    if (dir !== 0) {
      gestureLockUntilRef.current = now + REEL_GESTURE_LOCK_MS;
      goTo(cur + dir);
    }
  };

  const handleWheel = (e) => {
    if (anySheetOpen) return;
    const now = Date.now();
    if (now < wheelLockUntilRef.current || now < gestureLockUntilRef.current) return;
    if (Math.abs(e.deltaY) < REEL_WHEEL_DELTA_THRESHOLD) return;
    wheelLockUntilRef.current = now + REEL_WHEEL_COOLDOWN_MS;
    goTo(cur + (e.deltaY > 0 ? 1 : -1));
  };

  const handleRespect = (postId) => {
    setRespectedTracker((prev) => ({
      ...prev,
      [postId]: !(prev[postId] !== undefined ? prev[postId] : Boolean(items[cur]?.hasRespected)),
    }));
    giveRespect?.(postId);
  };

  const handleSavePress = (postId) => {
    const isSaved =
      savedTracker[postId] !== undefined
        ? savedTracker[postId]
        : (user?.savedPosts || []).some((id) => String(id) === String(postId));
    if (isSaved) {
      setSavedTracker((prev) => ({ ...prev, [postId]: false }));
      setSavedCollNames((prev) => {
        const n = { ...prev };
        delete n[postId];
        return n;
      });
      savePost?.(postId, "Saved", true);
    } else {
      setOpenSave(postId);
      setCollectionName("");
      setOpenCmt(null);
      setOpenShare(null);
      setOpenPrivacy(null);
    }
  };

  const handleConfirmSave = (quickName) => {
    if (!openSave) return;
    const colName = (quickName || collectionName.trim() || "Saved").slice(0, 100);
    setSavedTracker((prev) => ({ ...prev, [openSave]: true }));
    setSavedCollNames((prev) => ({ ...prev, [openSave]: colName }));
    savePost?.(openSave, colName, false);
    setOpenSave(null);
    setCollectionName("");
  };

  const getModalShareUrl = (postId) => {
    const origin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://drandee.in";
    return `${origin}/reels?post=${encodeURIComponent(postId)}`;
  };

  const handleShare = async (platform, postId) => {
    const deepLink = getModalShareUrl(postId);
    const shareText = "Check out this reel on Drandee!";
    if (platform === "whatsapp") {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${shareText} ${deepLink}`)}`, "_blank", "noopener,noreferrer");
      incrementShare?.(postId);
    } else if (platform === "instagram") {
      navigator.clipboard?.writeText(deepLink).catch(() => {});
      window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer");
      incrementShare?.(postId);
    } else if (platform === "twitter") {
      window.open(`https://twitter.com/intent/tweet?url=${encodeURIComponent(deepLink)}&text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
      incrementShare?.(postId);
    } else if (platform === "telegram") {
      window.open(`https://t.me/share/url?url=${encodeURIComponent(deepLink)}&text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
      incrementShare?.(postId);
    } else {
      try {
        await navigator.clipboard?.writeText(deepLink);
        incrementShare?.(postId);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        /* clipboard denied */
      }
    }
  };

  const currentPost = items[cur];
  if (!currentPost) return null;

  const shareHostPath = (() => {
    const url = getModalShareUrl(openShare || currentPost.id);
    return url.replace(/^https?:\/\//, "");
  })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Reels viewer"
      data-testid="search-reels-modal"
      data-current-post-id={String(currentPost.id)}
      className="search-reels-modal-shell"
    >
      {/* Top 2px swipe progress indicator */}
      <ProgressBar current={cur} total={items.length} onSeek={goTo} barColor="#FF073A" />

      {/* Reused TopSection with top-left Close button and top-right Mute */}
      <div ref={closeButtonRef}>
        <TopSection
          muted={isMuted}
          muteVisible={controlsVisible}
          onToggleMute={handleTopMuteClick}
          onClose={onClose}
          hideTabs={true}
          currentPost={currentPost}
          user={user}
        />
      </div>

      {/* Swipeable Reels viewport reusing VideoPlayer, BottomSection, RightActionBar */}
      <div
        className="reels-viewport"
        data-testid="search-reels-viewport"
        style={{ height: "100%", touchAction: "pan-x" }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        onClick={() => {
          if (touchMovedRef.current || anySheetOpen) return;
          setPaused((p) => !p);
          setShowPauseIcon(true);
          revealControls();
          if (pauseIndicatorTimerRef.current) window.clearTimeout(pauseIndicatorTimerRef.current);
          pauseIndicatorTimerRef.current = window.setTimeout(() => {
            setShowPauseIcon(false);
          }, 1600);
        }}
      >
        {items.map((p, i) => {
          const isActive = i === cur;
          const respected =
            respectedTracker[p.id] !== undefined
              ? respectedTracker[p.id]
              : (p.hasRespected || user?.respectedVideos?.includes(p.id) || false);
          const saved =
            savedTracker[p.id] !== undefined
              ? savedTracker[p.id]
              : (p.hasSaved || user?.savedPosts?.includes(p.id) || false);
          const following =
            followTracker[p.creatorId] !== undefined
              ? followTracker[p.creatorId]
              : (user?.following?.includes(p.creatorId) ?? false);

          return (
            <div
              key={p.id}
              className="reels-card"
              data-testid={`search-modal-slide-${p.id}`}
              style={{
                transform: `translateY(${(i - cur) * 100}%)`,
                transition: "transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)",
                background: "#080808",
              }}
            >
              {Math.abs(i - cur) <= 1 && (
                <>
                  {!readyVideoMap[p.id] && (
                    <MediaThumb
                      src={p.thumbnailUrl || p.thumbnail_url || p.thumbnail}
                      fallbackSrc={p.imageUrl || p.image_url || p.media_url || p.mediaUrl}
                      videoSrc={p.videoUrl || p.video_url || p.media_url || p.mediaUrl}
                      kind="post"
                      alt={p.caption || "Reel poster"}
                      loading={isActive ? "eager" : "lazy"}
                      testId={`search-modal-poster-${p.id}`}
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        aspectRatio: "auto",
                        zIndex: 2,
                        pointerEvents: "none",
                      }}
                    />
                  )}
                  <VideoPlayer
                    ref={isActive ? activeVideoRef : null}
                    post={p}
                    isActive={isActive}
                    paused={paused}
                    speed={speed}
                    globalMuted={isMuted}
                    onAutoplayBlockedMute={onAutoplayBlockedMute}
                    onUnmutedPlaySuccess={onUnmutedPlaySuccess}
                    onLoadedData={() => handleSlideLoadedData(p.id)}
                  />
                </>
              )}

              {showPauseIcon && isActive && (
                <div className="pause-icon" data-testid="search-modal-pause-icon" aria-hidden="true">
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="white">
                    {paused ? (
                      <path d="M8 5v14l11-7z" />
                    ) : (
                      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                    )}
                  </svg>
                </div>
              )}

              <div className="reels-card-body">
                <BottomSection
                  post={p}
                  following={following}
                  saved={saved}
                  collectionName={savedCollNames[p.id] || null}
                  user={user}
                  posts={posts}
                  paused={paused}
                  expandedCaption={expandedCaption[p.id] || false}
                  highlightedCaption={
                    p.highlight ? <HighlightText highlight={p.highlight} fallback={p.caption} /> : null
                  }
                  onToggleCaption={() =>
                    setExpandedCaption((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                  }
                  onFollow={(cid) => {
                    setFollowTracker((prev) => ({ ...prev, [cid]: !following }));
                    if (following) unfollowUser?.(cid);
                    else followUser?.(cid);
                  }}
                  onTagClick={(tag) => {
                    onClose?.();
                    navigate(`/tag/${encodeURIComponent(tag)}`);
                  }}
                  onAudioClick={() => setOpenAudio(p)}
                  onCreatorClick={(cid, uname) => {
                    onClose?.();
                    navigate(uname ? `/u/${encodeURIComponent(uname)}` : `/profile/${cid}`);
                  }}
                />

                <RightActionBar
                  post={p}
                  respected={respected}
                  saved={saved}
                  commentActive={openCmt === p.id}
                  shareActive={openShare === p.id}
                  liveRespects={p.totalRespects}
                  commentCount={p.comments}
                  shareCount={p.shares}
                  paused={paused}
                  onRespect={() => handleRespect(p.id)}
                  onComment={() => {
                    setOpenCmt(p.id);
                    setOpenShare(null);
                    setOpenSave(null);
                  }}
                  onShare={() => {
                    setOpenShare(p.id);
                    setOpenCmt(null);
                    setOpenSave(null);
                  }}
                  onSave={() => handleSavePress(p.id)}
                  onMore={() => {
                    setOpenPrivacy({
                      post: p,
                      isMuted: userFeedback?.muted?.includes(p.creatorId) ?? false,
                    });
                    setOpenCmt(null);
                    setOpenShare(null);
                    setOpenSave(null);
                  }}
                  onAudioClick={() => setOpenAudio(p)}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* First-open only Swipe hint */}
      {showSwipeHint && (
        <div data-testid="reels-swipe-hint" className="search-reels-swipe-hint" aria-hidden="true">
          <ArrowDown size={14} />
          <span>Swipe</span>
        </div>
      )}

      {openAudio && (
        <AudioPage
          post={openAudio}
          audioName={openAudio.audioName || openAudio.audio_name || null}
          audioCreator={openAudio.audioCreator || openAudio.creatorUsername || null}
          audioId={openAudio.audioId || openAudio.audio_id || null}
          onClose={() => setOpenAudio(null)}
          onUseAudio={() => {
            onClose?.();
            navigate("/upload");
          }}
        />
      )}

      {openPrivacy && (
        <PrivacyMenu
          post={openPrivacy.post}
          isMuted={openPrivacy.isMuted}
          isSaved={savedTracker[openPrivacy.post.id] ?? false}
          user={user}
          speed={speed}
          onToggleSpeedControl={() => setSpeed((s) => (s >= 2 ? 1.0 : s + 0.5))}
          onNotInterested={(pid) => {
            markNotInterested?.(pid);
            setOpenPrivacy(null);
          }}
          onMute={(cid) => {
            muteCreator?.(cid);
            setOpenPrivacy(null);
          }}
          onReport={(pid, reason) => {
            reportPost?.(pid, reason);
            setOpenPrivacy(null);
          }}
          onBlock={(cid) => {
            blockUser?.(cid);
            setOpenPrivacy(null);
          }}
          onDownload={(url) => {
            if (url) window.open(url, "_blank", "noopener,noreferrer");
          }}
          onSave={handleSavePress}
          onViewProfile={(cid) => {
            onClose?.();
            navigate(`/profile/${cid}`);
          }}
          onClose={() => setOpenPrivacy(null)}
        />
      )}

      <CommentModal
        isOpen={Boolean(openCmt)}
        onClose={() => setOpenCmt(null)}
        postId={openCmt}
        postCreatorId={items.find((p) => p.id === openCmt)?.creatorId}
        dark={true}
      />

      {openShare && (
        <div
          data-testid="reels-share-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Share"
          className="reels-overlay"
          onClick={() => setOpenShare(null)}
        >
          <div data-testid="reels-share-sheet" className="reels-sheet" onClick={(e) => e.stopPropagation()}>
            <div data-testid="reels-sheet-handle" className="reels-handle" />
            <p className="reels-sheet-title">Share</p>
            <div className="reels-share-banner">
              <LoopIcon />
              <span className="reels-share-banner-txt">Every share helps this creator get discovered</span>
            </div>
            <div className="reels-share-grid">
              {[
                { label: "WhatsApp", platform: "whatsapp", icon: <WAIcon />, color: "#25D366" },
                { label: "Instagram", platform: "instagram", icon: <IGIcon />, color: "#E4405F" },
                { label: "X", platform: "twitter", icon: <XIcon />, color: "var(--text-primary)", monochrome: true },
                { label: "Telegram", platform: "telegram", icon: <TGIcon />, color: "#26A5E4" },
                { label: "More", platform: "more", icon: <MoreIcon />, color: "#FF073A" },
              ].map((s) => (
                <button
                  key={s.label}
                  type="button"
                  aria-label={`Share via ${s.label}`}
                  className="reels-share-opt"
                  onClick={() => handleShare(s.platform, openShare)}
                >
                  <div
                    className="reels-share-ico"
                    style={
                      s.monochrome
                        ? { background: "rgba(255,255,255,0.08)", border: "0.5px solid var(--border)", color: "var(--text-primary)" }
                        : { background: `${s.color}15`, border: `0.5px solid ${s.color}30`, color: s.color }
                    }
                  >
                    {s.icon}
                  </div>
                  <span className="reels-share-label">{s.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label="Copy link"
              data-testid="search-reels-copy-link"
              className="reels-copy-row"
              onClick={() => handleShare("copy", openShare)}
            >
              <LinkIcon />
              <span className="reels-copy-url">{shareHostPath}</span>
              <span className="reels-copy-btn" style={{ color: copied ? "#1D9E75" : "#FF073A" }}>
                {copied ? "Copied" : "Copy"}
              </span>
            </button>
          </div>
        </div>
      )}

      {openSave && (
        <div
          data-testid="reels-save-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Save post"
          className="reels-overlay"
          onClick={(e) => e.target === e.currentTarget && setOpenSave(null)}
        >
          <div data-testid="reels-save-sheet" className="reels-sheet" onClick={(e) => e.stopPropagation()}>
            <div data-testid="reels-sheet-handle" className="reels-handle" />
            <p className="reels-sheet-title">Save post</p>
            <div className="reels-save-body">
              <button type="button" className="reels-save-quick" onClick={() => handleConfirmSave("Saved")}>
                <div className="reels-save-quick-ico"><BookmarkSolidIcon /></div>
                <div style={{ flex: 1 }}>
                  <div className="reels-save-quick-label">Save</div>
                  <div className="reels-save-quick-sub">Added to your Saved list</div>
                </div>
                <ChevSmIcon />
              </button>
              <div className="reels-save-divider">
                <div className="reels-save-line" />
                <span className="reels-save-div-txt">or name your collection</span>
                <div className="reels-save-line" />
              </div>
              <label htmlFor="search-reels-coll-input" className="reels-input-label">Collection name</label>
              <input
                id="search-reels-coll-input"
                name="collectionName"
                className="reels-input"
                placeholder="e.g. Favorites..."
                value={collectionName}
                onChange={(e) => setCollectionName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && collectionName.trim() && handleConfirmSave()}
              />
              {collectionName.trim() && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <BookmarkSmIcon />
                  <span style={{ fontSize: 11.5, color: "rgba(255,255,255,0.5)" }}>
                    Will save to <b style={{ color: "#FF073A" }}>"{collectionName.trim()}"</b>
                  </span>
                </div>
              )}
              <button
                type="button"
                data-testid="reels-save-confirm-btn"
                className="reels-save-confirm"
                onClick={() => handleConfirmSave()}
                disabled={!collectionName.trim()}
              >
                Save to "{collectionName.trim() || "collection"}"
              </button>
              <button type="button" className="reels-cancel-btn" onClick={() => setOpenSave(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SearchReelsModal;
