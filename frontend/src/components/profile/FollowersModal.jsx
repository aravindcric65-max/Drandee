import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from "react-router-dom";
import DefaultAvatar from "../DefaultAvatar";
import { ArrowLeft, Search, UserCheck, UserPlus } from "lucide-react";

/**
 * FollowersModal — full-screen sheet
 *
 * Props:
 *   mode          – "followers" | "following"
 *   userId        – owner user id
 *   currentUserId – logged-in user id
 *   onClose
 *   fetchList     – async (userId, mode, limit, offset) => [{ id, name, username, profilePic }]
 *   onFollowToggle – optional (userId, currentlyFollowing) => void
 *   followingIds  – Set or array of ids the current viewer follows
 */
const FollowersModal = ({
  mode = "followers",
  userId,
  currentUserId,
  onClose,
  fetchList,
  onFollowToggle,
  onRemoveFollower,
  followingIds = [],
}) => {
  const navigate = useNavigate();
  const [list,     setList]     = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);
  const [search,   setSearch]   = useState("");
  const [page,     setPage]     = useState(0);
  const [hasMore,  setHasMore]  = useState(false);
  const [loadMore, setLoadMore] = useState(false);
  const [removeConfirmTarget, setRemoveConfirmTarget] = useState(null);
  const [removeFollowerLoading, setRemoveFollowerLoading] = useState(false);
  const [removeFollowerError, setRemoveFollowerError] = useState(null);
  const followingSet = useMemo(
    () => new Set(Array.isArray(followingIds) ? followingIds.map(String) : []),
    [followingIds]
  );
  const isOwn = currentUserId != null && userId != null && String(userId) === String(currentUserId);

  const PAGE_SIZE = 30;

  const load = useCallback(async (pageOffset = 0, append = false) => {
    if (append) setLoadMore(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await fetchList(userId, mode, PAGE_SIZE, pageOffset * PAGE_SIZE);
      const rows = Array.isArray(data) ? data : [];
      if (append) {
        setList(prev => {
          const seen = new Set(prev.map(u => String(u.id)));
          return [...prev, ...rows.filter(u => !seen.has(String(u.id)))];
        });
      } else {
        setList(rows);
      }
      setHasMore(rows.length === PAGE_SIZE);
      if (append) setPage(p => p + 1);
    } catch (err) {
      const code = err?.response?.data?.code;
      setError(
        code === 'ACCOUNT_PRIVATE'
          ? 'This account is private.'
          : `Could not load ${mode}. Please try again.`
      );
    } finally {
      setLoading(false);
      setLoadMore(false);
    }
  }, [userId, mode, fetchList]);

  useEffect(() => { load(0, false); }, [load]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return list;
    return list.filter(u =>
      (u.name || '').toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q)
    );
  }, [list, search]);

  const title = mode === "followers" ? "Followers" : "Following";

  const handleConfirmRemove = async () => {
    if (!removeConfirmTarget?.id || removeFollowerLoading || typeof onRemoveFollower !== 'function') return;
    setRemoveFollowerLoading(true);
    setRemoveFollowerError(null);
    try {
      const result = await onRemoveFollower(removeConfirmTarget);
      if (result?.ok) {
        setList(prev => prev.filter(item => String(item.id) !== String(removeConfirmTarget.id)));
        setRemoveConfirmTarget(null);
      } else {
        setRemoveFollowerError(result?.error || 'Could not remove follower. Please try again.');
      }
    } catch (_) {
      setRemoveFollowerError('Could not remove follower. Please try again.');
    } finally {
      setRemoveFollowerLoading(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 10100,
        background: 'var(--bg-primary)', display: 'flex', flexDirection: 'column',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: 'calc(12px + env(safe-area-inset-top)) 8px 12px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--bg-primary)',
        flexShrink: 0,
      }}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Back"
          style={{
            width: 44, height: 44, borderRadius: '50%', border: 'none',
            background: 'transparent', display: 'flex', alignItems: 'center',
            justifyContent: 'center', cursor: 'pointer', color: 'var(--text-primary)',
            flexShrink: 0,
          }}
        >
          <ArrowLeft size={22} />
        </button>
        <span style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', flex: 1 }}>
          {title}
        </span>
      </div>

      {/* Search */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        margin: '12px 16px 0',
        background: 'var(--bg-elevated, var(--bg-secondary))',
        border: '1px solid var(--border)',
        borderRadius: 12, padding: '0 12px', height: 44, flexShrink: 0,
      }}>
        <Search size={16} color="var(--text-muted)" />
        <input
          type="search"
          placeholder={`Search ${title.toLowerCase()}…`}
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{
            flex: 1, background: 'transparent', border: 'none', outline: 'none',
            fontSize: 15, color: 'var(--text-primary)', caretColor: 'var(--primary)',
          }}
          aria-label={`Search ${title.toLowerCase()}`}
        />
      </div>

      {removeFollowerError && (
        <div
          role="alert"
          style={{
            margin: '10px 16px 0',
            padding: '10px 12px',
            borderRadius: 10,
            border: '1px solid var(--border)',
            color: 'var(--error, #FF3B30)',
            fontSize: 13,
          }}
        >
          {removeFollowerError}
        </div>
      )}

      {removeConfirmTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm remove follower"
          style={{
            margin: '10px 16px 0',
            padding: 14,
            borderRadius: 12,
            background: 'var(--bg-elevated, var(--bg-secondary))',
            border: '1px solid var(--border)',
            flexShrink: 0,
          }}
        >
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
            Remove @{removeConfirmTarget.username || removeConfirmTarget.name || 'this user'}?
          </p>
          <p style={{ margin: '4px 0 12px', fontSize: 12, color: 'var(--text-muted)' }}>
            They will no longer follow you and will need to request again if your account is private.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => { setRemoveConfirmTarget(null); setRemoveFollowerError(null); }}
              style={{
                minHeight: 44, minWidth: 44, padding: '0 16px', borderRadius: 10,
                border: '1px solid var(--border)', background: 'var(--bg-primary)',
                color: 'var(--text-primary)', fontSize: 13, fontWeight: 600, cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={removeFollowerLoading}
              onClick={handleConfirmRemove}
              style={{
                minHeight: 44, minWidth: 44, padding: '0 16px', borderRadius: 10,
                border: 'none', background: 'var(--error, #FF3B30)',
                color: '#ffffff', fontSize: 13, fontWeight: 600,
                cursor: removeFollowerLoading ? 'not-allowed' : 'pointer',
                opacity: removeFollowerLoading ? 0.6 : 1,
              }}
            >
              {removeFollowerLoading ? 'Removing...' : 'Confirm'}
            </button>
          </div>
        </div>
      )}

      {/* List */}
      <div style={{ flex: 1, overflowY: 'auto', marginTop: 8, paddingBottom: 'env(safe-area-inset-bottom, 24px)' }}>
        {loading ? (
          // Skeleton
          <div style={{ padding: '0 16px' }}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0' }}>
                <div style={{ width: 48, height: 48, borderRadius: '50%', background: 'var(--bg-elevated, var(--bg-secondary))', flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ height: 13, width: '55%', borderRadius: 6, background: 'var(--bg-elevated, var(--bg-secondary))', marginBottom: 6 }} />
                  <div style={{ height: 11, width: '35%', borderRadius: 6, background: 'var(--bg-elevated, var(--bg-secondary))' }} />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div style={{ padding: '32px 24px', textAlign: 'center' }}>
            <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 16 }}>{error}</p>
            <button
              onClick={() => load(0, false)}
              style={{
                padding: '10px 24px', background: 'var(--bg-elevated, var(--bg-secondary))',
                border: '1px solid var(--border)', borderRadius: 10,
                color: 'var(--text-primary)', fontSize: 14, cursor: 'pointer',
              }}
            >
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '48px 24px', textAlign: 'center' }}>
            <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>
              {search
                ? `No results for "${search}"`
                : mode === 'followers'
                  ? 'No followers yet.'
                  : 'Not following anyone yet.'}
            </p>
          </div>
        ) : (
          <div style={{ padding: '0 16px' }}>
            {filtered.map(u => {
              const isCurrentUser = String(u.id) === String(currentUserId);
              const isFollowing = followingSet.has(String(u.id));
              return (
                <div
                  key={u.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12,
                    padding: '10px 0',
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => { onClose(); navigate(u.username ? `/u/${u.username}` : `/profile/${u.id}`); }}
                    style={{ flexShrink: 0, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                    aria-label={`View ${u.name || u.username}'s profile`}
                  >
                    <DefaultAvatar
                      size={48}
                      src={u.profilePic}
                      creatorId={u.id}
                      creatorName={u.name || u.username}
                    />
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => { onClose(); navigate(u.username ? `/u/${u.username}` : `/profile/${u.id}`); }}
                      style={{
                        background: 'none', border: 'none', cursor: 'pointer', padding: 0,
                        textAlign: 'left', display: 'block', width: '100%',
                      }}
                    >
                      <span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {u.name || u.username}
                      </span>
                      <span style={{ display: 'block', fontSize: 13, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        @{u.username}
                      </span>
                    </button>
                  </div>
                  {mode === 'followers' && isOwn && !isCurrentUser && typeof onRemoveFollower === 'function' && (
                    <button
                      type="button"
                      aria-label={`Remove ${u.name || u.username || 'follower'}`}
                      onClick={() => {
                        setRemoveFollowerError(null);
                        setRemoveConfirmTarget(u);
                      }}
                      style={{
                        minHeight: 44,
                        minWidth: 44,
                        padding: '0 14px',
                        borderRadius: 10,
                        border: '1px solid var(--border)',
                        background: 'var(--bg-elevated, var(--bg-secondary))',
                        color: 'var(--text-primary)',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      Remove
                    </button>
                  )}
                  {!isCurrentUser && onFollowToggle && (
                    <button
                      type="button"
                      onClick={() => onFollowToggle(u.id, isFollowing)}
                      aria-label={isFollowing ? `Unfollow ${u.name || u.username}` : `Follow ${u.name || u.username}`}
                      style={{
                        flexShrink: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        width: 44, height: 44, borderRadius: '50%',
                        background: isFollowing ? 'var(--bg-elevated, var(--bg-secondary))' : 'var(--primary)',
                        border: isFollowing ? '1px solid var(--border)' : 'none',
                        color: isFollowing ? 'var(--text-secondary)' : '#fff',
                        cursor: 'pointer',
                      }}
                    >
                      {isFollowing
                        ? <UserCheck size={18} />
                        : <UserPlus size={18} />}
                    </button>
                  )}
                </div>
              );
            })}
            {/* Load more */}
            {hasMore && !search && (
              <div style={{ padding: '16px 0', textAlign: 'center' }}>
                <button
                  onClick={() => load(page + 1, true)}
                  disabled={loadMore}
                  style={{
                    padding: '10px 32px', background: 'var(--bg-elevated, var(--bg-secondary))',
                    border: '1px solid var(--border)', borderRadius: 10,
                    color: 'var(--text-primary)', fontSize: 14, cursor: loadMore ? 'not-allowed' : 'pointer',
                    opacity: loadMore ? 0.6 : 1,
                  }}
                >
                  {loadMore ? 'Loading…' : 'Load more'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default FollowersModal;
