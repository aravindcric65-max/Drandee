import { trackEvent } from '../utils/analytics';
import React, { createContext, useState, useEffect, useCallback, useContext } from 'react';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase/config';
import { dispatchEngagementUpdated } from '../utils/engagementSync';
export const UserContext = createContext();

export const UserProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem("user");
      return savedUser ? JSON.parse(savedUser) : {
        id: "",
        name: "",
        username: "",
        nickname: "",
        email: "",
        bio: "",
        city: "", state: "", country: "",
        joinedSince: "",
        respects: 0,
        level: 1,
        rank: "New Member",
        role: "",
        isProtected: false,
        following: [],
        followers: [],
        respectedVideos: [],
        milestones: [],
        watchedPosts: [],
        savedPosts: [],
        savedCollections: {},
        profileTheme: "dark",
        tier: "free",
        isVerified: false,
        featuredPosts: [],
        customBadges: [],
        currentStreak: 0,
        lastActiveAt: null,
        gender: "male",
        privateAccount: false,
        allowSharing: true,
        respectAlerts: true,
        commentAlerts: true,
        spotlightAlerts: true,
        followerAlerts: false,
        whoCanFollow: "Everyone",
        whoCanComment: "Everyone",
        mfaEnabled: false,
        mfaMethod: null,
        biometricLock: false,
        loginAlerts: false,
        twoFactor: false,
        sanctuaryMode: false,
        calmPresence: true,
        locationAccess: "off",
        blockedUsers: [],
        fadedUsers: [],
        keywordFilters: [],
        tagApprovalRequired: true,
        e2eeEnabled: true,
        connectedApps: [],
        contactSyncEnabled: false,
        dataExportRequested: false,
        dataExportRequestedAt: null,
        permanentDeleteRequested: false,
      };
    } catch {
      return {
        id: "",
        name: "",
        username: "",
        nickname: "",
        email: "",
        bio: "",
        city: "", state: "", country: "",
        joinedSince: "",
        respects: 0,
        level: 1,
        rank: "New Member",
        role: "",
        isProtected: false,
        following: [],
        followers: [],
        respectedVideos: [],
        milestones: [],
        watchedPosts: [],
        savedPosts: [],
        savedCollections: {},
        profileTheme: "dark",
        tier: "free",
        isVerified: false,
        featuredPosts: [],
        customBadges: [],
        currentStreak: 0,
        lastActiveAt: null,
        gender: "male",
        privateAccount: false,
        allowSharing: true,
        respectAlerts: true,
        commentAlerts: true,
        spotlightAlerts: true,
        followerAlerts: false,
        whoCanFollow: "Everyone",
        whoCanComment: "Everyone",
        mfaEnabled: false,
        mfaMethod: null,
        biometricLock: false,
        loginAlerts: false,
        twoFactor: false,
        sanctuaryMode: false,
        calmPresence: true,
        locationAccess: "off",
        blockedUsers: [],
        fadedUsers: [],
        keywordFilters: [],
        tagApprovalRequired: true,
        e2eeEnabled: true,
        connectedApps: [],
        contactSyncEnabled: false,
        dataExportRequested: false,
        dataExportRequestedAt: null,
        permanentDeleteRequested: false,
      };
    }
  });

  // Legacy token state removed - Firebase auth handled by apiInterceptor

  const [posts, setPosts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [registeredUsernames, setRegisteredUsernames] = useState([]);
  const [spotlight, setSpotlight] = useState({ active: false, remainingTime: 0 });
  const [velocity, setVelocity] = useState(null);

  // Poll velocity every 30 seconds
  useEffect(() => {
    // Listen for manual user updates (e.g., from Profile save)
    const handleUserUpdate = () => {
      try {
        const savedUser = localStorage.getItem("user");
        if (savedUser) {
          const parsed = JSON.parse(savedUser);
          setUser((prev) => ({
            ...prev,
            ...parsed,
            following: Array.isArray(parsed?.following)
              ? parsed.following
              : (Array.isArray(prev?.following) ? prev.following : []),
          }));
        }
      } catch (err) {}
    };
    window.addEventListener('user_updated', handleUserUpdate);

    const controller = new AbortController();
    const fetchFollowing = async () => {
      if (!user?.id || typeof fetch !== 'function') return;
      try {
        const res = await fetch(`/api/user/${encodeURIComponent(user.id)}/following`, {
          signal: controller.signal,
        });
        if (!res || !res.ok) return;
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (data?.success && Array.isArray(data?.following)) {
          const normalizedIds = Array.from(
            new Set(
              data.following
                .map((entry) => (entry && typeof entry === 'object' ? entry.id : entry))
                .filter((id) => id !== undefined && id !== null && id !== '')
                .map(String)
            )
          );
          setUser((prev) => {
            const updated = { ...prev, following: normalizedIds };
            if (updated.id || updated.email) {
              try {
                localStorage.setItem('user', JSON.stringify(updated));
              } catch (_) {}
            }
            return updated;
          });
        }
      } catch (err) {}
    };
    const fetchVelocity = async () => {
      // Use token from state (Firebase auth via apiInterceptor)
      if (!auth.currentUser) return; // Skip if not authenticated
      
      try {
        const res = await fetch("/api/events/velocity", { signal: controller.signal });
        if (res.status === 401) {
          console.warn("Velocity API returned 401. Token expired, logging out.");
          localStorage.removeItem('token');
          localStorage.removeItem('userId');
          localStorage.removeItem('user');
          if (auth.currentUser) {
            signOut(auth).catch(console.error);
          }
          return;
        }
        const data = await res.json();
        if (data.success) {
          setVelocity(data.velocity);
        }
      } catch (err) {}
    };

    let notifAbortController = null;
    let notifSeq = 0;
    const fetchNotifications = async () => {
      // Use token from state (Firebase auth via apiInterceptor)
      if (!auth.currentUser) return;

      if (notifAbortController) notifAbortController.abort();
      notifAbortController = new AbortController();
      const seq = ++notifSeq;

      try {
        const res = await fetch("/api/notifications?limit=20", { signal: notifAbortController.signal });
        if (seq !== notifSeq || notifAbortController.signal.aborted) return;
        const data = await res.json();
        if (seq === notifSeq && data.success) {
          setNotifications(prev => {
            // Check for new notifications to trigger toast
            if (prev.length > 0) {
              const newNotifs = data.notifications.filter(n => 
                new Date(n.createdAt) > new Date(prev[0].createdAt)
              );
              if (newNotifs.length > 0) {
                // Dispatch event for Push Notification Toast
                newNotifs.forEach(n => {
                  window.dispatchEvent(new CustomEvent('new_notification', { detail: n }));
                });
              }
            }
            return data.notifications;
          });
        }
      } catch (err) {}
    };

    // Listen for post deletions to prune the shared posts array.
    // This covers Discover, Feed, and any other consumer of UserContext.posts.
    const handlePostDeleted = (e) => {
      const { postId } = e.detail || {};
      if (postId) {
        setPosts((prev) => prev.filter((p) => String(p.id) !== String(postId)));
      }
    };
    window.addEventListener('post_deleted', handlePostDeleted);

    const handlePublishNotification = (e) => {
      const detail = e?.detail || {};
      const notifId = detail.id || `pub-${Date.now()}`;
      setNotifications((prev) => {
        if (prev.some((n) => String(n.id) === String(notifId))) return prev;
        return [
          {
            id: notifId,
            type: 'system',
            actorName: 'Drandee',
            message: detail.title || 'Posted · Your video is live',
            postId: detail.postId ?? null,
            read: false,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ];
      });
    };
    window.addEventListener('publish_notification', handlePublishNotification);

    let vInterval = null;
    let nInterval = null;
    let lastResumeSyncAt = Date.now();
    const handleResumeSync = (event) => {
      if (!user?.id) return;
      if (event?.type === 'visibilitychange' && document.visibilityState !== 'visible') return;
      const force = Boolean(event?.type === 'pageshow' && event?.persisted);
      const now = Date.now();
      if (!force && now - lastResumeSyncAt < 30000) return;
      lastResumeSyncAt = now;
      fetchNotifications();
      fetchFollowing();
    };
    if (user?.id) {
      fetchFollowing();
      fetchVelocity();
      fetchNotifications();
      vInterval = setInterval(fetchVelocity, 30000);
      nInterval = setInterval(fetchNotifications, 10000); // 10s polling for real-time feel
      document.addEventListener('visibilitychange', handleResumeSync);
      window.addEventListener('focus', handleResumeSync);
      window.addEventListener('pageshow', handleResumeSync);
    }

    return () => {
      controller.abort();
      if (notifAbortController) notifAbortController.abort();
      if (vInterval) clearInterval(vInterval);
      if (nInterval) clearInterval(nInterval);
      document.removeEventListener('visibilitychange', handleResumeSync);
      window.removeEventListener('focus', handleResumeSync);
      window.removeEventListener('pageshow', handleResumeSync);
      window.removeEventListener('user_updated', handleUserUpdate);
      window.removeEventListener('post_deleted', handlePostDeleted);
      window.removeEventListener('publish_notification', handlePublishNotification);
    };
  }, [user.id]);

  const [postComments, setPostComments] = useState({});
  const [userFeedback, setUserFeedback] = useState({
    notInterested: [],
    muted: [],
    reported: [],
  });

  const isUsernameAvailable = (username) => {
    const clean = username.toLowerCase().trim();
    return !(registeredUsernames || [])
      .filter((u) => u !== (user?.username || ""))
      .includes(clean);
  };

  const claimUsername = (username) => {
    const clean = username.toLowerCase().trim();
    if (!isUsernameAvailable(clean)) return false;
    setRegisteredUsernames((prev) => [
      ...prev.filter((u) => u !== user?.username),
      clean,
    ]);
    setUser((prev) => ({ ...prev, username: clean }));
    return true;
  };

  const addComment = async (postId, text, userId, username, replyToId) => {
    if (!user) return;
    const newCmt = {
      id: Date.now(),
      userId,
      user: username,
      text: text.trim(),
      parent_comment_id: replyToId || null,
    };
    setPostComments((prev) => ({
      ...prev,
      [postId]: [...(prev[postId] || []), newCmt],
    }));
    // Sync with backend
    try {
      // Only send parent_comment_id if it looks like a real server DB id
      // (not a Date.now() temporary optimistic id, which would be ~13 digits)
      const safeParentId = replyToId && typeof replyToId === 'number' && replyToId < 1e12 ? replyToId : null;
      const res = await fetch(`/api/engagement/comments/${postId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          },
        body: JSON.stringify({ text: text.trim(), parent_comment_id: safeParentId })
      });
      if (!res.ok) {
        let errData = null;
        try { errData = await res.json(); } catch (_) {}
        throw new Error(errData?.error || errData?.message || 'Could not post comment.');
      }
      const data = await res.json();
      if (data.success === false) {
        throw new Error(data.error || 'Could not post comment.');
      }
      if (data.success && data.comment) {
        // Replace optimistic comment id with server-assigned id
        setPostComments((prev) => {
          const currentPostComments = prev[postId] || [];
          return {
            ...prev,
            [postId]: currentPostComments.map((c) =>
              c.id === newCmt.id ? { ...c, id: data.comment.id } : c
            ),
          };
        });
        // Use server canonical count as the single source of truth.
        // Do NOT also call incrementComment() — that would double-fire
        // engagement_updated and cause the displayed count to jump twice.
        if (typeof data.commentCount === 'number') {
          setPosts((prev) =>
            prev.map((p) =>
              String(p.id) === String(postId)
                ? {
                    ...p,
                    comments: data.commentCount,
                    stats: { ...(p.stats || {}), comments: data.commentCount },
                  }
                : p
            )
          );
          dispatchEngagementUpdated(postId, { commentCount: data.commentCount });
        } else {
          // Fallback: server didn't return canonical count — increment once
          incrementComment(postId);
        }
      }
      return { success: true };
    } catch (e) {
      // Rollback optimistic comment on failure
      setPostComments((prev) => ({
        ...prev,
        [postId]: (prev[postId] || []).filter((c) => c.id !== newCmt.id),
      }));
      console.error("Comment API failed", e);
      return { success: false, error: e?.message || 'Could not post comment.' };
    }
  };

  const markNotInterested = async (postId) => {
    if (!user) return;
    setUserFeedback((prev) => ({
      ...prev,
      notInterested: [...prev.notInterested.filter((id) => id !== postId), postId],
    }));
    try {
      await fetch(`/api/engagement/not-interested/${postId}`, { method: 'POST' });
    } catch (err) {
      console.error("Failed to mark not interested", err);
    }
  };

  const muteCreator = async (creatorId) => {
    if (!user) return;
    setUserFeedback((prev) => {
      const isMuted = prev.muted.includes(creatorId);
      return {
        ...prev,
        muted: isMuted
          ? prev.muted.filter((id) => id !== creatorId)
          : [...prev.muted, creatorId],
      };
    });
    try {
      // Assuming a mute endpoint exists or will exist; fail gracefully if not
      await fetch(`/api/user/mute/${creatorId}`, { method: 'POST' });
    } catch (err) {
      console.error("Failed to mute creator", err);
    }
  };

  const reportPost = async (postId, reason) => {
    if (!user) return;
    setUserFeedback((prev) => ({
      ...prev,
      reported: [
        ...prev.reported,
        { postId, reason, time: new Date().toISOString() },
      ],
    }));
    try {
      await fetch(`/api/reports/post/${postId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason || 'Inappropriate', category: reason, description: 'Reported from Reels' })
      });
    } catch (err) {
      console.error("Failed to report post", err);
    }
  };

  const addNotification = (message, type = "general", fromUser = null) => {
    const newNotif = {
      id: Date.now().toString(),
      type,
      message,
      fromUser,
      time: new Date().toISOString(),
      read: false,
    };
    setNotifications((prev) => [newNotif, ...prev]);
  };

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await fetch('/api/notifications/read-all', {
        method: 'PUT',
        });
    } catch (err) {}
  }, []);

  const markRead = async (id) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
    try {
      await fetch(`/api/notifications/${id}/read`, {
        method: 'PUT',
        });
    } catch (err) {}
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const pendingRespects = React.useRef(new Set());
  const pendingSaves = React.useRef(new Set());

  const giveRespect = async (videoId, forceAdd = false, surface = null) => {
    if (!user) return;
    if (pendingRespects.current.has(videoId)) return; // Prevent concurrent requests
    
    const respectedVideos = Array.isArray(user?.respectedVideos) ? user.respectedVideos : [];
    const alreadyRespected = respectedVideos.some((id) => String(id) === String(videoId));
    
    if (alreadyRespected && forceAdd) return; // Prevent duplicate requests on double-tap

    pendingRespects.current.add(videoId);

    // Optimistic UI update via functional updaters
    const wasRespected = alreadyRespected;
    
    setUser((prev) => {
      const prevRespected = Array.isArray(prev.respectedVideos) ? prev.respectedVideos : [];
      const updatedRespects = wasRespected 
        ? Math.max(0, (prev.respects || 0) - 1)
        : (prev.respects || 0) + 1;
        
      const updatedRespectedVideos = wasRespected
        ? prevRespected.filter((id) => String(id) !== String(videoId))
        : [...prevRespected, videoId];

      if (!wasRespected) {
        checkMilestones(updatedRespects);
      }
      
      return {
        ...prev,
        respects: updatedRespects,
        respectedVideos: updatedRespectedVideos,
      };
    });

    setPosts((prev) =>
      prev.map((p) => {
        if (String(p.id) !== String(videoId)) return p;
        const newCount = wasRespected
          ? Math.max(0, (p.totalRespects || 0) - 1)
          : (p.totalRespects || 0) + 1;
        return {
          ...p,
          totalRespects: newCount,
          stats: { ...(p.stats || {}), respects: newCount },
        };
      })
    );

    // Dispatch delta event to all surfaces without relying on stale closures
    dispatchEngagementUpdated(videoId, null, 'respect', wasRespected ? -1 : 1);
    
    // Sync with backend and rollback on failure
    try {
      const response = await fetch(`/api/engagement/respect/${videoId}`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json"
        }
      });
      
      if (!response.ok) {
        throw new Error('Server rejected respect action');
      }
      
      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || 'Respect failed');
      }
      // GA4: fired only on confirmed toggle-on (wasRespected false → now respected)
      if (!wasRespected && data.respected === true) {
        trackEvent('respect_post', surface ? { surface } : undefined);
      }
      // Reconcile with server truth
      const serverTotal = data.totalRespects;
      if (typeof serverTotal === 'number') {
        setPosts((prev) =>
          prev.map((p) =>
            String(p.id) === String(videoId)
              ? { ...p, totalRespects: serverTotal, stats: { ...(p.stats || {}), respects: serverTotal } }
              : p
          )
        );
        dispatchEngagementUpdated(videoId, {
          respectCount: serverTotal,
          hasRespected: data.respected,
        });
      }
      return { success: true, respected: data.respected, totalRespects: serverTotal };
    } catch (err) {
      console.error("Respect API failed:", err);
      // Rollback Optimistic UI
      setUser((prev) => {
        const prevRespected = Array.isArray(prev.respectedVideos) ? prev.respectedVideos : [];
        return {
          ...prev,
          respects: wasRespected 
            ? (prev.respects || 0) + 1
            : Math.max(0, (prev.respects || 0) - 1),
          respectedVideos: wasRespected
            ? [...prevRespected, videoId]
            : prevRespected.filter((id) => String(id) !== String(videoId)),
        };
      });
      setPosts((prev) =>
        prev.map((p) => {
          if (String(p.id) !== String(videoId)) return p;
          const rollbackCount = wasRespected
            ? (p.totalRespects || 0) + 1
            : Math.max(0, (p.totalRespects || 0) - 1);
          return {
            ...p,
            totalRespects: rollbackCount,
            stats: { ...(p.stats || {}), respects: rollbackCount },
          };
        })
      );
      
      // Rollback engagement event via delta
      dispatchEngagementUpdated(videoId, null, 'respect', wasRespected ? 1 : -1);
      return { success: false, error: err?.message || 'Could not update respect.' };
    } finally {
      pendingRespects.current.delete(videoId);
    }
  };

  const followUser = async (targetUserId) => {
    if (!user || targetUserId === undefined || targetUserId === null || targetUserId === '') {
      return { success: false, error: 'Authentication required' };
    }
    const targetKey = String(targetUserId);
    if ((user?.following || []).some((id) => String(id) === targetKey)) {
      return { success: true, following: true, alreadyFollowing: true };
    }
    setUser((prev) => {
      const prevList = Array.isArray(prev?.following) ? prev.following : [];
      if (prevList.some((id) => String(id) === targetKey)) return prev;
      const next = { ...prev, following: [...prevList, targetUserId] };
      if (next.id || next.email) {
        try { localStorage.setItem('user', JSON.stringify(next)); } catch (_) {}
      }
      return next;
    });
    try {
      const res = await fetch(`/api/user/follow/${targetUserId}`, { method: 'POST' });
      let data = {};
      try {
        data = await res.json();
      } catch (_) {}
      if (!res.ok || data.success === false) {
        const err = new Error(data.error || 'Follow API failed');
        err.status = res.status;
        err.code = data.code;
        throw err;
      }
      if (data.following === true) {
        window.dispatchEvent(new Event('profile_updated'));
        // GA4: follow_creator fires ONLY when following === true (never for requestPending)
        trackEvent('follow_creator', { surface: 'profile' });
        return { ...data, success: true, following: true };
      } else {
        setUser((prev) => {
          const prevList = Array.isArray(prev?.following) ? prev.following : [];
          const next = { ...prev, following: prevList.filter((id) => String(id) !== targetKey) };
          if (next.id || next.email) {
            try { localStorage.setItem('user', JSON.stringify(next)); } catch (_) {}
          }
          return next;
        });
      }
      return { ...data, success: data.success !== false };
    } catch (e) {
      // Rollback on failure — no event fired
      setUser((prev) => {
        const prevList = Array.isArray(prev?.following) ? prev.following : [];
        const next = { ...prev, following: prevList.filter((id) => String(id) !== targetKey) };
        if (next.id || next.email) {
          try { localStorage.setItem('user', JSON.stringify(next)); } catch (_) {}
        }
        return next;
      });
      return { success: false, status: e?.status, code: e?.code, error: e?.message || 'Follow API failed' };
    }
  };

  const unfollowUser = async (targetUserId) => {
    if (!user || targetUserId === undefined || targetUserId === null || targetUserId === '') {
      return { success: false, error: 'Authentication required' };
    }
    const targetKey = String(targetUserId);
    let removedEntry = targetUserId;
    setUser((prev) => {
      const prevList = Array.isArray(prev?.following) ? prev.following : [];
      const existing = prevList.find((id) => String(id) === targetKey);
      if (existing !== undefined) removedEntry = existing;
      const next = { ...prev, following: prevList.filter((id) => String(id) !== targetKey) };
      if (next.id || next.email) {
        try { localStorage.setItem('user', JSON.stringify(next)); } catch (_) {}
      }
      return next;
    });
    try {
      const res = await fetch(`/api/user/follow/${targetUserId}`, { method: 'DELETE' });
      let data = {};
      try {
        data = await res.json();
      } catch (_) {}
      if (!res.ok || data.success === false) {
        const err = new Error(data.error || 'Unfollow API failed');
        err.status = res.status;
        err.code = data.code;
        throw err;
      }
      window.dispatchEvent(new Event('profile_updated'));
      return { ...data, success: true, following: false };
    } catch (e) {
      setUser((prev) => {
        const prevList = Array.isArray(prev?.following) ? prev.following : [];
        const rolledBack = prevList.some((id) => String(id) === targetKey) ? prevList : [...prevList, removedEntry];
        const next = { ...prev, following: rolledBack };
        if (next.id || next.email) {
          try { localStorage.setItem('user', JSON.stringify(next)); } catch (_) {}
        }
        return next;
      });
      return { success: false, status: e?.status, code: e?.code, error: e?.message || 'Unfollow API failed' };
    }
  };

  const savePost = async (postId, collectionName = "Saved", knownSaved) => {
    if (!user || !postId) return { success: false, error: "Authentication required" };
    const saveKey = String(postId);
    if (pendingSaves.current.has(saveKey)) return { success: false, skipped: true };
    pendingSaves.current.add(saveKey);

    const isSaved = typeof knownSaved === 'boolean'
      ? knownSaved
      : (user?.savedPosts || []).some((id) => String(id) === saveKey);
    const previousCollection = user?.savedCollections?.[postId] ?? user?.savedCollections?.[saveKey] ?? null;

    const persistUserSaveCache = (nextUser) => {
      try {
        localStorage.setItem("user", JSON.stringify(nextUser));
      } catch (_) {}
      return nextUser;
    };

    // Optimistic UI
    if (isSaved) {
      setUser((prev) => {
        const newCols = { ...(prev.savedCollections || {}) };
        delete newCols[postId];
        delete newCols[saveKey];
        return persistUserSaveCache({
          ...prev,
          savedPosts: (prev.savedPosts || []).filter((id) => String(id) !== saveKey),
          savedCollections: newCols,
        });
      });
      setPosts((prev) =>
        prev.map((p) => String(p.id) === saveKey ? { ...p, saves: Math.max(0, (p.saves || 0) - 1), hasSaved: false, has_saved: false } : p)
      );
    } else {
      setUser((prev) => persistUserSaveCache({
        ...prev,
        savedPosts: (prev.savedPosts || []).some((id) => String(id) === saveKey)
          ? prev.savedPosts
          : [...(prev.savedPosts || []), postId],
        savedCollections: { ...(prev.savedCollections || {}), [postId]: collectionName },
      }));
      setPosts((prev) =>
        prev.map((p) => String(p.id) === saveKey ? { ...p, saves: (p.saves || 0) + 1, hasSaved: true, has_saved: true } : p)
      );
    }

    dispatchEngagementUpdated(postId, null, 'save', isSaved ? -1 : 1);

    // Sync with backend
    try {
      const res = await fetch(`/api/engagement/save/${postId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          collectionName,
          action: isSaved ? 'unsave' : 'save',
        })
      });

      let saveData = null;
      try {
        saveData = await res.json();
      } catch (_) {
        saveData = null;
      }

      if (res.status === 429) {
        const err = new Error(saveData?.error?.message || saveData?.error || 'Please wait a moment before saving again.');
        err.code = 'RATE_LIMITED';
        throw err;
      }
      if (!res.ok || saveData?.success === false) {
        const safeMsg =
          (typeof saveData?.error === 'string' && saveData.error) ||
          saveData?.error?.message ||
          saveData?.message ||
          `Could not update saved state (${res.status})`;
        const err = new Error(safeMsg);
        err.code = saveData?.code || saveData?.error?.code || `HTTP_${res.status}`;
        throw err;
      }

      const serverSaved = typeof saveData?.isSaved === 'boolean'
        ? saveData.isSaved
        : (typeof saveData?.saved === 'boolean' ? saveData.saved : !isSaved);
      const serverCount = typeof saveData?.saveCount === 'number' ? saveData.saveCount : undefined;
      const serverCol = saveData?.collectionName || collectionName;

      if (serverSaved) {
        setUser((prev) => persistUserSaveCache({
          ...prev,
          savedPosts: (prev.savedPosts || []).some((id) => String(id) === saveKey)
            ? prev.savedPosts
            : [...(prev.savedPosts || []), postId],
          savedCollections: { ...(prev.savedCollections || {}), [postId]: serverCol },
        }));
      } else {
        setUser((prev) => {
          const newCols = { ...(prev.savedCollections || {}) };
          delete newCols[postId];
          delete newCols[saveKey];
          return persistUserSaveCache({
            ...prev,
            savedPosts: (prev.savedPosts || []).filter((id) => String(id) !== saveKey),
            savedCollections: newCols,
          });
        });
      }

      setPosts((prev) =>
        prev.map((p) => String(p.id) === saveKey
          ? { ...p, saves: serverCount ?? p.saves, hasSaved: serverSaved, has_saved: serverSaved }
          : p)
      );

      dispatchEngagementUpdated(postId, {
        hasSaved: serverSaved,
        ...(serverCount !== undefined ? { saveCount: serverCount } : {}),
      });

      return { success: true, isSaved: serverSaved, saveCount: serverCount };
    } catch (e) {
      console.error("Save API failed:", { code: e.code || 'UNKNOWN', message: e.message });
      // Rollback
      if (isSaved) {
        setUser((prev) => persistUserSaveCache({
          ...prev,
          savedPosts: (prev.savedPosts || []).some((id) => String(id) === saveKey)
            ? prev.savedPosts
            : [...(prev.savedPosts || []), postId],
          savedCollections: previousCollection
            ? { ...(prev.savedCollections || {}), [postId]: previousCollection }
            : (prev.savedCollections || {}),
        }));
        setPosts((prev) =>
          prev.map((p) => String(p.id) === saveKey ? { ...p, saves: (p.saves || 0) + 1, hasSaved: true, has_saved: true } : p)
        );
      } else {
        setUser((prev) => {
          const newCols = { ...(prev.savedCollections || {}) };
          delete newCols[postId];
          delete newCols[saveKey];
          return persistUserSaveCache({
            ...prev,
            savedPosts: (prev.savedPosts || []).filter((id) => String(id) !== saveKey),
            savedCollections: newCols,
          });
        });
        setPosts((prev) =>
          prev.map((p) => String(p.id) === saveKey ? { ...p, saves: Math.max(0, (p.saves || 0) - 1), hasSaved: false, has_saved: false } : p)
        );
      }
      dispatchEngagementUpdated(postId, null, 'save', isSaved ? 1 : -1);
      window.dispatchEvent(new CustomEvent('new_notification', {
        detail: {
          id: `save-error-${Date.now()}`,
          type: 'system',
          actorName: 'Save failed:',
          message: e.message || 'Could not update saved post.',
        }
      }));
      return { success: false, error: e.message, code: e.code };
    } finally {
      pendingSaves.current.delete(saveKey);
    }
  };

  // Session-level dedup: prevents stale-closure false negatives when
  // markWatched is called multiple times before the setUser flush settles.
  const watchedThisSession = React.useRef(new Set());

  const markWatched = async (postId, surface = null) => {
    if (!postId) return;
    const key = String(postId);
    // Ref-based dedup is reliable; the user.watchedPosts check is a
    // secondary guard for cross-session persistence via localStorage.
    if (watchedThisSession.current.has(key)) return;
    if ((user?.watchedPosts || []).some((id) => String(id) === key)) return;

    // Mark immediately so concurrent calls from the same render cycle
    // are blocked before the async work begins.
    watchedThisSession.current.add(key);

    // Feed algorithm signal — fire-and-forget, no view-count impact
    fetch('/api/home/impression', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postId, action: 'view' }),
    }).catch(() => {});

    try {
      // Await the track call so we only increment the local count if
      // the server actually counted it (not own-view, not duplicate).
      const res = await fetch('/api/watch/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ post_id: postId, watch_time: 0 }),
      });

      const data = res.ok ? await res.json() : null;
      const serverCounted = data?.counted === true;
      const hasServerWatchCount = typeof data?.watchCount === 'number';
      // GA4: video_view fires only when backend confirmed a new counted view
      if (serverCounted) {
        trackEvent('video_view', surface ? { surface } : undefined);
      }

      // Always record in watchedPosts so it persists across mounts
      setUser((prev) => ({
        ...prev,
        watchedPosts: [...(prev.watchedPosts || []), postId],
      }));

      // Reconcile local count when server incremented or returned canonical watchCount
      if (serverCounted || hasServerWatchCount) {
        setPosts((prev) =>
          prev.map((p) => {
            if (String(p.id) !== key) return p;
            const nextViews = hasServerWatchCount
              ? data.watchCount
              : (p.watchCount ?? p.views ?? p.stats?.views ?? 0) + 1;
            return {
              ...p,
              watchCount: nextViews,
              views: nextViews,
              stats: { ...(p.stats || {}), views: nextViews },
            };
          })
        );
        if (hasServerWatchCount) {
          dispatchEngagementUpdated(postId, { viewCount: data.watchCount });
        } else {
          dispatchEngagementUpdated(postId, null, 'view', 1);
        }
      }
    } catch (err) {
      // Network failure — release dedup so a later scroll/mount can retry.
      watchedThisSession.current.delete(key);
    }
  };

  const incrementComment = (postId) => {
    setPosts((prev) =>
      prev.map((p) => {
        if (String(p.id) !== String(postId)) return p;
        const nextComments = (p.comments ?? p.stats?.comments ?? 0) + 1;
        return {
          ...p,
          comments: nextComments,
          stats: { ...(p.stats || {}), comments: nextComments },
        };
      })
    );
    dispatchEngagementUpdated(postId, null, 'comment', 1);
  };

  const pendingShares = React.useRef(new Set());

  const incrementShare = async (postId) => {
    const key = String(postId);
    if (pendingShares.current.has(key)) return;
    pendingShares.current.add(key);

    setPosts((prev) =>
      prev.map((p) => {
        if (String(p.id) !== key) return p;
        const nextShares = (p.shares ?? p.share_count ?? p.stats?.shares ?? 0) + 1;
        return {
          ...p,
          shares: nextShares,
          share_count: nextShares,
          stats: { ...(p.stats || {}), shares: nextShares },
        };
      })
    );

    dispatchEngagementUpdated(postId, null, 'share', 1);

    // Sync with backend
    try {
      const res = await fetch(`/api/engagement/share/${postId}`, {
        method: "POST"
      });
      if (!res.ok) throw new Error('Share API returned error');
      const data = await res.json();
      if (data.success && typeof data.shareCount === 'number') {
        setPosts((prev) =>
          prev.map((p) =>
            String(p.id) === key
              ? {
                  ...p,
                  shares: data.shareCount,
                  share_count: data.shareCount,
                  stats: { ...(p.stats || {}), shares: data.shareCount },
                }
              : p
          )
        );
        dispatchEngagementUpdated(postId, {
          shareCount: data.shareCount,
        });
      }
    } catch (e) {
      console.error("Share API failed", e);
      // Rollback
      setPosts((prev) =>
        prev.map((p) => {
          if (String(p.id) !== key) return p;
          const rolledBack = Math.max(0, (p.shares ?? p.share_count ?? p.stats?.shares ?? 0) - 1);
          return {
            ...p,
            shares: rolledBack,
            share_count: rolledBack,
            stats: { ...(p.stats || {}), shares: rolledBack },
          };
        })
      );
      dispatchEngagementUpdated(postId, null, 'share', -1);
    } finally {
      pendingShares.current.delete(key);
    }
  };

  const checkMilestones = (respects) => {
    const milestonesList = [10, 50, 100, 500, 1000, 10000];
    if (
      milestonesList.includes(respects) &&
      !(user?.milestones || []).includes(respects)
    ) {
      setUser((prev) => ({
        ...prev,
        milestones: [...(prev.milestones || []), respects],
      }));
      addNotification(
        `Milestone: ${respects} respects!`,
        "milestone"
      );
    }
  };

  const updateUser = (data) => {
    setUser((prevUser) => {
      const merged = { ...prevUser, ...data };
      // Write to localStorage inside the functional updater so we always
      // use the current state — never a stale closure snapshot.
      if (merged.id || merged.email) {
        try { localStorage.setItem("user", JSON.stringify(merged)); } catch (_) {}
      }
      return merged;
    });
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (e) {
      console.error(e);
    }
    localStorage.removeItem("token");
    localStorage.removeItem("userId");
    localStorage.removeItem("user");
    // Token managed by Firebase auth
    setPosts([]);
    setNotifications([]);
    setPostComments({});
    setUserFeedback({ notInterested: [], muted: [], reported: [] });
    setUser({
      id: "",
      name: "",
      username: "",
      nickname: "",
      email: "",
      bio: "",
      city: "", state: "", country: "",
      joinedSince: "",
      respects: 0,
      level: 1,
      rank: "New Member",
      role: "",
      isProtected: false,
      following: [],
      followers: [],
      respectedVideos: [],
      milestones: [],
      watchedPosts: [],
      savedPosts: [],
      savedCollections: {},
      profileTheme: "dark",
      tier: "free",
      isVerified: false,
      featuredPosts: [],
      customBadges: [],
      currentStreak: 0,
      lastActiveAt: null,
      gender: "male",
      privateAccount: false,
      allowSharing: true,
      respectAlerts: true,
      commentAlerts: true,
      spotlightAlerts: true,
      followerAlerts: false,
      whoCanFollow: "Everyone",
      whoCanComment: "Everyone",
      mfaEnabled: false,
      mfaMethod: null,
      biometricLock: false,
      loginAlerts: false,
      twoFactor: false,
      sanctuaryMode: false,
      calmPresence: true,
      locationAccess: "off",
      blockedUsers: [],
      fadedUsers: [],
      keywordFilters: [],
      tagApprovalRequired: true,
      e2eeEnabled: true,
      connectedApps: [],
      contactSyncEnabled: false,
      dataExportRequested: false,
      dataExportRequestedAt: null,
      permanentDeleteRequested: false,
    });
  };

  const blockUser = (userId) => {
    setUser((prev) => ({
      ...prev,
      blockedUsers: (prev.blockedUsers || []).includes(userId)
        ? prev.blockedUsers
        : [...(prev.blockedUsers || []), userId],
      following: (prev.following || []).filter((id) => id !== userId),
      followers: (prev.followers || []).filter((id) => id !== userId),
    }));
  };

  const unblockUser = (userId) => {
    setUser((prev) => ({
      ...prev,
      blockedUsers: (prev.blockedUsers || []).filter((id) => id !== userId),
    }));
  };

  const fadeUser = (userId) => {
    setUser((prev) => ({
      ...prev,
      fadedUsers: (prev.fadedUsers || []).includes(userId)
        ? prev.fadedUsers
        : [...(prev.fadedUsers || []), userId],
    }));
  };

  const unfadeUser = (userId) => {
    setUser((prev) => ({
      ...prev,
      fadedUsers: (prev.fadedUsers || []).filter((id) => id !== userId),
    }));
  };

  const updateSpotlight = (data) => setSpotlight(data);

  const updateStreak = () => {
    const now = new Date();
    const last = user.lastActiveAt ? new Date(user.lastActiveAt) : null;

    if (!last) {
      setUser((prev) => ({
        ...prev,
        currentStreak: 1,
        lastActiveAt: now.toISOString(),
      }));
      return;
    }

    const diffHours = (now - last) / (1000 * 60 * 60);

    if (diffHours < 24) {
      setUser((prev) => ({ ...prev, lastActiveAt: now.toISOString() }));
    } else if (diffHours < 48) {
      const newStreak = user.currentStreak + 1;
      setUser((prev) => ({
        ...prev,
        currentStreak: newStreak,
        lastActiveAt: now.toISOString(),
      }));
      if (newStreak % 7 === 0) {
        addNotification(`${newStreak} day streak! You're on fire! 🔥`, "milestone");
      }
    } else {
      setUser((prev) => ({
        ...prev,
        currentStreak: 1,
        lastActiveAt: now.toISOString(),
      }));
    }
  };

  return (
    <UserContext.Provider
      value={{
        user,
        setUser,
        updateUser,
        logout,
        posts,
        setPosts,
        giveRespect,
        followUser,
        unfollowUser,
        savePost,
        markWatched,
        markNotInterested,
        muteCreator,
        reportPost,
        incrementComment,
        incrementShare,
        updateStreak,
        checkMilestones,
        postComments,
        addComment,
        notifications,
        addNotification,
        markRead,
        markAllRead,
        unreadCount,
        spotlight,
        setSpotlight,
        updateSpotlight,
        isUsernameAvailable,
        claimUsername,
        userFeedback,
        blockUser,
        unblockUser,
        fadeUser,
        unfadeUser,
        velocity,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error('useUser must be used within UserProvider');
  }
  return context;
};