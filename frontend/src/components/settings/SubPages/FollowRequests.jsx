import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, UserCheck } from 'lucide-react';
import DefaultAvatar from '../../DefaultAvatar';
import { resolveMediaUrl } from '../../../utils/mediaUrl';

function Spinner() {
  return (
    <div className="flex items-center justify-center py-16" role="status" aria-label="Loading follow requests">
      <div className="w-8 h-8 border-2 border-[var(--border)] border-t-[var(--primary)] rounded-full animate-spin" />
    </div>
  );
}

function getRequestErrorMessage(status, data, fallback) {
  if (status === 429 || data?.code === 'REQUEST_COOLDOWN') {
    return 'Try again later';
  }
  if (status === 503 || data?.code === 'FOLLOW_REQUESTS_UNAVAILABLE') {
    return 'Follow requests are temporarily unavailable. Please try again.';
  }
  if (status === 403 && data?.code === 'ACCOUNT_PRIVATE') {
    return data?.error || 'This account is private.';
  }
  return data?.error || fallback;
}

export default function FollowRequests({ onCountChange }) {
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [pendingIds, setPendingIds] = useState(() => new Set());
  const requestsRef = useRef([]);
  const inFlightRef = useRef(new Set());
  const feedbackTimerRef = useRef(null);

  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);

  useEffect(() => () => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
  }, []);

  const showFeedback = useCallback((msg, type = 'success') => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    setFeedback({ msg, type });
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 3500);
  }, []);

  const broadcastCount = useCallback((count) => {
    onCountChange?.(count);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('follow_requests_updated', { detail: { count } }));
    }
  }, [onCountChange]);

  const loadRequests = useCallback(async (signal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/user/follow-requests', signal ? { signal } : undefined);
      let data = {};
      try {
        data = await res.json();
      } catch (_) {}

      if (!res.ok || !data?.success) {
        if (!signal?.aborted) {
          setLoadError(
            getRequestErrorMessage(
              res.status,
              data,
              'Could not load follow requests. Please try again.'
            )
          );
          setLoading(false);
        }
        return;
      }

      const list = Array.isArray(data.requests) ? data.requests : [];
      if (!signal?.aborted) {
        requestsRef.current = list;
        setRequests(list);
        broadcastCount(list.length);
        setLoading(false);
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setLoadError('Follow requests are temporarily unavailable. Please try again.');
      setLoading(false);
    }
  }, [broadcastCount]);

  useEffect(() => {
    const controller = new AbortController();
    loadRequests(controller.signal);
    return () => controller.abort();
  }, [loadRequests]);

  const handleDecision = async (reqItem, action) => {
    if (!reqItem?.id || inFlightRef.current.has(reqItem.id)) return;

    const current = requestsRef.current;
    const originalIndex = current.findIndex((r) => r.id === reqItem.id);
    if (originalIndex === -1) return;

    inFlightRef.current.add(reqItem.id);
    setPendingIds((prev) => {
      const next = new Set(prev);
      next.add(reqItem.id);
      return next;
    });

    // Optimistic removal
    const optimisticList = current.filter((r) => r.id !== reqItem.id);
    requestsRef.current = optimisticList;
    setRequests(optimisticList);
    broadcastCount(optimisticList.length);

    try {
      const res = await fetch(`/api/user/follow-requests/${reqItem.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      let data = {};
      try {
        data = await res.json();
      } catch (_) {}

      if (!res.ok || !data?.success) {
        // Rollback to original position on failure
        setRequests((prev) => {
          if (prev.some((r) => r.id === reqItem.id)) return prev;
          const restored = [...prev];
          restored.splice(Math.min(originalIndex, restored.length), 0, reqItem);
          requestsRef.current = restored;
          broadcastCount(restored.length);
          return restored;
        });
        showFeedback(
          getRequestErrorMessage(res.status, data, `Failed to ${action} request. Please try again.`),
          'error'
        );
        return;
      }

      const handle = reqItem.user?.username ? `@${reqItem.user.username}` : (reqItem.user?.name || 'user');
      showFeedback(action === 'approve' ? `Approved ${handle}` : `Declined ${handle}`, 'success');
      if (action === 'approve' && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('profile_updated'));
      }
    } catch (_) {
      setRequests((prev) => {
        if (prev.some((r) => r.id === reqItem.id)) return prev;
        const restored = [...prev];
        restored.splice(Math.min(originalIndex, restored.length), 0, reqItem);
        requestsRef.current = restored;
        broadcastCount(restored.length);
        return restored;
      });
      showFeedback(`Failed to ${action} request. Please try again.`, 'error');
    } finally {
      inFlightRef.current.delete(reqItem.id);
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(reqItem.id);
        return next;
      });
    }
  };

  if (loading) return <Spinner />;

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto">
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Pending requests
            </h2>
            <span
              data-testid="follow-requests-count-badge"
              aria-label={`${requests.length} pending follow requests`}
              className="min-w-[24px] h-6 px-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text-primary)] text-[12px] font-semibold inline-flex items-center justify-center"
            >
              {requests.length}
            </span>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`mb-4 px-4 py-3 rounded-xl text-[14px] font-medium border ${
              feedback.type === 'error'
                ? 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/30'
                : 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border-[var(--border)]'
            }`}
          >
            {feedback.msg}
          </div>
        )}

        {loadError ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center text-center py-14 px-6 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] gap-4"
          >
            <p className="text-[15px] text-[var(--text-primary)]">{loadError}</p>
            <button
              type="button"
              onClick={() => loadRequests()}
              className="min-h-[44px] min-w-[44px] px-5 py-2.5 rounded-xl text-[14px] font-semibold bg-[var(--primary-btn,var(--primary))] text-white hover:opacity-90 transition-opacity"
            >
              Retry
            </button>
          </div>
        ) : requests.length === 0 ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center text-center py-16 px-4 gap-3 text-[var(--text-muted)]"
          >
            <UserCheck size={36} aria-hidden="true" className="text-[var(--text-muted)]" />
            <p className="text-[16px] font-semibold text-[var(--text-primary)]">
              No pending follow requests
            </p>
            <p className="text-[14px] text-[var(--text-secondary)] max-w-[320px]">
              When someone asks to follow your private account, their request will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]" aria-label="Pending follow requests">
            {requests.map((reqItem) => {
              const requester = reqItem.user || {};
              const displayName = requester.name || requester.username || 'User';
              const isBusy = pendingIds.has(reqItem.id);
              const targetRoute = requester.username
                ? `/u/${encodeURIComponent(requester.username)}`
                : requester.id
                  ? `/profile/${requester.id}`
                  : null;

              return (
                <li
                  key={reqItem.id}
                  className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 py-3.5"
                >
                  <button
                    type="button"
                    onClick={() => { if (targetRoute) navigate(targetRoute); }}
                    className="flex items-center gap-3 flex-1 min-w-0 min-h-[44px] text-left bg-transparent border-0 p-0 cursor-pointer"
                  >
                    <DefaultAvatar
                      size={44}
                      src={resolveMediaUrl(requester.profilePic)}
                      creatorId={requester.id}
                      creatorName={displayName}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-[15px] font-medium text-[var(--text-primary)] truncate">
                          {displayName}
                        </span>
                        {requester.isVerified && (
                          <CheckCircle2
                            size={14}
                            aria-label="Verified creator"
                            className="flex-shrink-0 text-[var(--accent-gold,#F59E0B)]"
                          />
                        )}
                      </div>
                      {requester.username && (
                        <span className="block text-[13px] text-[var(--text-muted)] truncate">
                          @{requester.username}
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Approve ${displayName}`}
                      onClick={() => handleDecision(reqItem, 'approve')}
                      className="min-h-[44px] min-w-[44px] px-4 rounded-xl text-[13px] font-semibold bg-[var(--primary-btn,var(--primary))] text-white disabled:opacity-60 cursor-pointer transition-opacity"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Decline ${displayName}`}
                      onClick={() => handleDecision(reqItem, 'decline')}
                      className="min-h-[44px] min-w-[44px] px-4 rounded-xl text-[13px] font-semibold bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border)] disabled:opacity-60 cursor-pointer transition-colors"
                    >
                      Decline
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
