import React, { useEffect, useMemo, useState } from 'react';
import { API_URL } from '../../api';
import { dispatchPollUpdated } from '../../utils/engagementSync';

export function formatPollTimeRemaining(expiresAt, closedFlag = false) {
  if (closedFlag) return 'Poll closed';
  if (!expiresAt) return 'Poll active';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Poll closed';
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days >= 1) return `${days} ${days === 1 ? 'day' : 'days'} left`;
  const hours = Math.floor(diffMs / (60 * 60 * 1000));
  if (hours >= 1) return `${hours} ${hours === 1 ? 'hour' : 'hours'} left`;
  const mins = Math.max(1, Math.ceil(diffMs / (60 * 1000)));
  return `${mins}m left`;
}

function buildOptimisticPoll(prevPoll, optionIndex) {
  const prevVoteRaw = prevPoll?.viewerVote ?? prevPoll?.userVote ?? null;
  const prevVote =
    prevVoteRaw !== null && prevVoteRaw !== undefined && Number.isInteger(Number(prevVoteRaw))
      ? Number(prevVoteRaw)
      : null;

  if (prevVote === optionIndex) {
    return prevPoll;
  }

  let total = 0;
  const nextOptions = (prevPoll.options || []).map((opt, idx) => {
    let count = Number(opt?.votes || 0);
    if (prevVote !== null && idx === prevVote) {
      count = Math.max(0, count - 1);
    }
    if (idx === optionIndex) {
      count += 1;
    }
    total += count;
    return { ...opt, votes: count };
  });

  return {
    ...prevPoll,
    options: nextOptions,
    totalVotes: total,
    viewerVote: optionIndex,
    userVote: optionIndex,
  };
}

export function PollBlock({ post, onPollUpdated }) {
  const externalPoll = post?.poll_data || post?.pollData || null;
  const [pollState, setPollState] = useState(externalPoll);
  const [voting, setVoting] = useState(false);
  const [voteError, setVoteError] = useState('');

  useEffect(() => {
    setPollState(externalPoll);
  }, [post?.id, externalPoll]);

  const poll = pollState || externalPoll;

  const expiresAt = post?.poll_expires_at || poll?.expiresAt || null;
  const isExpired = Boolean(
    poll?.closed ||
      (expiresAt && Number.isFinite(new Date(expiresAt).getTime()) && new Date(expiresAt).getTime() <= Date.now())
  );

  const totalVotes = useMemo(() => {
    if (!poll || !Array.isArray(poll.options)) return 0;
    const sum = poll.options.reduce((acc, opt) => acc + Number(opt?.votes || 0), 0);
    if (Number.isFinite(Number(poll.totalVotes))) {
      return Math.max(sum, Number(poll.totalVotes));
    }
    return sum;
  }, [poll]);

  const maxVotes = useMemo(() => {
    if (!poll || !Array.isArray(poll.options)) return 0;
    return poll.options.reduce((max, opt) => Math.max(max, Number(opt?.votes || 0)), 0);
  }, [poll]);

  if (!poll || !Array.isArray(poll.options) || poll.options.length < 2) {
    return null;
  }

  const viewerVoteRaw = poll.viewerVote ?? poll.userVote ?? null;
  const viewerVote =
    viewerVoteRaw !== null && viewerVoteRaw !== undefined && Number.isInteger(Number(viewerVoteRaw))
      ? Number(viewerVoteRaw)
      : null;

  const handleVote = async (optionIndex, e) => {
    e.stopPropagation();
    if (voting || isExpired || !post?.id) return;
    if (viewerVote === optionIndex) return;

    const previousPoll = poll;
    const optimisticPoll = buildOptimisticPoll(previousPoll, optionIndex);
    setVoteError('');
    setPollState(optimisticPoll);
    setVoting(true);

    try {
      const res = await fetch(`${API_URL}/api/posts/${post.id}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optionIndex }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && (data?.poll_data || Array.isArray(data?.options))) {
        const nextPoll = data.poll_data || {
          ...previousPoll,
          options: data.options,
          totalVotes: data.totalVotes,
          viewerVote: data.viewerVote ?? data.userVote ?? optionIndex,
          userVote: data.viewerVote ?? data.userVote ?? optionIndex,
          expiresAt: data.expiresAt || expiresAt,
          closed: Boolean(data.closed),
        };
        setPollState(nextPoll);
        dispatchPollUpdated(post.id, nextPoll);
        onPollUpdated?.(nextPoll);
      } else {
        setPollState(previousPoll);
        if (res.status === 409 || data?.code === 'POLL_CLOSED') {
          setPollState((prev) => (prev ? { ...prev, closed: true } : prev));
          setVoteError('Poll closed');
        } else {
          setVoteError(data?.error || 'Could not record vote');
        }
      }
    } catch {
      setPollState(previousPoll);
      setVoteError('Network error while voting');
    } finally {
      setVoting(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-2 pt-1"
      onClick={(e) => e.stopPropagation()}
      data-testid="text-post-poll"
    >
      {poll.options.map((opt, idx) => {
        const votes = Number(opt?.votes || 0);
        const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
        const isWinner = maxVotes > 0 && votes === maxVotes;
        const isUserChoice = viewerVote === idx;
        return (
          <button
            key={`${idx}-${opt.text || idx}`}
            type="button"
            disabled={isExpired || voting}
            onClick={(e) => handleVote(idx, e)}
            data-testid={`poll-option-${idx}`}
            aria-pressed={isUserChoice}
            aria-label={`Vote for ${opt.text || opt.label}`}
            className="relative w-full min-h-[44px] rounded-[10px] border bg-[var(--bg-primary)]/40 overflow-hidden px-3 py-2 flex items-center justify-between text-left transition-colors disabled:cursor-default"
            style={{
              borderColor: isUserChoice ? '#FF073A' : 'var(--border)',
            }}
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
              className={`relative z-10 text-[14px] font-semibold flex items-center gap-1.5 ${isWinner || isUserChoice ? '' : 'text-[var(--text-primary)]'}`}
              style={isWinner || isUserChoice ? { color: '#FF073A' } : undefined}
            >
              <span>{opt.text || opt.label}</span>
              {isUserChoice && (
                <span aria-hidden="true" className="text-[13px] font-bold">
                  ✓
                </span>
              )}
            </span>
            <span className="relative z-10 text-[13px] font-semibold tabular-nums text-[var(--text-muted)]">
              {pct}%
            </span>
          </button>
        );
      })}
      <div
        className="text-[12px] text-[var(--text-muted)] font-medium flex items-center justify-between gap-2"
        data-testid="poll-footer"
      >
        <span>
          {totalVotes.toLocaleString()} {totalVotes === 1 ? 'vote' : 'votes'} ·{' '}
          {formatPollTimeRemaining(expiresAt, isExpired)}
        </span>
        {voteError && (
          <span role="alert" className="text-[#FF073A]">
            {voteError}
          </span>
        )}
      </div>
    </div>
  );
}

export default PollBlock;
