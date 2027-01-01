import { Link, useParams, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { useState, useRef, useEffect, useContext, useCallback, Suspense } from "react";
import FollowersModal from "../components/profile/FollowersModal";
import { getFollowersList, getFollowingList } from "../api";
import { WAIcon, IGIcon, XIcon, TGIcon } from "../components/reels/ReelsIcons";
import { UserContext } from "../context/UserContext";
import DefaultAvatar from "../components/DefaultAvatar";
import { calculateRank, getRankProgress, getRespectsForNextLevel, formatRespects, LEVELS } from "../utils/badgeSystem";
import { determineContentType } from '../utils/contentType';
import LinkInBio from "../components/LinkInBio";
import { CheckCircle2, Lock, MoreHorizontal, ScanLine } from "lucide-react";
import DrandeeWordmark from '../components/brand/DrandeeWordmark';
import DrandeeLogo from '../components/brand/DrandeeLogo';
import { QRCodeSVG } from 'qrcode.react';
import { motion } from 'framer-motion';
import {
  applyEngagementEventToPosts,
  applyPollEventToPosts,
  overlayCachedPost,
  upsertCachedPosts,
} from '../utils/engagementSync';
import {
  consumeProfileScrollPosition,
  isLandscapeVideoPost,
  isPortraitVideoPost,
  openPostFromGrid,
} from '../utils/postNavigation';
import { SITE_URL, SITE_HOST, profileUrl } from '../config/seo';
import { resolveMediaUrl, resolveImage } from '../utils/mediaUrl';
import { getPostThumbSources } from '../utils/media';
import { SafeImage } from '../components/common/SafeImage';
import { MediaThumb } from '../components/common/MediaThumb';
import { applySeoHead } from '../utils/seoHead';
import { safeJson } from '../utils/safeFetch';
import { useVisibilityRefresh } from '../hooks/useVisibilityRefresh';
import NicheStrengthBadge from '../components/common/NicheStrengthBadge';
import NotFoundView from '../components/common/NotFoundView';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import ErrorBoundary from '../components/ErrorBoundary';
import { trackEvent } from '../utils/analytics';
const QRScannerOverlay = lazyWithRetry(() => import('../components/profile/QRScannerOverlay'));

/* ─── data ───────────────────────────────────────────── */
const NICHES = [
  "Art & Design","Music","Comedy","Education","Food & Cooking",
  "Travel","Technology","Fitness","Lifestyle","Gaming",
  "Fashion","Photography","Finance","Spirituality","Sports",
  "Dance","Science","Nature","Business","News & Media",
];

/* ─── Real QR Implementation ─────────────────────────── */
const QRView = ({ userId, size = 196 }) => {
  const safeSize = Number(size) || 196;
  const logoSize = Math.max(8, Math.round(safeSize * 0.16));
  const pad = Math.max(2, Math.round(safeSize * 0.03));
  const radius = Math.max(4, Math.round(safeSize * 0.05));
  return (
    <div
      role="img"
      aria-label="Profile QR Code"
      style={{ position: 'relative', width: safeSize, height: safeSize, display: 'inline-block' }}
    >
      <QRCodeSVG
        value={userId || SITE_URL}
        size={safeSize}
        level="H"
        bgColor="#ffffff"
        fgColor="#000000"
        includeMargin={true}
        style={{ display: 'block', borderRadius: 14 }}
      />
      <div
        className="logo-chip"
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 2,
          padding: pad,
          borderRadius: radius,
          pointerEvents: 'none',
        }}
      >
        <DrandeeLogo
          glow={false}
          className=""
          style={{ width: logoSize, height: logoSize, display: 'block' }}
        />
      </div>
    </div>
  );
};

const VALID_PROFILE_TABS = new Set(['all', 'reels', 'theatre', 'photos', 'text', 'respected']);

function normalizeProfileTab(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'posts') return 'photos';
  return VALID_PROFILE_TABS.has(val) ? val : 'all';
}

/* ══════════════════════════════════════════════════════ */
const Profile = () => {
  const { id, username: usernameParam } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const pageRef = useRef(null);
  
  const { user: contextUser } = useContext(UserContext) || {};
  const [localUser, setLocalUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; }
  });
  // Use context user if available, fall back to localStorage for SSR/initial render
  const user = (contextUser && contextUser.id) ? contextUser : localUser;
  // Numeric ID resolved from a username route (declared before use in targetId)
  const [resolvedNumericId, setResolvedNumericId] = useState(null);
  const routeParam = usernameParam || id || null;
  const isOwn = !routeParam
    || (usernameParam != null && usernameParam === user?.username)
    || (id != null && !isNaN(parseInt(id, 10)) && parseInt(id, 10) === user?.id);
  // Numeric target for API calls. On /u/:username for another user, wait for resolvedNumericId;
  // for own profile (including /u/<own_username>), fall back to user?.id immediately.
  const targetId = resolvedNumericId
    || (id && !isNaN(parseInt(id, 10)) ? parseInt(id, 10) : null)
    || ((isOwn || !routeParam) ? user?.id : null);

  useEffect(() => {
    const handleUserUpdated = () => {
      setLocalUser(JSON.parse(localStorage.getItem("user") || "{}"));
    };
    window.addEventListener('user_updated', handleUserUpdated);
    return () => window.removeEventListener('user_updated', handleUserUpdated);
  }, []);
  const [posts, setPosts] = useState([]);
  const [profileData, setProfileData] = useState(null);
  const [isFollowing, setIsFollowing] = useState(false); // UI state
  const [requestPending, setRequestPending] = useState(false);
  const [isFollowingLoading, setIsFollowingLoading] = useState(false);
  const [followError, setFollowError] = useState(null);
  const pendingFollowRef = useRef(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);

  const isProtectedAccount = Boolean(
    isOwn
      ? (user?.isProtected ?? user?.is_protected)
      : (profileData?.isProtected ?? profileData?.is_protected)
  );
  const isLockedPrivateProfile = !isOwn && isProtectedAccount && !isFollowing;

  // --- IDENTITY RESOLUTION ---
  // Determine whether the route param looks like a username (non-numeric) or numeric ID
  const routeUsername = usernameParam ?? (id && isNaN(parseInt(id, 10)) ? id : null);
  const routeId = id && !isNaN(parseInt(id, 10)) ? id : null;
  const [resolvedUsername, setResolvedUsername] = useState(null);
  const [resolveLoading, setResolveLoading] = useState(!isOwn);
  const [resolveError, setResolveError] = useState(null);
  const resolveSeqRef = useRef(0);
  const postsSeqRef = useRef(0);
  const resolveAbortRef = useRef(null);
  const postsAbortRef = useRef(null);

  const refreshProfileHeader = useCallback(async ({ silent = false } = {}) => {
    if (isOwn) {
      try {
        const res = await fetch('/api/user/profile');
        const data = res.ok ? await safeJson(res, null) : null;
        if (data?.user) {
          setFollowerCount(Number(data.user.followersCount) || 0);
          setFollowingCount(Number(data.user.followingCount) || 0);
        }
      } catch {}
      return;
    }
    if (resolveAbortRef.current) resolveAbortRef.current.abort();
    const controller = new AbortController();
    resolveAbortRef.current = controller;
    const reqSeq = ++resolveSeqRef.current;
    if (!silent) {
      setResolveLoading(true);
      setResolveError(null);
    }
    try {
      let apiUrl;
      if (routeUsername) {
        const decoded = decodeURIComponent(routeUsername).trim().toLowerCase();
        apiUrl = `/api/user/username/${encodeURIComponent(decoded)}`;
      } else {
        const numId = parseInt(routeId, 10);
        if (!Number.isInteger(numId) || numId <= 0) {
          if (!silent) setResolveError('not_found');
          return;
        }
        apiUrl = `/api/user/${numId}`;
      }
      const res = await fetch(apiUrl, { signal: controller.signal });
      if (reqSeq !== resolveSeqRef.current || controller.signal.aborted) return;
      if (!res.ok) {
        if (!silent) setResolveError(res.status === 404 ? 'not_found' : 'error');
        return;
      }
      const data = await safeJson(res, null);
      if (reqSeq !== resolveSeqRef.current || controller.signal.aborted) return;
      if (!data?.success || !data.user) {
        if (!silent) setResolveError('not_found');
        return;
      }
      const pu = data.user;
      setProfileData(pu);
      setFollowerCount(pu.followersCount || 0);
      setFollowingCount(pu.followingCount || 0);
      setIsFollowing(Boolean(pu.isFollowing));
      setRequestPending(Boolean(pu.requestPending));
      setResolvedNumericId(pu.id);
      setResolvedUsername(pu.username || null);
      if (routeId && pu.username) {
        navigate(`/u/${encodeURIComponent(pu.username)}`, { replace: true });
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && !silent) {
        console.error('Profile resolution error', err);
        setResolveError('error');
      }
    } finally {
      if (!silent && reqSeq === resolveSeqRef.current && !controller.signal.aborted) {
        setResolveLoading(false);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwn, routeUsername, routeId]);

  // /u/:username -> fetch by username -> resolvedNumericId
  // /profile/:id -> fetch by numeric id -> redirect to /u/:username (replace)
  useEffect(() => {
    if (isOwn) return undefined;
    setResolveLoading(true);
    setResolveError(null);
    setResolvedNumericId(null);
    setResolvedUsername(null);
    setProfileData(null);
    setIsFollowing(false);
    setRequestPending(false);
    setFollowError(null);
    setPosts([]);
    refreshProfileHeader({ silent: false });
    return () => {
      resolveAbortRef.current?.abort();
    };
  }, [isOwn, routeUsername, routeId, refreshProfileHeader]);

  const fetchCreatorPosts = useCallback(async () => {
    if (!targetId || isLockedPrivateProfile) return;
    if (postsAbortRef.current) postsAbortRef.current.abort();
    const controller = new AbortController();
    postsAbortRef.current = controller;
    const reqSeq = ++postsSeqRef.current;
    try {
      const res = await fetch(`/api/posts/user/${targetId}`, { signal: controller.signal });
      if (reqSeq !== postsSeqRef.current || controller.signal.aborted) return;
      if (!res.ok) return;
      const data = await safeJson(res, null);
      if (reqSeq !== postsSeqRef.current || controller.signal.aborted || !data) return;
      if (data?.isProtected && !isOwn) {
        setPosts([]);
        return;
      }
      if (data.success) {
        const fetched = data.posts || [];
        upsertCachedPosts(fetched);
        const hydrated = fetched.map((p) => overlayCachedPost(p));
        if (isOwn && typeof window !== 'undefined') {
          import('../utils/engagementSync').then(({ getRecentPublishedPosts }) => {
            if (reqSeq !== postsSeqRef.current || controller.signal.aborted) return;
            const recentOwn = getRecentPublishedPosts().filter((rp) => {
              const cid = rp.creatorId ?? rp.user_id ?? rp.creator?.id;
              return String(cid) === String(targetId) && !hydrated.some((p) => String(p.id) === String(rp.id));
            });
            setPosts(recentOwn.length > 0 ? [...recentOwn, ...hydrated] : hydrated);
          }).catch(() => {
            if (reqSeq === postsSeqRef.current) setPosts(hydrated);
          });
        } else {
          setPosts(hydrated);
        }
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.error("Failed to fetch posts", err);
      }
    }
  }, [targetId, isOwn, isLockedPrivateProfile]);

  useEffect(() => {
    if (isLockedPrivateProfile) {
      setPosts([]);
      return undefined;
    }
    if (targetId) {
      fetchCreatorPosts();
    }
    
    // Listen for new posts
    const handleNewPost = (e) => {
      if (e.detail && (e.detail.creatorId === targetId || e.detail.user_id === targetId || isOwn)) {
        setPosts(prev => {
          if (prev.some(p => p.id === e.detail.id)) return prev;
          return [e.detail, ...prev];
        });
      }
    };
    const handleEngagement = (e) => {
      setPosts((prev) => applyEngagementEventToPosts(prev, e.detail));
      setRespectedPosts((prev) => applyEngagementEventToPosts(prev, e.detail));
    };
    const handlePollUpdated = (e) => {
      setPosts((prev) => applyPollEventToPosts(prev, e.detail));
      setRespectedPosts((prev) => applyPollEventToPosts(prev, e.detail));
    };
    window.addEventListener('new_post_published', handleNewPost);
    window.addEventListener('engagement_updated', handleEngagement);
    window.addEventListener('poll_updated', handlePollUpdated);
    
    return () => {
      postsAbortRef.current?.abort();
      window.removeEventListener('new_post_published', handleNewPost);
      window.removeEventListener('engagement_updated', handleEngagement);
      window.removeEventListener('poll_updated', handlePollUpdated);
    };
  }, [targetId, isOwn, isLockedPrivateProfile, fetchCreatorPosts]);

  useVisibilityRefresh(
    () => {
      refreshProfileHeader({ silent: true });
      fetchCreatorPosts();
    },
    { enabled: Boolean(targetId || routeUsername || routeId || isOwn), staleMs: 30 * 1000 }
  );

  const crPosts   = posts.filter((p) => String(p.creatorId ?? p.user_id ?? p.creator?.id) === String(targetId));
  const totalResp = isLockedPrivateProfile
    ? 0
    : crPosts.reduce((s, p) => s + (Number(p.totalRespects) || 0), 0) + (isOwn ? (Number(user?.respects) || 0) : (Number(profileData?.totalRespects) || 0));
  const rank      = calculateRank(totalResp);
  const prog      = getRankProgress(totalResp);
  const { nextLevel, respectsNeeded } = getRespectsForNextLevel(totalResp);
  const nextRank = nextLevel ? calculateRank(nextLevel) : null;
  const crName    = isOwn ? (user?.name || "") : (profileData?.name || crPosts[0]?.creatorName || "Unknown");
  const crUsername = isOwn ? (user?.username || "") : (resolvedUsername || profileData?.username || "");

  // Fetch fresh own counts on mount — localStorage user has stale counts at 0
  useEffect(() => {
    if (!isOwn) return;
    const controller = new AbortController();
    fetch('/api/user/profile', { signal: controller.signal })
      .then(r => (r.ok ? safeJson(r, null) : null))
      .then(data => {
        if (!data?.user) return;
        setFollowerCount(Number(data.user.followersCount) || 0);
        setFollowingCount(Number(data.user.followingCount) || 0);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isOwn]);

  useEffect(() => {
    if (profileData) {
      setFollowerCount(Number(profileData.followersCount) || 0);
      setFollowingCount(Number(profileData.followingCount) || 0);
    }
  }, [profileData]);

  // Check follow status via dedicated endpoint (not follower-list scan)
  useEffect(() => {
    if (!isOwn && targetId && user?.id) {
      const controller = new AbortController();
      fetch(`/api/user/${targetId}/is-following`, { signal: controller.signal })
        .then(r => (r.ok ? safeJson(r, null) : null))
        .then(data => {
          if (!data) return;
          if (typeof data.isFollowing === 'boolean') setIsFollowing(data.isFollowing);
          if (typeof data.requestPending === 'boolean') setRequestPending(data.requestPending);
        })
        .catch(() => {});
      return () => controller.abort();
    }
  }, [isOwn, targetId, user?.id]);

  const handleFollowToggle = async () => {
    if (pendingFollowRef.current || isFollowingLoading || !targetId) return;
    if (!user?.id) {
      navigate(`/login?next=${encodeURIComponent(window.location.pathname || '/feed')}`);
      return;
    }

    pendingFollowRef.current = true;
    setIsFollowingLoading(true);
    setFollowError(null);

    const isRemoving = isFollowing || requestPending;
    const method = isRemoving ? 'DELETE' : 'POST';

    try {
      const res = await fetch(`/api/user/follow/${targetId}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await safeJson(res, {});

      if (!res.ok || !data?.success) {
        const message =
          res.status === 429 || data?.code === 'REQUEST_COOLDOWN'
            ? 'Try again later'
            : res.status === 503 || data?.code === 'FOLLOW_REQUESTS_UNAVAILABLE'
              ? 'Follow requests are temporarily unavailable. Please try again.'
              : res.status === 403 && data?.code === 'ACCOUNT_PRIVATE'
                ? (data?.error || 'This account is private.')
                : (data?.error || 'Could not update follow status. Please try again.');

        setFollowError({
          message,
          canRetry: res.status === 503 || data?.code === 'FOLLOW_REQUESTS_UNAVAILABLE' || res.status >= 500,
        });
        if (method === 'POST') {
          setIsFollowing(false);
        }
        return;
      }

      if (typeof data.followersCount === 'number') {
        setFollowerCount(data.followersCount);
      }

      if (method === 'POST') {
        const nextFollowing = data.following === true;
        const nextPending = !nextFollowing && data.requestPending === true;
        setIsFollowing(nextFollowing);
        setRequestPending(nextPending);
        if (nextFollowing) {
          trackEvent('follow_creator', { surface: 'profile' });
        }
      } else {
        setIsFollowing(Boolean(data.following));
        setRequestPending(Boolean(data.requestPending));
      }
    } catch (_) {
      setFollowError({
        message: 'Could not update follow status. Please try again.',
        canRetry: true,
      });
      if (method === 'POST') {
        setIsFollowing(false);
      }
    } finally {
      pendingFollowRef.current = false;
      setIsFollowingLoading(false);
    }
  };

  /* sheets: null | "edit"|"share"|"qr"|"followers"|"following"|"starred"|"picOpts" */
  const [sheet, setSheet]       = useState(null);

  const openFollowSheet = useCallback((type) => {
    if (isLockedPrivateProfile) return;
    setSheet(type);
  }, [isLockedPrivateProfile]);

  const handleRemoveFollower = async (target) => {
    if (!target?.id) return { ok: false, error: 'Invalid follower.' };
    try {
      const res = await fetch(`/api/user/followers/${target.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await safeJson(res, {});
      if (!res.ok || !data?.success) {
        return {
          ok: false,
          error:
            res.status === 429 || data?.code === 'REQUEST_COOLDOWN'
              ? 'Try again later'
              : (data?.error || 'Could not remove follower. Please try again.'),
        };
      }
      if (typeof data.followersCount === 'number') {
        setFollowerCount(data.followersCount);
      } else {
        setFollowerCount((c) => Math.max(0, c - 1));
      }
      return { ok: true };
    } catch (_) {
      return { ok: false, error: 'Could not remove follower. Please try again.' };
    }
  };

  // Dynamic page title, canonical URL, and Person JSON-LD SEO
  const profileFollowersCount = Number(
    profileData?.followersCount ??
    profileData?.followers?.length ??
    0
  );
  const profilePostsCount = Number(profileData?.postsCount ?? 0);

  useEffect(() => {
    if (!isOwn && resolveError === 'not_found') {
      applySeoHead({
        title: 'Not Found | Drandee',
        description: 'This creator profile does not exist or has been removed on Drandee.',
        canonicalPath: location.pathname || '/profile',
        noindex: true,
        robots: 'noindex, nofollow',
      });
      return;
    }

    const rawHandle = isOwn
      ? (user?.username || '')
      : (profileData?.username || crUsername || routeUsername || '');
    const cleanHandle = String(rawHandle || '').replace(/^@/, '').trim();
    const displayName = isOwn
      ? (user?.nickname || user?.name || cleanHandle || 'Profile')
      : (profileData?.name || crName || cleanHandle || 'Profile');
    const rawBio = (isOwn ? user?.bio : profileData?.bio) || '';
    const isProtected = Boolean(
      isOwn ? (user?.isProtected ?? user?.is_private) : (profileData?.isProtected ?? profileData?.is_private)
    );
    const rawAvatar = isOwn
      ? (user?.profilePic || user?.avatarUrl)
      : (profileData?.profilePic || profileData?.avatarUrl);
    const resolvedAvatar = rawAvatar ? resolveImage(rawAvatar) : undefined;
    const rawNiche = isOwn ? user?.niche : profileData?.niche;
    const nicheList = Array.isArray(rawNiche)
      ? rawNiche.filter(Boolean)
      : String(rawNiche || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    const hasPublicHandle = Boolean(cleanHandle);
    const canonicalPath = hasPublicHandle
      ? `/u/${encodeURIComponent(cleanHandle)}`
      : '/profile';
    const isResolvingPublicRoute = !isOwn && resolveLoading && Boolean(routeUsername);

    applySeoHead({
      title: cleanHandle
        ? `${displayName} (@${cleanHandle}) | Drandee Creator`
        : `${displayName} | Drandee`,
      description:
        rawBio.trim() ||
        `Discover ${displayName} on Drandee. Browse original reels, posts, and authentic respect rankings.`,
      canonicalPath,
      image: resolvedAvatar,
      type: 'profile',
      noindex: !isResolvingPublicRoute && (isOwn || isProtected || !hasPublicHandle),
      jsonLd:
        !isProtected && hasPublicHandle
          ? [
              {
                '@context': 'https://schema.org',
                '@type': 'ProfilePage',
                url: `${SITE_URL}/u/${encodeURIComponent(cleanHandle)}`,
                name: `${displayName} (@${cleanHandle}) | Drandee Creator`,
                mainEntity: {
                  '@type': 'Person',
                  name: displayName,
                  alternateName: `@${cleanHandle}`,
                  url: `${SITE_URL}/u/${encodeURIComponent(cleanHandle)}`,
                  description:
                    rawBio.trim() || `${displayName} (@${cleanHandle}) on Drandee.`,
                  ...(resolvedAvatar ? { image: resolvedAvatar } : {}),
                  ...(nicheList.length > 0 ? { knowsAbout: nicheList } : {}),
                  interactionStatistic: [
                    {
                      '@type': 'InteractionCounter',
                      interactionType: 'https://schema.org/FollowAction',
                      userInteractionCount: profileFollowersCount,
                    },
                    {
                      '@type': 'InteractionCounter',
                      interactionType: 'https://schema.org/WriteAction',
                      userInteractionCount: profilePostsCount,
                    },
                  ],
                },
              },
              {
                '@context': 'https://schema.org',
                '@type': 'BreadcrumbList',
                itemListElement: [
                  { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
                  {
                    '@type': 'ListItem',
                    position: 2,
                    name: `${displayName} (@${cleanHandle})`,
                    item: `${SITE_URL}/u/${encodeURIComponent(cleanHandle)}`,
                  },
                ],
              },
            ]
          : null,
    });
  }, [
    isOwn,
    user?.username,
    user?.name,
    user?.nickname,
    user?.bio,
    user?.profilePic,
    user?.avatarUrl,
    user?.niche,
    user?.isProtected,
    user?.is_private,
    profileData?.username,
    profileData?.name,
    profileData?.bio,
    profileData?.profilePic,
    profileData?.avatarUrl,
    profileData?.niche,
    profileData?.isProtected,
    profileData?.is_private,
    profileFollowersCount,
    profilePostsCount,
    crUsername,
    crName,
    resolveError,
    resolveLoading,
    routeUsername,
    location.pathname,
  ]);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const gridTab = normalizeProfileTab(searchParams.get('tab'));
  const setGridTab = useCallback(
    (nextTab) => {
      const normalized = normalizeProfileTab(nextTab);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', normalized);
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );
  const [respectedPosts, setRespectedPosts] = useState([]);
  const [respectedLoading, setRespectedLoading] = useState(false);
  const respectedFetchedForRef = useRef(null);
  const [actionToast, setActionToast] = useState('');
  const [userBlocked, setUserBlocked] = useState(false);
  const scrollRestoredKeyRef = useRef(null);

  useEffect(() => {
    setRespectedPosts([]);
    respectedFetchedForRef.current = null;
    setUserBlocked(false);
  }, [targetId]);

  useEffect(() => {
    if (gridTab !== 'respected' || !targetId || isLockedPrivateProfile) return undefined;
    if (String(respectedFetchedForRef.current) === String(targetId)) return undefined;
    const controller = new AbortController();
    setRespectedLoading(true);
    fetch(`/api/user/${encodeURIComponent(targetId)}/respected`, { signal: controller.signal })
      .then((res) => (res.ok ? safeJson(res, null) : null))
      .then((data) => {
        if (controller.signal.aborted || !data?.success) return;
        const list = Array.isArray(data.posts) ? data.posts : Array.isArray(data.data) ? data.data : [];
        upsertCachedPosts(list);
        setRespectedPosts(list.map((p) => overlayCachedPost(p)));
        respectedFetchedForRef.current = String(targetId);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setRespectedLoading(false);
      });
    return () => controller.abort();
  }, [gridTab, targetId, isLockedPrivateProfile]);

  useEffect(() => {
    const routeKey = `${location.pathname}${location.search}`;
    if (scrollRestoredKeyRef.current === routeKey) return;
    const saved = consumeProfileScrollPosition(routeKey);
    if (saved !== null && pageRef.current) {
      scrollRestoredKeyRef.current = routeKey;
      requestAnimationFrame(() => {
        if (pageRef.current) {
          pageRef.current.scrollTop = saved;
        }
      });
    }
  }, [location.pathname, location.search, posts.length, respectedPosts.length]);
  const lpTimer                  = useRef(null);
  const shareBusy                = useRef(false);
  const [copied, setCopied]     = useState(false);

  /* edit form */
  const [eN,  setEN]  = useState("");
  const [eU,  setEU]  = useState("");
  const [eNk, setENk] = useState("");
  const [eBio,setEBio]= useState("");
  const [eNi, setENi] = useState("");
  const [eBD, setEBD] = useState("");
  const [eCi, setECi] = useState("");
  const [ePic,setEPic]= useState("");
  const [uErr,setUErr]= useState("");
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef(null);
  const quickPicRef = useRef(null);

  const openEdit = () => {
    setEN(user?.name || ""); setEU(user?.username || "");
    setENk(user?.nickname || ""); setEBio(user?.bio || "");
    setENi(user?.niche?.[0] || ""); setEBD(user?.birthday || ""); 
    setECi(user?.city || ""); setEPic(user?.profilePic || "");
    setUErr(""); setSheet("edit");
  };

  const saveEdit = async () => {
    if (!eN.trim()) return;
    const clean = eU.trim().toLowerCase().replace(/[^a-z0-9_.]/g, "");
    if (!clean) { setUErr("Username cannot be empty"); return; }
    
    setIsSaving(true);
    try {
      const res = await fetch("/api/settings/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: eN.trim(),
          username: clean,
          bio: eBio.trim(),
          city: eCi.trim(),
          birthday: eBD,
          niche: eNi,
          profilePic: ePic
        })
      });
      const data = await safeJson(res, {});
      if (data.success) {
        let prevStored = {};
        try {
          prevStored = JSON.parse(localStorage.getItem("user") || "{}") || {};
        } catch (_) {
          prevStored = {};
        }
        const mergedStored = { ...prevStored, ...data.profile };
        if (prevStored.onboardingCompleted !== undefined && data.profile?.onboardingCompleted === undefined) {
          mergedStored.onboardingCompleted = prevStored.onboardingCompleted;
        }
        if (prevStored.usernameSet !== undefined && data.profile?.usernameSet === undefined) {
          mergedStored.usernameSet = prevStored.usernameSet;
        }
        localStorage.setItem("user", JSON.stringify(mergedStored));
        
        // Dispatch custom event to notify other components (like Navbar) if needed
        window.dispatchEvent(new Event('user_updated'));
        
        setSheet(null);
        // Instant update without reload!
      } else {
        setUErr(data.error || "Failed to update profile");
      }
    } catch(err) {
      setUErr("Server error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const formData = new FormData();
    formData.append("avatar", file);
    try {
      const res = await fetch("/api/upload/avatar", {
        method: "POST",
        body: formData
      });
      const data = await safeJson(res, {});
      if (data.success) {
        setEPic(data.url);
      } else {
        alert(data.error?.message || "Upload failed");
      }
    } catch(err) {
      alert("Upload failed");
    }
  };

  const quickChangePhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    setSheet(null);
    const formData = new FormData();
    formData.append("avatar", file);
    try {
      // 1. Upload the avatar
      const res = await fetch("/api/upload/avatar", {
        method: "POST",
        body: formData
      });
      const data = await safeJson(res, {});
      if (!data.success) {
        alert(data.error?.message || "Upload failed");
        return;
      }
      
      // Cache bust the new avatar
      const finalUrl = `${data.url}?v=${Date.now()}`;
      
      // 2. Instantly save it to backend
      const putRes = await fetch("/api/settings/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: user?.name || "",
          username: user?.username || "",
          bio: user?.bio || "",
          city: user?.city || "",
          birthday: user?.birthday || "",
          niche: user?.niche || "",
          profilePic: finalUrl
        })
      });
      const putData = await safeJson(putRes, {});
      if (putData.success) {
        let prevStored = {};
        try {
          prevStored = JSON.parse(localStorage.getItem("user") || "{}") || {};
        } catch (_) {
          prevStored = {};
        }
        const mergedStored = { ...prevStored, ...putData.profile };
        if (prevStored.onboardingCompleted !== undefined && putData.profile?.onboardingCompleted === undefined) {
          mergedStored.onboardingCompleted = prevStored.onboardingCompleted;
        }
        if (prevStored.usernameSet !== undefined && putData.profile?.usernameSet === undefined) {
          mergedStored.usernameSet = prevStored.usernameSet;
        }
        localStorage.setItem("user", JSON.stringify(mergedStored));
        window.dispatchEvent(new Event('user_updated'));
      } else {
        alert("Failed to save new photo");
      }
    } catch(err) {
      alert("Upload error");
    }
  };

  const detectLocation = () => {
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`);
          const data = await safeJson(res, {});
          const city = data.address?.city || data.address?.town || data.address?.village || data.address?.state || "";
          if (city) setECi(city);
        } catch(err) {
          console.error("Reverse geocoding failed", err);
        }
      }, (error) => {
        alert("Location access denied or unavailable.");
      });
    } else {
      alert("Geolocation is not supported by your browser");
    }
  };

  const doShare = async (platform) => {
    const url  = profileUrl(user?.username || user?.id);
    const text = `Check out @${user?.username || user?.name} on Drandee!`;
    const map  = {
      whatsapp: `https://wa.me/?text=${encodeURIComponent(text + " " + url)}`,
      telegram: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
      twitter:  `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
    };
    if (map[platform]) { window.open(map[platform], "_blank", "noopener,noreferrer"); return; }
    if (platform === "instagram") {
      navigator.clipboard?.writeText(url).catch(() => {});
      setCopied(true); setTimeout(() => setCopied(false), 2000);
      window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer");
      return;
    }
    if (platform === "native") {
      if (shareBusy.current) return;
      if (navigator.share) {
        try { shareBusy.current = true; await navigator.share({ title: "Drandee", text, url }); }
        catch { } finally { shareBusy.current = false; }
        return;
      }
    }
    navigator.clipboard?.writeText(url);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  const fmt = (n) => {
    if (!n) return "0";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "k";
    return String(n);
  };

  /* Profile Customization */
  const displayUser = isOwn ? user : (profileData || {});
  const isVerified = displayUser.isVerified || displayUser.is_verified;

  /* grid data */
  const allPostsSorted = [...crPosts].sort(
    (a, b) => new Date(b.created_at || b.createdAt || 0).getTime() - new Date(a.created_at || a.createdAt || 0).getTime()
  );
  const reelPosts    = allPostsSorted.filter((p) => {
    const ct = determineContentType(p);
    return ct === 'video' && isPortraitVideoPost(p);
  });
  const theatrePosts = allPostsSorted.filter((p) => {
    const ct = determineContentType(p);
    return ct === 'video' && isLandscapeVideoPost(p);
  });
  const imgPosts     = allPostsSorted.filter((p) => {
    const ct = determineContentType(p);
    return ct === 'image' || ct === 'carousel' || ct === 'photo';
  });
  const textPosts    = allPostsSorted.filter((p) => {
    const ct = determineContentType(p);
    const pt = String(p.post_type || p.postType || '').toLowerCase();
    return ct === 'text' || pt === 'text' || pt === 'poll';
  });
  const featuredPostIds = Array.isArray(displayUser?.featuredPosts) ? displayUser.featuredPosts : [];

  const gridData =
    gridTab === "all"
      ? allPostsSorted
      : gridTab === "reels"
        ? reelPosts
        : gridTab === "theatre"
          ? theatrePosts
          : gridTab === "photos"
            ? imgPosts
            : gridTab === "text"
              ? textPosts
              : respectedPosts;

  const handleOpenProfilePost = useCallback(
    (post, customQueue) => {
      openPostFromGrid(post, {
        navigate,
        queue: customQueue || gridData,
        fromPath: `${location.pathname}${location.search}`,
        scrollTop: pageRef.current?.scrollTop ?? 0,
        sourceUserId: targetId,
      });
    },
    [navigate, gridData, location.pathname, location.search, targetId]
  );

  const handleBlockCreator = async () => {
    if (!targetId) return;
    if (!user?.id) {
      navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    try {
      const res = await fetch(`/api/engagement/block/${encodeURIComponent(targetId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await safeJson(res, {});
      if (res.ok && data?.success) {
        setUserBlocked(Boolean(data.blocked));
        setActionToast(data.blocked ? `Blocked @${crUsername || 'user'}` : `Unblocked @${crUsername || 'user'}`);
        setTimeout(() => setActionToast(''), 2500);
      }
    } catch {
      setActionToast('Could not update block status');
    } finally {
      setSheet(null);
    }
  };

  const handleReportCreator = async () => {
    if (!targetId) return;
    if (!user?.id) {
      navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    try {
      const res = await fetch(`/api/reports/user/${encodeURIComponent(targetId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'inappropriate' }),
      });
      const data = await safeJson(res, {});
      if (res.ok || res.status === 409) {
        setActionToast(res.status === 409 ? 'Report already submitted' : 'Report submitted');
      } else {
        setActionToast(data?.error || 'Could not submit report');
      }
    } catch {
      setActionToast('Could not submit report');
    } finally {
      setTimeout(() => setActionToast(''), 2500);
      setSheet(null);
    }
  };

  /* Star Friends data from user profile */
  const starFriends = Array.isArray(displayUser?.starFriends) ? displayUser.starFriends : [];
  const customBadges = Array.isArray(displayUser?.customBadges) ? displayUser.customBadges : [];

  // Loading state while resolving identity
  if (!isOwn && resolveLoading) {
    return (
      <div className="lg:pl-[240px] lg:pt-16" style={{ minHeight: '100dvh', background: 'var(--bg-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 'calc(64px + env(safe-area-inset-top, 0px))' }}>
        <h1 style={S.srOnly}>Creator profile</h1>
        <div aria-busy="true" role="status" aria-label="Loading profile" style={{ width: '100%', maxWidth: 420, padding: '0 24px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, marginTop: 8 }}>
            <div style={{ width: 84, height: 84, borderRadius: '50%', background: 'var(--bg-elevated, var(--bg-secondary))', flexShrink: 0 }} />
            <div style={{ width: 140, height: 16, borderRadius: 8, background: 'var(--bg-elevated, var(--bg-secondary))' }} />
            <div style={{ width: 100, height: 12, borderRadius: 6, background: 'var(--bg-elevated, var(--bg-secondary))' }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 6, width: '100%', justifyContent: 'center' }}>
              {[0, 1, 2, 3].map(i => (
                <div key={i} style={{ flex: 1, maxWidth: 88, height: 64, borderRadius: 10, background: 'var(--bg-elevated, var(--bg-secondary))' }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Error / not-found state (after resolution attempt)
  if (!isOwn && resolveError) {
    const isNotFound = resolveError === 'not_found';
    if (isNotFound) {
      return (
        <div className="lg:pl-[240px] lg:pt-16">
          <NotFoundView
            title="Creator not found"
            message="This account does not exist or has been removed."
          />
        </div>
      );
    }
    return (
      <div className="lg:pl-[240px] lg:pt-16" style={{ minHeight: '100dvh', background: 'var(--bg-primary)', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', fontFamily: '-apple-system,system-ui,sans-serif' }}>
        <h1 style={S.srOnly}>Profile unavailable</h1>
        <div style={{ display: 'flex', alignItems: 'center', padding: 'calc(12px + env(safe-area-inset-top)) 16px 12px', borderBottom: '1px solid var(--border)' }}>
          <IBtn onClick={() => navigate(-1)}><BackIco color='var(--text-primary)' /></IBtn>
          <span style={{ flex: 1, textAlign: 'center', fontWeight: 600, fontSize: 15 }}>Profile</span>
          <div style={{ width: 44 }} />
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: '0 24px' }}>
          <span style={{ fontSize: 15, color: 'var(--text-muted)', textAlign: 'center' }}>
            Could not load profile. Check your connection.
          </span>
          <button style={{ padding: '10px 24px', background: 'var(--bg-elevated, var(--bg-secondary))', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, cursor: 'pointer' }} onClick={() => navigate(-1)}>Go back</button>
        </div>
      </div>
    );
  }

  /* ═══════════════════ RENDER ═══════════════════ */
  return (
    <div ref={pageRef} data-profile-scroll="true" className="lg:pl-[240px] lg:pt-16" style={{ ...S.page, background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>

      {/* topbar */}
      <div style={{...S.topbar, borderBottom: '1px solid var(--border)'}}>
        <IBtn onClick={() => navigate(-1)} ariaLabel="Go back"><BackIco color="var(--text-primary)" /></IBtn>
        <span style={{...S.tbTitle, color: 'var(--text-primary)'}}>
          @{isOwn ? (user?.username || user?.name) : (crUsername || crName)}
        </span>
        {isOwn ? (
          <IBtn onClick={() => navigate("/settings")} ariaLabel="Settings"><SettingsIco color="var(--text-primary)" /></IBtn>
        ) : (
          <IBtn onClick={() => setSheet("profileActions")} ariaLabel="Profile options">
            <MoreHorizontal size={22} color="var(--text-primary)" />
          </IBtn>
        )}
      </div>

      {actionToast && (
        <div
          role="status"
          style={{
            margin: '8px 16px 0',
            padding: '10px 14px',
            borderRadius: 12,
            background: '#1C1C22',
            border: '1px solid var(--border)',
            color: '#FFFFFF',
            fontSize: 13,
            fontWeight: 600,
            textAlign: 'center',
          }}
        >
          {actionToast}
        </div>
      )}

      <main style={S.scroll} aria-label="Creator profile">

        {/* ── hero ── */}
        <div style={{...S.hero, background: 'var(--bg-primary)', paddingTop: 24}}>

          {/* avatar */}
          <div style={{ position: "relative", marginBottom: 10 }}>
            {/* rank glow ring */}
            {!isLockedPrivateProfile && (
              <div style={{ ...S.rankRing, borderColor: rank.color, boxShadow: `0 0 12px ${rank.color}30` }} />
            )}
            <div
              style={{...S.picWrap, background: 'var(--bg-elevated, var(--bg-secondary))', cursor: isLockedPrivateProfile ? 'default' : 'pointer'}}
              onContextMenu={isLockedPrivateProfile ? undefined : (e) => { e.preventDefault(); setSheet("picOpts"); }}
              onTouchStart={isLockedPrivateProfile ? undefined : () => { lpTimer.current = setTimeout(() => setSheet("picOpts"), 520); }}
              onTouchEnd={isLockedPrivateProfile ? undefined : () => clearTimeout(lpTimer.current)}
              onMouseDown={isLockedPrivateProfile ? undefined : () => { lpTimer.current = setTimeout(() => setSheet("picOpts"), 520); }}
              onMouseUp={isLockedPrivateProfile ? undefined : () => clearTimeout(lpTimer.current)}
            >
              <DefaultAvatar
                size={84}
                src={resolveMediaUrl(displayUser?.profilePic || displayUser?.profile_pic)}
                creatorId={targetId}
                creatorName={crName || displayUser?.name}
              />
            </div>
            {isOwn && (
              <button
                type="button"
                aria-label="Edit profile photo"
                style={{...S.camDot, background: 'var(--bg-elevated, var(--bg-secondary))', border: '1px solid var(--border)'}}
                onClick={openEdit}
              ><CamIco color="var(--text-primary)" /></button>
            )}
          </div>

          {/* name + username */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <h1 style={{...S.dispName, color: 'var(--text-primary)'}}>
              {isOwn ? (user?.nickname || user?.name || "—") : (profileData?.name || crName)}
            </h1>
            {isVerified && (
              <CheckCircle2
                size={16}
                color="var(--accent-gold, #F59E0B)"
                fill="var(--accent-gold, #F59E0B)"
                className="text-white"
                aria-label="Verified creator"
                title="Verified creator"
              />
            )}
          </div>
          <span style={{...S.dispUser, color: 'var(--text-muted)'}}>
            @{isOwn ? (user?.username || "username") : (crUsername || crName)}
          </span>

          {/* rank pill */}
          {!isLockedPrivateProfile && (
            <div style={{ ...S.rankPill, borderColor: rank.color, color: 'var(--text-primary)', background: `${rank.color}14` }}>
              <StarTinyIco color={rank.color} />
              {rank.title} (Lv. {rank.level})
            </div>
          )}

          {/* bio + niche */}
          {displayUser?.bio && <p style={{...S.bio, color: 'var(--text-secondary)'}}>{displayUser.bio}</p>}
          {!isLockedPrivateProfile && (Array.isArray(displayUser?.niche) ? displayUser.niche.length > 0 : Boolean(String(displayUser?.niche || '').trim())) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
              {(Array.isArray(displayUser.niche)
                ? displayUser.niche
                : String(displayUser.niche)
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
              ).map((nicheItem) => (
                <NicheStrengthBadge key={nicheItem} niche={nicheItem} compact />
              ))}
            </div>
          )}

          {/* Link in bio */}
          {!isLockedPrivateProfile && (
            <div style={{ width: '100%', maxWidth: '400px' }}>
              <LinkInBio userId={targetId} isOwn={isOwn} />
            </div>
          )}

          {/* stats */}
          <div style={{...S.statsRow, background: 'var(--bg-elevated, var(--bg-secondary))', borderRadius: 12, padding: '12px', border: '1px solid var(--border)'}}>
            {!isLockedPrivateProfile && (
              <StatBox label="Posts" value={crPosts.length} color="var(--text-primary)" labelColor="var(--text-muted)" />
            )}
            <StatBox
              label="Followers"
              value={fmt(followerCount)}
              onClick={isLockedPrivateProfile ? undefined : () => openFollowSheet("followers")}
              border={!isLockedPrivateProfile}
              color="var(--text-primary)"
              labelColor="var(--text-muted)"
            />
            <StatBox
              label="Following"
              value={fmt(followingCount)}
              onClick={isLockedPrivateProfile ? undefined : () => openFollowSheet("following")}
              border
              color="var(--text-primary)"
              labelColor="var(--text-muted)"
            />
            {!isLockedPrivateProfile && (
              <StatBox label="Respects" value={fmt(totalResp)} border color="var(--text-primary)" labelColor="var(--text-muted)" />
            )}
          </div>

          {/* rank progress */}
          {!isLockedPrivateProfile && nextRank && (
            <div style={{...S.progWrap, background: 'var(--bg-elevated, var(--bg-secondary))', border: '1px solid var(--border)'}}>
              <div style={{...S.progTrack, background: 'var(--border)'}}>
                <div style={{ ...S.progFill, width: `${prog}%`, background: `linear-gradient(90deg, ${rank.color}, ${nextRank.color})` }} />
              </div>
              <span style={{...S.progLabel, color: 'var(--text-muted)'}}>
                {formatRespects(respectsNeeded)} more respects to <span style={{ color: 'var(--text-primary)', fontWeight: 'bold' }}>{nextRank.title}</span>
              </span>
            </div>
          )}

          {/* achievements and badges */}
          {!isLockedPrivateProfile && ((rank.level > 1) || (customBadges.length > 0)) && (
            <div style={{ width: '100%', marginTop: 20 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', marginLeft: 4 }}>Achievements & Badges</span>
              <div style={{ display: 'flex', gap: 10, marginTop: 8, overflowX: 'auto', paddingBottom: 6 }}>
                {LEVELS.slice(0, rank.level).map(lvl => (
                  <div key={lvl.level} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', background: 'var(--bg-elevated, var(--bg-secondary))', borderRadius: 12, padding: '10px 14px', flexShrink: 0, border: '1px solid var(--border)', boxShadow: 'var(--shadow-sm)' }}>
                    <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', background: lvl.gradient, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>{lvl.title}</span>
                    <span style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>Level {lvl.level}</span>
                  </div>
                ))}
                {customBadges.map((badge, idx) => (
                  <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', background: 'var(--bg-elevated, var(--bg-secondary))', borderRadius: 12, padding: '10px 14px', flexShrink: 0, border: '1px solid var(--border)' }}>
                    <span style={{ fontSize: 20, marginBottom: 4 }}>{badge.icon || '🏆'}</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-primary)' }}>{badge.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* action buttons */}
          <div style={S.actRow}>
            {isOwn ? (
              <>
                <button style={{ ...S.actBtn, ...S.actPrimary }} onClick={openEdit}>
                  <EditIco /> Edit profile
                </button>
                <button style={{ ...S.actBtn, ...S.actSecondary }} onClick={() => setSheet("share")}>
                  <ShareIco color="var(--text-primary)" /> Share
                </button>
                <button type="button" aria-label="Show profile QR code" style={{ ...S.actBtn, ...S.actSecondary, flex: "none", padding: "0 14px" }}
                  onClick={() => setSheet("qr")}>
                  <QRView userId={profileUrl(user?.username || user?.id)} size={24} />
                </button>
              </>
            ) : (
              <>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  disabled={isFollowingLoading}
                  aria-pressed={isFollowing || requestPending}
                  aria-busy={isFollowingLoading}
                  aria-label={isFollowing ? 'Unfollow' : requestPending ? 'Cancel follow request' : 'Follow'}
                  style={{
                    ...S.actBtn,
                    minHeight: 44,
                    background: (isFollowing || requestPending) ? "var(--bg-elevated, var(--bg-secondary))" : "var(--primary-btn, var(--primary))",
                    border: (isFollowing || requestPending) ? "1px solid var(--border)" : "none",
                    color: (isFollowing || requestPending) ? "var(--text-primary)" : "#ffffff",
                    flex: 1,
                    opacity: isFollowingLoading ? 0.7 : 1
                  }}
                  onClick={handleFollowToggle}
                >
                  {isFollowingLoading
                    ? "Please wait..."
                    : isFollowing
                      ? "Following"
                      : requestPending
                        ? "Requested"
                        : "Follow"}
                </motion.button>
                {!isLockedPrivateProfile && (
                  <button type="button" style={{ ...S.actBtn, ...S.actSecondary }}
                    onClick={() => setSheet("share")}>
                    <ShareIco color="var(--text-primary)" /> Share
                  </button>
                )}
              </>
            )}
          </div>

          <div style={{ width: '100%', display: 'flex', justifyContent: 'center', marginTop: 10 }}>
            <Link
              to="/explore"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                minHeight: 36,
                padding: '0 14px',
                borderRadius: 9999,
                border: '1px solid var(--border)',
                color: 'var(--text-secondary)',
                fontSize: 12,
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              Explore creators &amp; topics
            </Link>
          </div>

          {!isOwn && followError && (
            <div
              role="alert"
              style={{
                width: '100%',
                marginTop: 10,
                padding: '10px 14px',
                borderRadius: 12,
                border: '1px solid var(--border)',
                background: 'var(--bg-elevated, var(--bg-secondary))',
                color: 'var(--error, #FF3B30)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                fontSize: 13,
              }}
            >
              <span>{followError.message}</span>
              {followError.canRetry && (
                <button
                  type="button"
                  onClick={handleFollowToggle}
                  style={{
                    minHeight: 44,
                    minWidth: 44,
                    padding: '0 14px',
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* star friends */}
          {!isLockedPrivateProfile && isOwn && starFriends.length > 0 && (
            <div style={S.starRow} onClick={() => setSheet("starred")}>
              <div style={{ display: "flex" }}>
                {starFriends.map((f, i) => (
                  <div key={f.id || i} style={{
                    ...S.sfAv, background: f.bg || 'var(--primary)',
                    marginLeft: i > 0 ? -8 : 0, zIndex: 5 - i,
                  }}>
                    {f.name ? f.name.charAt(0) : '?'}
                  </div>
                ))}
              </div>
              <span style={S.sfLabel}>
                Star friends · {starFriends.slice(0, 2).map((f) => (f.name || '').split(" ")[0]).join(", ")}
              </span>
              <ChevIco />
            </div>
          )}
        </div>

        {isLockedPrivateProfile ? (
          <section
            aria-label="Private account"
            data-testid="private-account-banner"
            style={{
              margin: '20px 16px 0',
              padding: '28px 20px',
              borderRadius: 16,
              background: 'var(--bg-elevated, var(--bg-secondary))',
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 10,
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Lock size={22} aria-hidden="true" color="var(--text-primary)" />
            </div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
              This account is private
            </h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', maxWidth: 280, lineHeight: 1.5 }}>
              Follow this account to see their posts, reels, and activity.
            </p>
          </section>
        ) : (
          <>
        {/* ── featured posts ── */}
        {featuredPostIds.length > 0 && (
          <div style={{ padding: '16px', background: 'var(--bg-secondary)', borderTop: '0.5px solid var(--border)', borderBottom: '0.5px solid var(--border)' }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8, display: 'block' }}>Featured</span>
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 8 }}>
              {crPosts.filter(p => displayUser.featuredPosts.includes(p.id)).map((fp) => {
                const { src: thumbSrc, fallbackSrc: thumbFallback, videoSrc: featVid } = getPostThumbSources(fp);
                const ctFeat = determineContentType(fp);

                return (
                  <div
                    key={`feat-${fp.id}`}
                    onClick={() => handleOpenProfilePost(fp, allPostsSorted)}
                    style={{ width: 120, height: 160, borderRadius: 12, flexShrink: 0, overflow: 'hidden', position: 'relative', cursor: 'pointer', background: 'var(--bg-elevated, var(--bg-primary))' }}
                  >
                    {ctFeat === 'video' || featVid ? (
                      <MediaThumb
                        kind="post"
                        src={thumbSrc}
                        fallbackSrc={thumbFallback}
                        videoSrc={featVid}
                        alt=""
                        loading="lazy"
                        className="w-full h-full"
                        style={{ aspectRatio: 'auto' }}
                      />
                    ) : thumbSrc ? (
                      <SafeImage
                        src={thumbSrc}
                        alt={fp.caption || ''}
                        transformWidth={240}
                        loading="lazy"
                        showSkeleton={false}
                        fallback={<div style={S.cellBg}><ImgIco /></div>}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <div style={S.cellBg}><ImgIco /></div>
                    )}
                    <div style={{ position: 'absolute', bottom: 6, left: 6, display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.6)', padding: '2px 6px', borderRadius: 8 }}>
                      <PlayIco width={10} height={10} />
                      <span style={{ color: '#fff', fontSize: 10, fontWeight: 700 }}>{fmt(fp.totalRespects ?? fp.stats?.totalRespects ?? 0)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── post grid ── */}
        <div style={S.gridSection}>
          <div style={S.gridTabRow} role="tablist" aria-label="Profile content tabs">
            {[
              { id: "all",       label: "All",       count: allPostsSorted.length },
              { id: "reels",     label: "Reels",     count: reelPosts.length },
              { id: "theatre",   label: "Theatre",   count: theatrePosts.length },
              { id: "photos",    label: "Photos",    count: imgPosts.length },
              { id: "text",      label: "Text",      count: textPosts.length },
              { id: "respected", label: "Respected", count: respectedPosts.length },
            ].map((t) => {
              const isActive = gridTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`profile-tab-${t.id}`}
                  style={{
                    ...S.gridTab,
                    color: isActive ? "var(--text-primary)" : "var(--text-muted)",
                    borderBottom: isActive ? "2px solid #FF073A" : "2px solid transparent",
                  }}
                  onClick={() => setGridTab(t.id)}
                >
                  <span>{t.label}</span>
                  {t.count > 0 && <span style={S.tabBadge}>{t.count}</span>}
                </button>
              );
            })}
          </div>

          <div style={S.grid}>
            {gridTab === "respected" && respectedLoading ? (
              <div style={S.noContent} role="status">
                <span style={S.noTxt}>Loading respected posts...</span>
              </div>
            ) : gridData.length === 0 ? (
              <div style={S.noContent}>
                <span style={S.noTxt}>
                  {gridTab === "all" ? "No posts yet"
                   : gridTab === "reels" ? "No reels yet"
                   : gridTab === "theatre" ? "No theatre videos yet"
                   : gridTab === "photos" ? "No photos yet"
                   : gridTab === "text" ? "No text posts yet"
                   : "No respected posts yet"}
                </span>
                {isOwn && gridTab !== "respected" && (
                  <button
                    type="button"
                    onClick={() => navigate('/upload')}
                    style={{
                      marginTop: 14,
                      minHeight: 44,
                      padding: '0 20px',
                      borderRadius: 9999,
                      border: 'none',
                      background: 'var(--primary-btn, #FF073A)',
                      color: '#FFFFFF',
                      fontSize: 14,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Create your first post
                  </button>
                )}
              </div>
            ) : (
              gridData.map((post, i) => {
                const ct = determineContentType(post);
                const { src: thumbSrc, fallbackSrc: thumbFallback, videoSrc } = getPostThumbSources(post);

                return (
                  <div
                    key={post.id}
                    style={S.cell}
                    data-testid={`profile-grid-cell-${post.id}`}
                    onClick={() => handleOpenProfilePost(post)}
                  >
                    {ct === 'video' ? (
                      <MediaThumb
                        kind="post"
                        src={thumbSrc}
                        fallbackSrc={thumbFallback}
                        videoSrc={videoSrc}
                        alt=""
                        loading="lazy"
                        className="w-full h-full"
                        style={{ aspectRatio: 'auto' }}
                      />
                    ) : (ct === 'image' || ct === 'carousel' || ct === 'photo') && thumbSrc ? (
                      <SafeImage
                        src={thumbSrc}
                        alt={post.caption || ''}
                        transformWidth={400}
                        loading="lazy"
                        showSkeleton={false}
                        fallback={<div style={{ ...S.cellBg, background: CELL_BG[i % CELL_BG.length] }}><ImgIco /></div>}
                        style={S.cellMedia}
                      />
                    ) : ct === 'text' ? (
                      <div style={{ ...S.cellBg, background: 'var(--bg-elevated, var(--bg-secondary))', flexDirection: 'column', padding: '8px', overflow: 'hidden' }}>
                        <span style={{ color: 'var(--text-primary)', fontSize: 11, lineHeight: 1.4, textAlign: 'center', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', wordBreak: 'break-word' }}>
                          {post.text_body || post.content?.text || post.caption || post.overlayText || ''}
                        </span>
                      </div>
                    ) : (
                      <div style={{ ...S.cellBg, background: CELL_BG[i % CELL_BG.length] }}>
                        {gridTab === "reels" || gridTab === "theatre" ? <PlayIco /> : <ImgIco />}
                      </div>
                    )}
                    <div style={S.cellOv}>
                      <div style={S.cellStats}>
                        <EyeTinyIco />
                        <span style={S.cStat}>{fmt(post.watchCount ?? post.views ?? post.stats?.views ?? 0)}</span>
                        <HandTinyIco />
                        <span style={S.cStat}>{fmt(post.totalRespects ?? post.stats?.totalRespects ?? 0)}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div style={{ height: 80 }} />
          </>
        )}
      </main>

      {/* ══════════ EDIT PROFILE ══════════ */}
      {sheet === "edit" && (
        <Ov onClose={() => setSheet(null)}>
          <div style={S.hdl} />
          <div style={S.shHdr}>
            <span style={S.shTitle}>Edit Profile</span>
            <button type="button" style={{ ...S.saveBtn, opacity: isSaving ? 0.7 : 1 }} onClick={saveEdit} disabled={isSaving}>
              {isSaving ? "Saving..." : "Save"}
            </button>
          </div>

          {/* avatar in edit */}
          <div style={S.editAvRow}>
            {ePic ? (
              <DefaultAvatar size={60} src={ePic} />
            ) : (
              <DefaultAvatar size={60} src={user?.profilePic || user?.profile_pic} />
            )}
            <button type="button" style={S.chgPhotoBtn} onClick={() => fileInputRef.current?.click()}>
              Change photo
            </button>
            <input type="file" ref={fileInputRef} hidden accept="image/jpeg, image/png, image/webp" onChange={handleAvatarChange} />
          </div>

          <div style={S.editScroll}>
            <Sec label="Public Info">
              <Fld label="Name">
                <input style={S.inp} value={eN}
                  onChange={(e) => setEN(e.target.value)} placeholder="Full name" />
              </Fld>
              <Fld label="Username">
                <div style={S.pfxWrap}>
                  <span style={S.pfx}>@</span>
                  <input style={S.inpFlat} value={eU}
                    onChange={(e) => {
                      setEU(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ""));
                      setUErr("");
                    }}
                    placeholder="username" />
                </div>
                {uErr && <span style={S.errTxt}>{uErr}</span>}
              </Fld>
              <Fld label="Nickname (shown as display name)">
                <input style={S.inp} value={eNk}
                  onChange={(e) => setENk(e.target.value)} placeholder="Optional display nickname" />
              </Fld>
              <Fld label="Bio">
                <textarea style={S.ta} rows={3}
                  value={eBio}
                  onChange={(e) => setEBio(e.target.value.slice(0, 150))}
                  placeholder="Tell people about yourself" />
                <span style={S.cc}>{eBio.length}/150</span>
              </Fld>
              <Fld label="Niche / Category">
                <div style={S.nicheGrid}>
                  {NICHES.map((n) => (
                    <button key={n} type="button"
                      style={{
                        ...S.nichBtn,
                        background: eNi === n ? "var(--primary)" : "var(--bg-primary)",
                        borderColor: eNi === n ? "var(--primary)" : "var(--border)",
                        color: eNi === n ? "#ffffff" : "var(--text-primary)",
                      }}
                      onClick={() => setENi(eNi === n ? "" : n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </Fld>
            </Sec>

            <Sec label="Personal Info">
              <Fld label="City">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input style={{ ...S.inp, flex: 1 }} value={eCi}
                    onChange={(e) => setECi(e.target.value)} placeholder="Your city" />
                  <button type="button" onClick={detectLocation} style={{ background: 'var(--bg-primary)', border: '1px solid var(--border)', padding: '12px 14px', borderRadius: 12, cursor: 'pointer', fontSize: 13, fontWeight: '600', color: 'var(--primary)' }}>
                    Detect
                  </button>
                </div>
              </Fld>
              <Fld label="Birthday">
                <input type="date" style={S.inp} value={eBD}
                  onChange={(e) => setEBD(e.target.value)} />
              </Fld>
              <Fld label="Email (login)">
                <input style={{ ...S.inp, color: "var(--text-muted)", background: "var(--bg-primary)" }}
                  value={user?.email || ""} disabled />
                <span style={S.hintTxt}>Change in Settings → Account</span>
              </Fld>
            </Sec>

            <Sec label="Accounts on this device">
              <div style={S.accsWrap}>
                <div style={S.accRow}>
                  <DefaultAvatar size={34} src={user?.profilePic || user?.profile_pic} />
                  <div style={{ flex: 1 }}>
                    <span style={S.accName}>{user?.name}</span>
                    <span style={S.accSub}>@{user?.username} · Drandee</span>
                  </div>
                  <span style={S.accActive}>Active</span>
                </div>
                <button type="button" style={S.addAccBtn} onClick={() => { setSheet(null); navigate('/settings'); }}>
                  <PlusSmIco /> Add account
                </button>
              </div>
            </Sec>

            <div style={{ height: 24 }} />
          </div>
        </Ov>
      )}

      {/* ══════════ SHARE PROFILE ══════════ */}
      {sheet === "share" && (
        <Ov onClose={() => setSheet(null)}>
          <div style={S.hdl} />
          <span style={S.shTitle}>Share profile</span>
          {copied && (
            <div style={S.toast}><ChkIco /> Link copied!</div>
          )}
          <div style={S.shareGrid}>
            {[
              { label: "WhatsApp",  platform: "whatsapp",  color: "#25D366", icon: <WAIcon /> },
              { label: "Instagram", platform: "instagram", color: "#E4405F", icon: <IGIcon /> },
              { label: "X",         platform: "twitter",   color: "var(--text-primary)", icon: <XIcon />, monochrome: true },
              { label: "Telegram",  platform: "telegram",  color: "#26A5E4", icon: <TGIcon /> },
            ].map((s) => (
              <button
                key={s.label}
                type="button"
                aria-label={`Share via ${s.label}`}
                style={{ ...S.shrOpt, minWidth: 44, minHeight: 44 }}
                onClick={() => doShare(s.platform)}
              >
                <div
                  style={{
                    ...S.shrIco,
                    background: s.monochrome ? "var(--bg-primary)" : `${s.color}16`,
                    borderColor: s.monochrome ? "var(--border)" : `${s.color}30`,
                    color: s.color,
                  }}
                >
                  {s.icon}
                </div>
                <span style={S.shrLabel}>{s.label}</span>
              </button>
            ))}
          </div>
          <button type="button" aria-label="Copy link" style={{ ...S.cpRow, minHeight: 44 }} onClick={() => doShare("copy")}>
            <LinkIco />
            <span style={S.cpUrl}>{SITE_HOST}/u/{user?.username || user?.id}</span>
            <span style={{ ...S.cpBtn, color: copied ? "#1D9E75" : "var(--primary)" }}>
              {copied ? "Copied" : "Copy"}
            </span>
          </button>
          <div style={{ display: "flex", justifyContent: "center", padding: "8px 0 12px" }}>
            <button type="button" style={S.qrHintBtn} onClick={() => setSheet("qr")}>
              <QRView userId={profileUrl(user?.username || user?.id)} size={20} /> <span style={{ marginLeft: 6 }}>Show QR code</span>
            </button>
          </div>
        </Ov>
      )}

      {/* ══════════ QR CODE ══════════ */}
      {sheet === "qr" && (
        <Ov onClose={() => setSheet(null)}>
          <div style={S.hdl} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px 4px' }}>
            <span style={S.shTitle}>Your QR code</span>
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              aria-label="Scan a QR Code"
              title="Scan QR Code"
              style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', padding: 6, display: 'flex', alignItems: 'center' }}
            >
              <ScanLine size={24} />
            </button>
          </div>
          <p style={S.qrSub}>Scan to open this profile instantly — unique to your account</p>
          <div style={S.qrWrap}>
            <div className="flex flex-col items-center">
              <DrandeeWordmark className="text-2xl mb-4" showGradient={true} />
              <QRView userId={profileUrl(user?.username || user?.id)} size={200} />
              <div style={{marginTop: 12, fontSize: 14, color: 'var(--text-muted)', fontWeight: 500}}>Scan to view this profile</div>
            </div>
          </div>
          <div style={S.qrInfo}>
            <DefaultAvatar size={38} src={user?.profilePic || user?.profile_pic} />
            <div>
              <span style={S.qrName}>{user?.name}</span>
              <span style={S.qrUser}>
                {user?.username ? `@${user.username}` : <span className="text-[#00F0FF]">Choose username</span>}
              </span>
            </div>
          </div>
          <div style={S.qrFoot}>
            <span style={S.qrFootTxt}>{SITE_HOST}/u/{user?.username}</span>
          </div>
        </Ov>
      )}

      {/* ══════════ FOLLOWERS / FOLLOWING ══════════ */}
      {(sheet === "followers" || sheet === "following") && !isLockedPrivateProfile && (
        <FollowersModal
          mode={sheet}
          userId={targetId}
          currentUserId={user?.id}
          onClose={() => setSheet(null)}
          fetchList={(uid, mode, limit, offset) => {
            const fn = mode === "followers" ? getFollowersList : getFollowingList;
            return fn(uid, undefined, limit, offset);
          }}
          onFollowToggle={isOwn ? undefined : (uid, currentlyFollowing) => {
            if (currentlyFollowing) {
              fetch(`/api/user/follow/${uid}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } }).catch(() => {});
            } else {
              fetch(`/api/user/follow/${uid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' } }).catch(() => {});
            }
          }}
          onRemoveFollower={isOwn ? handleRemoveFollower : undefined}
          followingIds={user?.following || []}
        />
      )}

      {/* ══════════ STAR FRIENDS ══════════ */}
      {sheet === "starred" && (
        <Ov onClose={() => setSheet(null)}>
          <div style={S.hdl} />
          <span style={S.shTitle}>Star friends</span>
          <p style={S.qrSub}>Your top connections — people you interact with most</p>
          <div style={S.listWrap}>
            {starFriends.length === 0 ? (
              <div style={{ padding: "32px 20px", textAlign: "center", color: "#888", fontSize: 14 }}>
                No star friends yet
              </div>
            ) : (
              starFriends.map((f, i) => (
                <div
                  key={f.id || i}
                  style={S.uRow}
                  onClick={() => { if (f.id) { setSheet(null); navigate(`/profile/${f.id}`); } }}
                  onMouseEnter={(e) => e.currentTarget.style.background = 'var(--border-light)'}
                  onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                >
                  <DefaultAvatar size={44} src={f.profilePic || f.profile_pic} name={f.name || 'User'} />
                  <div style={S.uInfo}>
                    <span style={S.uName}>{f.name || 'Friend'}</span>
                    <span style={{ ...S.uSub, color: "var(--accent-gold, #F59E0B)" }}>★ #{i + 1} Star friend</span>
                  </div>
                  <ChevIco />
                </div>
              ))
            )}
          </div>
        </Ov>
      )}

      {/* ══════════ PROFILE MORE ACTIONS (OTHER USERS) ══════════ */}
      {sheet === "profileActions" && (
        <Ov onClose={() => setSheet(null)}>
          <div style={S.hdl} />
          <div style={S.shHdr}>
            <span style={S.shTitle}>@{crUsername || crName}</span>
            <button type="button" style={{ ...S.chgPhotoBtn, color: 'var(--text-muted)' }} onClick={() => setSheet(null)}>Close</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', padding: '8px 16px 16px', gap: 6 }}>
            <button
              type="button"
              style={{ ...S.actBtn, ...S.actSecondary, justifyContent: 'flex-start', padding: '0 16px', width: '100%' }}
              onClick={() => setSheet("share")}
            >
              Share profile
            </button>
            <button
              type="button"
              style={{ ...S.actBtn, ...S.actSecondary, justifyContent: 'flex-start', padding: '0 16px', width: '100%' }}
              onClick={() => {
                doShare("copy");
                setActionToast("Profile link copied");
                setTimeout(() => setActionToast(""), 2000);
                setSheet(null);
              }}
            >
              Copy profile link
            </button>
            <button
              type="button"
              style={{ ...S.actBtn, ...S.actSecondary, justifyContent: 'flex-start', padding: '0 16px', width: '100%', color: '#FF073A' }}
              onClick={handleBlockCreator}
            >
              {userBlocked ? `Unblock @${crUsername || 'creator'}` : `Block @${crUsername || 'creator'}`}
            </button>
            <button
              type="button"
              style={{ ...S.actBtn, ...S.actSecondary, justifyContent: 'flex-start', padding: '0 16px', width: '100%', color: '#FF073A' }}
              onClick={handleReportCreator}
            >
              Report @{crUsername || 'creator'}
            </button>
          </div>
        </Ov>
      )}

      {/* ══════════ PIC OPTIONS ══════════ */}
      {sheet === "picOpts" && (
        <Ov onClose={() => setSheet(null)}>
          <div style={S.hdl} />
          <button type="button" style={S.picOpt} onClick={() => setSheet("viewPic")}>
            View Profile Photo
          </button>
          {isOwn && (
            <>
              <button type="button" style={S.picOpt} onClick={() => quickPicRef.current?.click()}>
                Change Photo
              </button>
              <input type="file" ref={quickPicRef} hidden accept="image/jpeg, image/png, image/webp" onChange={quickChangePhoto} />
            </>
          )}
          <button type="button" style={{ ...S.picOpt, color: "var(--text-muted)" }}
            onClick={() => setSheet(null)}>
            Cancel
          </button>
        </Ov>
      )}

      {/* ══════════ VIEW PROFILE PHOTO ══════════ */}
      {sheet === "viewPic" && (
        <Ov onClose={() => setSheet(null)}>
          <div style={S.hdl} />
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '20px 0 10px', width: '100%' }}>
            <DefaultAvatar size={220} src={resolveMediaUrl(displayUser?.profilePic || displayUser?.profile_pic)} />
            <div style={{ marginTop: 32, width: '100%', padding: '0 20px' }}>
               <button type="button" style={{ ...S.saveBtn, width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, padding: '14px', borderRadius: 14 }} onClick={() => { setSheet(null); doShare("copy"); }}>
                 <SharePfIco color="#fff" />
                 <span style={{ fontSize: 16, fontWeight: '600' }}>Share Profile</span>
               </button>
            </div>
          </div>
        </Ov>
      )}

      {isScannerOpen && (
        <ErrorBoundary variant="route">
          <Suspense fallback={null}>
            <QRScannerOverlay
              onClose={() => setIsScannerOpen(false)}
              onSuccess={(scannedProfileId) => {
                setIsScannerOpen(false);
                setSheet(null);
                navigate(`/profile/${scannedProfileId}`);
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
};

/* ─── helpers ───────────────────────────────────────── */
const Ov = ({ children, onClose }) => (
  <div style={S.ov} onClick={onClose}>
    <div style={S.shWrap} onClick={(e) => e.stopPropagation()}>
      {children}
    </div>
  </div>
);

const IBtn = ({ children, onClick, ariaLabel }) => (
  <button type="button" style={S.iBtn} onClick={onClick} aria-label={ariaLabel}>{children}</button>
);

const Sec = ({ label, children }) => (
  <div style={S.sec}>
    <span style={S.secLbl}>{label}</span>
    {children}
  </div>
);

const Fld = ({ label, children }) => (
  <div style={S.fld}>
    <label style={S.fldLbl}>{label}</label>
    {children}
  </div>
);

const StatBox = ({ label, value, onClick, border, color, labelColor }) => {
  const isInteractive = typeof onClick === 'function';
  if (isInteractive) {
    return (
      <button
        type="button"
        style={{
          ...S.statBox,
          background: 'transparent',
          border: 'none',
          borderLeft: border ? "1px solid var(--border)" : "none",
        }}
        onClick={onClick}
      >
        <span style={{...S.statN, color: color || "var(--text-primary)"}}>{value}</span>
        <span style={{...S.statL, color: labelColor || "var(--text-muted)"}}>{label}</span>
      </button>
    );
  }
  return (
    <div style={{ ...S.statBox, cursor: "default", borderLeft: border ? "1px solid var(--border)" : "none" }}>
      <span style={{...S.statN, color: color || "var(--text-primary)"}}>{value}</span>
      <span style={{...S.statL, color: labelColor || "var(--text-muted)"}}>{label}</span>
    </div>
  );
};

/* ─── constants ─────────────────────────────────────── */
const CELL_BG = [
  "#0c0820","#080d1a","#0a1408","#120808","#0a0c08",
  "#08100a","#100c08","#080a10","#0c0808",
];

/* ─── icons ─────────────────────────────────────────── */
const si = (d, w = 20, c = "rgba(255,255,255,0.7)") => (
  <svg width={w} height={w} viewBox="0 0 24 24" fill="none">
    <path d={d} stroke={c} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const BackIco = ({ color = "#fff" }) => (
  <svg width="24" height="24" fill="none" viewBox="0 0 24 24">
    <path stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 18l-6-6 6-6"/>
  </svg>
);
const SettingsIco = ({ color = "#fff" }) => (
  <svg width="24" height="24" fill="none" viewBox="0 0 24 24">
    <path stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15a3 3 0 100-6 3 3 0 000 6z"/>
    <path stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/>
  </svg>
);
const CamIco = ({ color = "#fff" }) => (
  <svg width="18" height="18" fill="none" viewBox="0 0 24 24">
    <path stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/>
    <circle cx="12" cy="13" r="4" stroke={color} strokeWidth="2"/>
  </svg>
);
const ShareIco = ({ color = "#fff" }) => (
  <svg width="20" height="20" fill="none" viewBox="0 0 24 24">
    <circle cx="18" cy="5" r="3" stroke={color} strokeWidth="2"/>
    <circle cx="6" cy="12" r="3" stroke={color} strokeWidth="2"/>
    <circle cx="18" cy="19" r="3" stroke={color} strokeWidth="2"/>
    <path stroke={color} strokeWidth="2" d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>
  </svg>
);
const EditIco = ({ color = "#fff" }) => (
  <svg width="20" height="20" fill="none" viewBox="0 0 24 24">
    <path stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/>
    <path stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
  </svg>
);

const StarTinyIco = ({ color = "#fff" }) => (
  <svg width="12" height="12" fill="none" viewBox="0 0 24 24">
    <polygon stroke={color} strokeLinejoin="round" strokeWidth="2" points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

const ChevIco      = () => si("M9 18L15 12L9 6", 16, "var(--text-muted)");
const LinkIco      = () => si("M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71", 14, "var(--text-muted)");
const ChkIco       = () => si("M20 6L9 17l-5-5", 14, "#1D9E75");
const PlayIco      = () => si("M6 4L20 12L6 20V4Z", 22, "var(--text-muted)");
const ImgIco       = () => si("M21 19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3l2-3h4l2 3h3a2 2 0 0 1 2 2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", 22, "var(--text-muted)");
const EyeTinyIco   = () => <svg width="11" height="11" viewBox="0 0 24 24" fill="none"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="rgba(255,255,255,0.6)" strokeWidth="2"/><circle cx="12" cy="12" r="3" stroke="rgba(255,255,255,0.6)" strokeWidth="2"/></svg>;
const HandTinyIco  = () => <svg width="11" height="11" viewBox="0 0 24 24" fill="none"><path d="M7 11v8a1 1 0 0 0 1 1h7.5a2.5 2.5 0 0 0 2.45-2L19 13.5a1.5 1.5 0 0 0-1.5-1.8h-3.6l.5-3A2 2 0 0 0 12.4 6.3L9 11H7zM3 11h4v9H3v-9z" stroke="rgba(255,255,255,0.6)" strokeWidth="2" strokeLinecap="round"/></svg>;
const PlusSmIco    = () => si("M12 5v14M5 12h14", 15, "var(--primary)");
const SharePfIco   = ({ color }) => si("M15 5L20 10M20 10L15 15M20 10H9C6.79 10 5 11.79 5 14V19", 22, color);

/* ─── styles ─────────────────────────────────────────── */
const S = {
  page:     { background:"var(--bg-primary)", height:"100dvh", overflowY:"auto", overflowX:"hidden", WebkitOverflowScrolling:"touch", color:"var(--text-primary)", fontFamily:"-apple-system,system-ui,sans-serif" },
  topbar:   { display:"flex", alignItems:"center", justifyContent:"space-between", padding:"calc(12px + env(safe-area-inset-top)) 16px 8px", position:"sticky", top:0, background:"var(--bg-primary)", zIndex:50, borderBottom:"1px solid var(--border)" },
  tbTitle:  { fontSize:15, fontWeight:"600", color:"var(--text-primary)", letterSpacing:"0.2px" },
  iBtn:     { width:44, height:44, background:"none", border:"none", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", padding:0 },
  scroll:   { paddingBottom:"calc(env(safe-area-inset-bottom) + 80px)" },
  notFound: { display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:16, minHeight:"60vh" },
  notFoundTxt:{ fontSize:14, color:"var(--text-muted)" },
  goBack:   { background:"var(--bg-elevated, var(--bg-secondary))", border:"1px solid var(--border)", borderRadius:10, padding:"9px 20px", color:"var(--text-primary)", fontSize:13, cursor:"pointer" },

  hero:     { display:"flex", flexDirection:"column", alignItems:"center", padding:"10px 20px 14px", background: 'var(--bg-primary)', paddingTop: 24 },
  rankRing: { position:"absolute", inset:-5, borderRadius:"50%", border:"2.5px solid", pointerEvents:"none", zIndex:0 },
  picWrap:  { position:"relative", zIndex:1, cursor:"pointer", background: 'var(--bg-elevated, var(--bg-secondary))', borderRadius: '50%' },
  camDot:   { position:"absolute", bottom:0, right:-2, width:24, height:24, borderRadius:"50%", background:"var(--bg-elevated, var(--bg-secondary))", border:"1px solid var(--border)", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", zIndex:2 },
  dispName: { fontSize:18, fontWeight:"600", color:"var(--text-primary)", margin:0, marginTop:10, lineHeight:"inherit" },
  srOnly:   { position:"absolute", width:1, height:1, margin:-1, padding:0, overflow:"hidden", clip:"rect(0, 0, 0, 0)", whiteSpace:"nowrap", border:0 },
  dispUser: { fontSize:13, color:"var(--text-muted)", marginTop:2 },
  rankPill: { display:"flex", alignItems:"center", gap:5, borderRadius:20, border:"1px solid", padding:"4px 11px", marginTop:9, fontSize:12, fontWeight:"500" },
  bio:      { fontSize:13, color:"var(--text-secondary)", textAlign:"center", marginTop:9, lineHeight:"1.55", maxWidth:280 },
  nicheBadge:{ fontSize:11, color:"var(--text-primary)", background:"var(--bg-elevated, var(--bg-secondary))", borderRadius:10, padding:"3px 10px", marginTop:7 },
  statsRow: { display:"flex", width:"100%", background:"var(--bg-elevated, var(--bg-secondary))", border:"1px solid var(--border)", borderRadius:14, overflow:"hidden", marginTop:14 },
  statBox:  { flex:1, display:"flex", flexDirection:"column", alignItems:"center", padding:"12px 6px", cursor:"pointer" },
  statN:    { fontSize:18, fontWeight:"600", color:"var(--text-primary)", lineHeight:1 },
  statL:    { fontSize:10, color:"var(--text-muted)", marginTop:3, letterSpacing:"0.3px" },
  progWrap: { width:"100%", marginTop:12, background: 'var(--bg-elevated, var(--bg-secondary))', border: '1px solid var(--border)', borderRadius: 8, padding: 8 },
  progTrack:{ height:4, background:"var(--border)", borderRadius:2, overflow:"hidden" },
  progFill: { height:"100%", borderRadius:2, transition:"width 0.6s" },
  progLabel:{ fontSize:10, color:"var(--text-muted)", marginTop:6, display:"block", textAlign:"center" },
  actRow:   { display:"flex", gap:10, marginTop:16, width:"100%", justifyContent:"center" },
  actBtn:   { display:"flex", alignItems:"center", justifyContent:"center", gap:6, height:44, borderRadius:24, fontSize:14, fontWeight:"600", cursor:"pointer", flex:1, transition: "all 0.2s ease" },
  actPrimary:{ background:"var(--primary-btn, var(--primary))", border:"none", color:"#fff", boxShadow: "var(--glow-subtle)" },
  actSecondary:{ background:"var(--bg-elevated, var(--bg-secondary))", border:"1px solid var(--border)", color:"var(--text-primary)" },
  starRow:  { display:"flex", alignItems:"center", gap:10, padding:"10px 14px", background:"var(--bg-elevated, var(--bg-secondary))", border:"1px solid var(--border)", borderRadius:12, marginTop:12, cursor:"pointer", width:"100%" },
  sfAv:     { width:26, height:26, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:10, fontWeight:"600", color:"#fff", border:"1.5px solid var(--bg-primary)", position:"relative" },
  sfLabel:  { flex:1, fontSize:12, color:"var(--text-muted)", fontWeight:"500" },

  gridSection:{ marginTop:16 },
  gridTabRow: { display:"flex", borderBottom:"1px solid var(--border)", padding:"0 8px", position: "relative", overflowX:"auto", WebkitOverflowScrolling:"touch", scrollbarWidth:"none" },
  gridTab:    { flex:"1 0 auto", minWidth:64, display:"flex", alignItems:"center", justifyContent:"center", gap:6, fontSize:13, fontWeight:"600", background:"none", border:"none", padding:"12px 10px", cursor:"pointer", whiteSpace:"nowrap", transition: "color 0.2s ease" },
  tabBadge:   { fontSize:10, background:"var(--bg-elevated, var(--bg-secondary))", color:"var(--text-secondary)", borderRadius:10, padding:"2px 6px" },
  grid:       { display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:"2px" },
  cell:       { aspectRatio:"1", position:"relative", cursor:"pointer", overflow:"hidden", background: "var(--bg-elevated, var(--bg-secondary))" },
  cellMedia:  { position:"absolute", inset:0, width:"100%", height:"100%", objectFit:"cover" },
  cellBg:     { width:"100%", height:"100%", display:"flex", alignItems:"center", justifyContent:"center" },
  cellOv:     { position:"absolute", bottom:0, left:0, right:0, background:"linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 100%)", padding:"6px", display:"flex", alignItems:"center", justifyContent:"flex-end", gap:8 },
  cellRank:   { fontSize:11, color:"var(--accent-gold, #F59E0B)", fontWeight:"700", marginBottom:2 },
  cellStats:  { display:"flex", alignItems:"center", gap:4 },
  cStat:      { fontSize:10, color:"#fff", fontWeight:700, lineHeight:1 },
  noContent:  { gridColumn:"1/-1", padding:"40px 16px", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", textAlign:"center" },
  noTxt:      { fontSize:14, color:"var(--text-muted)", fontWeight: "500" },

  ov:     { position:"fixed", inset:0, background:"rgba(0,0,0,0.55)", zIndex:200, display:"flex", alignItems:"flex-end" },
  shWrap: { background:"var(--bg-elevated, var(--bg-primary))", borderRadius:"24px 24px 0 0", width:"100%", borderTop:"1px solid var(--border)", paddingBottom:"max(24px,env(safe-area-inset-bottom))", maxHeight:"88vh", display:"flex", flexDirection:"column", boxShadow: "var(--shadow-lg)" },
  hdl:    { width:40, height:4, background:"var(--border)", borderRadius:2, margin:"12px auto 16px", flexShrink:0 },
  shHdr:  { display:"flex", alignItems:"center", justifyContent:"space-between", padding:"0 20px 12px", borderBottom:"1px solid var(--border)", flexShrink:0 },
  shTitle:{ fontSize:16, fontWeight:"700", color:"var(--text-primary)", padding:"0 20px 12px", display:"block", flexShrink:0 },
  saveBtn:{ background:"var(--primary-btn, var(--primary))", border:"none", borderRadius:20, padding:"8px 20px", fontSize:13, fontWeight:"600", color:"#fff", cursor:"pointer" },

  editAvRow: { display:"flex", alignItems:"center", gap:14, padding:"10px 20px 16px", borderBottom:"1px solid var(--border)", flexShrink:0 },
  chgPhotoBtn:{ background:"none", border:"none", color:"var(--primary)", fontSize:13, fontWeight:"600", cursor:"pointer", padding:0 },
  editScroll: { overflowY:"auto", flex:1, paddingBottom:8 },

  sec:    { padding:"20px 20px 8px" },
  secLbl: { fontSize:12, fontWeight:"700", color:"var(--text-muted)", textTransform:"uppercase", letterSpacing:"0.5px", display:"block", marginBottom:14 },
  fld:    { marginBottom:16 },
  fldLbl: { fontSize:13, fontWeight:"600", color:"var(--text-secondary)", display:"block", marginBottom:6 },
  inp:    { background:"var(--bg-primary)", border:"1px solid var(--border)", borderRadius:12, padding:"12px 16px", fontSize:14, color:"var(--text-primary)", outline:"none", width:"100%", boxSizing:"border-box", transition:"border-color 0.2s" },
  inpFlat:{ background:"none", border:"none", padding:"10px 4px", fontSize:14, color:"var(--text-primary)", outline:"none", flex:1 },
  ta:     { background:"var(--bg-primary)", border:"1px solid var(--border)", borderRadius:12, padding:"12px 16px", fontSize:14, color:"var(--text-primary)", outline:"none", width:"100%", resize:"none", fontFamily:"inherit", lineHeight:"1.5", boxSizing:"border-box" },
  cc:     { fontSize:12, color:"var(--text-muted)", textAlign:"right", display:"block", marginTop:4 },
  pfxWrap:{ display:"flex", alignItems:"center", background:"var(--bg-primary)", border:"1px solid var(--border)", borderRadius:12, padding:"0 16px" },
  pfx:    { color:"var(--text-muted)", fontSize:14, fontWeight:"500" },
  errTxt: { fontSize:12, color:"var(--primary)", marginTop:6, display:"block", fontWeight:"500" },
  hintTxt:{ fontSize:12, color:"var(--text-muted)", marginTop:6, display:"block" },
  nicheGrid:{ display:"flex", flexWrap:"wrap", gap:8 },
  nichBtn:  { borderRadius:20, padding:"8px 14px", fontSize:12, fontWeight:"500", cursor:"pointer", border:"1px solid" },
  gRow:   { display:"flex", alignItems:"center", gap:12, padding:"12px 16px", borderRadius:12, border:"1px solid", cursor:"pointer", background:"none", textAlign:"left", width:"100%" },
  radio:  { width:20, height:20, borderRadius:"50%", border:"2px solid", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 },
  radioDot:{ width:10, height:10, borderRadius:"50%", background:"var(--primary)" },
  accsWrap:{ background:"var(--bg-primary)", border:"1px solid var(--border)", borderRadius:12, overflow:"hidden" },
  accRow: { display:"flex", alignItems:"center", gap:12, padding:"14px 16px", borderBottom:"1px solid var(--border)" },
  accName:{ fontSize:14, fontWeight:"600", color:"var(--text-primary)", display:"block" },
  accSub: { fontSize:12, color:"var(--text-muted)", display:"block" },
  accActive:{ fontSize:11, fontWeight:"600", color:"#1D9E75", background:"rgba(29,158,117,0.1)", borderRadius:10, padding:"4px 10px" },
  addAccBtn:{ display:"flex", alignItems:"center", gap:8, padding:"14px 16px", background:"none", border:"none", color:"var(--primary)", fontSize:14, fontWeight:"600", cursor:"pointer", width:"100%" },

  shareGrid:{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:12, padding:"16px 20px 12px" },
  shrOpt:   { display:"flex", flexDirection:"column", alignItems:"center", gap:8, cursor:"pointer", background:"none", border:"none", padding:0, transition:"transform 0.2s hover:scale-105" },
  shrIco:   { width:56, height:56, borderRadius:18, border:"1px solid", display:"flex", alignItems:"center", justifyContent:"center" },
  shrLabel: { fontSize:11, fontWeight:"600", color:"var(--text-secondary)" },
  cpRow:    { display:"flex", alignItems:"center", gap:12, margin:"8px 20px 12px", background:"var(--bg-primary)", border:"1px solid var(--border)", borderRadius:14, padding:"14px 16px", cursor:"pointer" },
  cpUrl:    { flex:1, fontSize:13, color:"var(--text-muted)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" },
  cpBtn:    { fontSize:13, cursor:"pointer", whiteSpace:"nowrap", fontWeight:"700" },
  qrHintBtn:{ display:"flex", alignItems:"center", gap:6, background:"none", border:"none", color:"var(--text-muted)", fontSize:13, fontWeight:"600", cursor:"pointer" },

  qrSub:    { fontSize:14, color:"var(--text-muted)", textAlign:"center", padding:"0 20px 12px", display:"block" },
  qrWrap:   { display:"flex", justifyContent:"center", padding:"20px 0 16px" },
  qrInfo:   { display:"flex", alignItems:"center", gap:14, padding:"0 24px 12px", justifyContent:"center" },
  qrName:   { fontSize:16, fontWeight:"700", color:"var(--text-primary)", display:"block" },
  qrUser:   { fontSize:13, color:"var(--text-muted)", display:"block" },
  qrFoot:   { padding:"12px 24px 8px", borderTop:"1px solid var(--border)", textAlign:"center" },
  qrFootTxt:{ fontSize:12, fontWeight:"500", color:"var(--text-muted)" },

  listWrap: { overflowY:"auto", flex:1 },
  uRow:     { display:"flex", alignItems:"center", gap:14, padding:"14px 20px", cursor:"pointer", borderBottom:"1px solid var(--border)", transition:"background 0.2s" },
  uAv:      { width:48, height:48, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:18, fontWeight:"600", color:"#fff", flexShrink:0, boxShadow:"0 2px 8px rgba(0,0,0,0.1)" },
  uInfo:    { flex:1, minWidth:0 },
  uName:    { fontSize:15, fontWeight:"600", color:"var(--text-primary)", display:"block" },
  uSub:     { fontSize:13, color:"var(--text-muted)", display:"block", marginTop:2 },
  starTag:  { color:"var(--accent-gold, #F59E0B)", fontSize:14 },
  followBtn:{ padding:"6px 16px", borderRadius:"20px", fontSize:13, fontWeight:"600", border:"none", cursor:"pointer", transition:"all 0.2s ease" },
  picOpt:   { background:"none", border:"none", borderBottom:"1px solid var(--border)", padding:"16px 20px", fontSize:15, color:"var(--text-primary)", cursor:"pointer", textAlign:"center", width:"100%" },
  toast:    { display:"flex", alignItems:"center", gap:8, margin:"0 18px 10px", padding:"10px 14px", background:"rgba(29,158,117,0.15)", border:"1px solid rgba(29,158,117,0.35)", borderRadius:10, fontSize:13, color:"#1D9E75", flexShrink:0 },
};

export default Profile;