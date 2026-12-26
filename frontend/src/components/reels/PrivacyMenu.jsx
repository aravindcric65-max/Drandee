import React, { useState } from 'react';
import { SlashIcon, MuteIcon, FlagIcon, ShieldIcon, DownloadIcon, BookmarkIcon } from './ReelsIcons';
import { resolveMediaUrl } from '../../utils/mediaUrl';

const API_BASE = (process.env.REACT_APP_API_URL || "").replace(/\/$/, "") + "/api";
const REPORT_REASONS = [
  { id: 'inappropriate', label: 'Inappropriate content',  emoji: '🚫' },
  { id: 'harassment',    label: 'Harassment or bullying', emoji: '😡' },
  { id: 'hate_speech',   label: 'Hate speech',            emoji: '⚠️' },
  { id: 'violence',      label: 'Violence or danger',     emoji: '🆘' },
  { id: 'misinformation',label: 'Misinformation',         emoji: '📢' },
  { id: 'spam',          label: 'Spam or misleading',     emoji: '📨' },
  { id: 'other',         label: 'Other',                  emoji: '💬' },
];

const CONTENT_CATEGORIES = [
  'Comedy', 'Dance', 'Food', 'Travel', 'Gaming', 'Sports',
  'Beauty', 'Fashion', 'Tech', 'News', 'Music', 'Other',
];

const PRIVACY_OPTIONS = ['Public', 'Friends Only', 'Private'];

const Row = ({ icon, label, sub, labelStyle = {}, onClick, right, danger, testId }) => (
  <button
    type="button"
    data-testid={testId}
    onClick={onClick}
    style={{
      display: 'flex', alignItems: 'center', gap: 14,
      minHeight: 48,
      background: 'none', border: 'none',
      borderBottom: '1px solid rgba(255,255,255,0.06)',
      padding: '12px 0', cursor: 'pointer', textAlign: 'left', width: '100%',
    }}
  >
    <div style={{
      width: 24, height: 24, flexShrink: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      color: danger ? '#FF073A' : '#FFFFFF',
    }}>
      {icon}
    </div>
    <div style={{ flex: 1 }}>
      <div style={{ fontSize: 14, fontWeight: 500, color: danger ? '#FF073A' : '#FFFFFF', ...labelStyle }}>{label}</div>
      {sub && <div style={{ fontSize: 11.5, color: '#9CA3AF', marginTop: 2 }}>{sub}</div>}
    </div>
    {right}
  </button>
);

export const PrivacyMenu = ({
  post, isMuted, isSaved = false, user, speed,
  onNotInterested, onMute, onReport, onBlock,
  onDownload, onSave, onViewProfile, onToggleSpeedControl, onPrivacyUpdated, onClose}) => {
  const [view, setView] = useState('main'); // main | report | content | confirmBlock | privacy | about
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportDone, setReportDone] = useState(false);
  const [selectedPrivacy, setSelectedPrivacy] = useState(() => {
    const v = String(post?.visibility || 'public').toLowerCase();
    if (v === 'private') return 'Private';
    if (v === 'friends' || v === 'followers') return 'Friends Only';
    return 'Public';
  });
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyMsg, setPrivacyMsg] = useState('');
  const [blocking, setBlocking] = useState(false);
  const [blockDone, setBlockDone] = useState(false);
  const [notIntDone, setNotIntDone] = useState(false);

  if (!post) return null;

  const ownerId = post.creatorId ?? post.creator_id ?? post.userId ?? post.user_id ?? post.creator?.id;
  const creatorLabel = post.creator?.username || post.creatorName || post.username || 'creator';
  const isSelf = Boolean(user?.id && ownerId && String(ownerId) === String(user.id));
  const isFollowingOwner = Boolean(
    ownerId && Array.isArray(user?.following) && user.following.some((id) => String(id) === String(ownerId))
  );
  const allowDownload = post.allowDownload !== false;
  const resolvedVideoUrl = resolveMediaUrl(post.videoUrl || post.content?.videoUrl);

  /* ── API helpers ── */
  const apiPost = async (path, body = {}) => {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json'},
      body: JSON.stringify(body)});
    return res.json();
  };

  const handleReport = async (reasonId) => {
    setReportSubmitting(true);
    try {
      if (onReport) {
        await onReport(post.id, reasonId);
      } else {
        await apiPost(`/reports/post/${post.id}`, { reason: reasonId, category: reasonId });
      }
      setReportDone(true);
      setTimeout(() => onClose(), 1200);
    } catch {
      setReportDone(true);
    } finally {
      setReportSubmitting(false);
    }
  };

  const handleBlock = async () => {
    if (!ownerId) return;
    setBlocking(true);
    try {
      await apiPost(`/engagement/block/${ownerId}`);
      onBlock && onBlock(ownerId);
      setBlockDone(true);
      setTimeout(() => onClose(), 1400);
    } catch {
      setBlockDone(true);
    } finally {
      setBlocking(false);
    }
  };

  const handleDownloadClick = () => {
    if (!allowDownload || !resolvedVideoUrl) return;
    const safeCreator = String(creatorLabel).replace(/^@/, '').replace(/[^a-z0-9_-]/gi, '_') || 'creator';
    const filename = `${safeCreator}-${post.id}.mp4`;
    const isCrossOrigin = (() => {
      try {
        if (/^(blob|data):/i.test(resolvedVideoUrl)) return false;
        return new URL(resolvedVideoUrl, window.location.href).origin !== window.location.origin;
      } catch {
        return true;
      }
    })();

    const link = document.createElement('a');
    link.href = resolvedVideoUrl;
    link.download = filename;
    link.rel = 'noopener noreferrer';

    if (isCrossOrigin) {
      if (onDownload) onDownload(resolvedVideoUrl);
      else window.open(resolvedVideoUrl, '_blank', 'noopener,noreferrer');
    } else {
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    onClose();
  };

  const handleNotInterested = async () => {
    onNotInterested && onNotInterested(post.id);
    setNotIntDone(true);
    setTimeout(() => onClose(), 600);
  };

  const handleHideCategory = async (category) => {
    try {
      await apiPost('/engagement/content-preferences', { category, action: 'hide' });
    } catch { /* silent */ }
    onNotInterested && onNotInterested(post.id);
    setTimeout(() => onClose(), 700);
  };

  const handleSave = async () => {
    onSave && onSave(post.id);
    onClose();
  };

  const handleSavePrivacy = async () => {
    const visMap = { Public: 'public', 'Friends Only': 'friends', Private: 'private' };
    const visibility = visMap[selectedPrivacy];
    if (!visibility) {
      setPrivacyMsg('Please choose a supported audience option');
      return;
    }
    setSavingPrivacy(true);
    setPrivacyMsg('');
    try {
      const res = await fetch(`${API_BASE}/upload/posts/${post.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onPrivacyUpdated?.(post.id, visibility);
        setView('main');
      } else {
        setPrivacyMsg(data?.error?.message || data?.error || 'Could not update audience');
      }
    } catch {
      setPrivacyMsg('Could not update audience');
    } finally {
      setSavingPrivacy(false);
    }
  };

  /* ── Overlay wrapper ── */
  return (
    <div
      data-testid="reels-more-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="More options"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', zIndex: 210, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', animation: 'fadeIn 0.2s ease' }}
      onClick={onClose}
    >
      <div
        data-testid="reels-more-sheet"
        className="reels-half-sheet"
        style={{ position: 'relative', zIndex: 220, width: '100%', maxWidth: 540, height: '50dvh', minHeight: 320, maxHeight: '70dvh', background: 'var(--bg-elevated, #1C1C22)', color: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTop: '1px solid var(--border, #2E2E38)', padding: '0 20px calc(32px + env(safe-area-inset-bottom, 0px))', overflowY: 'auto', overscrollBehavior: 'contain', animation: 'slideUp 0.28s cubic-bezier(0.4,0,0.2,1)', boxShadow: '0 -12px 48px rgba(0,0,0,0.6)' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Handle */}
        <div data-testid="reels-more-handle" style={{ width: 36, height: 4, flexShrink: 0, background: 'rgba(255,255,255,0.18)', borderRadius: 2, margin: '10px auto 4px' }} />

        {/* ══ REPORT VIEW ══ */}
        {view === 'report' && (
          <>
            <p style={{ fontSize: 15, fontWeight: 700, color: '#fff', textAlign: 'center', margin: '10px 0 4px' }}>Report this video</p>
            <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', textAlign: 'center', marginBottom: 14 }}>Your report is anonymous and confidential</p>

            {reportDone ? (
              <div style={{ textAlign: 'center', padding: '24px 0' }}>
                <div style={{ fontSize: 36, marginBottom: 10 }}>✅</div>
                <p style={{ fontSize: 15, fontWeight: 600, color: '#4CAF50' }}>Report submitted</p>
                <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 4 }}>We'll review this content within 24h</p>
              </div>
            ) : (
              <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 14, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                {REPORT_REASONS.map((r, i) => (
                  <button
                    key={r.id}
                    type="button"
                    disabled={reportSubmitting}
                    onClick={() => handleReport(r.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 14,
                      width: '100%', background: 'none', border: 'none',
                      borderBottom: i < REPORT_REASONS.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none',
                      padding: '14px 16px', cursor: reportSubmitting ? 'wait' : 'pointer',
                      opacity: reportSubmitting ? 0.6 : 1}}
                  >
                    <span style={{ fontSize: 20, flexShrink: 0 }}>{r.emoji}</span>
                    <span style={{ fontSize: 14, color: '#fff', fontWeight: 400 }}>{r.label}</span>
                    <span style={{ marginLeft: 'auto', fontSize: 16, color: 'rgba(255,255,255,0.25)' }}>›</span>
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={() => setView('main')} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', padding: '14px 0', fontSize: 14, cursor: 'pointer', width: '100%', textAlign: 'center', marginTop: 8 }}>
              Back
            </button>
          </>
        )}

        {/* ══ HIDE CONTENT TYPE VIEW ══ */}
        {view === 'content' && (
          <>
            <p style={{ fontSize: 15, fontWeight: 700, color: '#fff', textAlign: 'center', margin: '10px 0 4px' }}>Hide this type of content</p>
            <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', textAlign: 'center', marginBottom: 14 }}>Choose a content category to see less of</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
              {CONTENT_CATEGORIES.map(cat => (
                <button key={cat} type="button" onClick={() => handleHideCategory(cat)}
                  style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 20, padding: '7px 14px', color: '#fff', fontSize: 13, cursor: 'pointer', transition: 'background 0.15s' }}>
                  {cat}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setView('main')} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', padding: '12px 0', fontSize: 14, cursor: 'pointer', width: '100%', textAlign: 'center' }}>
              Back
            </button>
          </>
        )}

        {/* ══ ABOUT VIEW ══ */}
        {view === 'about' && (
          <>
            <p style={{ fontSize: 15, fontWeight: 700, color: '#fff', textAlign: 'center', margin: '10px 0 16px' }}>About this reel</p>
            <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 14, border: '1px solid rgba(255,255,255,0.07)', overflow: 'hidden', marginBottom: 16 }}>
              {[
                { label: 'Creator', value: `@${creatorLabel}` },
                { label: 'Posted', value: post.createdAt ? new Date(post.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : 'Unknown' },
                { label: 'Audio', value: post.audioName || 'Original Audio' },
                { label: 'Views', value: (post.watchCount || post.views || 0).toLocaleString() },
                { label: 'Respects', value: (post.totalRespects || 0).toLocaleString() },
                { label: 'Downloads', value: post.allowDownload ? 'Allowed' : 'Not allowed' },
              ].map((item, i, arr) => (
                <div key={item.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '13px 16px', borderBottom: i < arr.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none' }}>
                  <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.45)' }}>{item.label}</span>
                  <span style={{ fontSize: 13, color: '#fff', fontWeight: 500 }}>{item.value}</span>
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setView('main')} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', padding: '12px 0', fontSize: 14, cursor: 'pointer', width: '100%', textAlign: 'center' }}>
              Back
            </button>
          </>
        )}

        {/* ══ PRIVACY VIEW ══ */}
        {view === 'privacy' && (
          <>
            <p style={{ fontSize: 15, fontWeight: 700, color: '#fff', textAlign: 'center', margin: '10px 0 4px' }}>Who can see this?</p>
            <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', textAlign: 'center', marginBottom: 14 }}>Manage audience for this reel</p>
            <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 14, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden', marginBottom: 16 }}>
              {PRIVACY_OPTIONS.map((opt, i) => (
                <button key={opt} type="button" onClick={() => setSelectedPrivacy(opt)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', background: 'none', border: 'none', borderBottom: i < PRIVACY_OPTIONS.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none', padding: '14px 16px', cursor: 'pointer' }}>
                  <span style={{ fontSize: 14, color: '#fff' }}>{opt}</span>
                  {selectedPrivacy === opt && <span style={{ color: 'var(--primary)', fontSize: 18, fontWeight: 700 }}>✓</span>}
                </button>
              ))}
            </div>
            {privacyMsg && (
              <p style={{ color: 'var(--error, #ef4444)', fontSize: 12, textAlign: 'center', marginBottom: 10 }}>{privacyMsg}</p>
            )}
            <button type="button" onClick={handleSavePrivacy} disabled={savingPrivacy} style={{ background: '#FF073A', color: '#FFFFFF', border: 'none', borderRadius: 12, padding: '13px', fontSize: 14, fontWeight: 600, cursor: savingPrivacy ? 'wait' : 'pointer', opacity: savingPrivacy ? 0.65 : 1, width: '100%', marginBottom: 8 }}>
              {savingPrivacy ? 'Saving...' : 'Save'}
            </button>
            <button type="button" onClick={() => setView('main')} style={{ background: 'none', border: 'none', color: '#9CA3AF', padding: '10px', fontSize: 14, cursor: 'pointer', width: '100%', textAlign: 'center' }}>
              Back
            </button>
          </>
        )}

        {/* ══ CONFIRM BLOCK VIEW ══ */}
        {view === 'confirmBlock' && !isSelf && (
          <>
            <p style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF', textAlign: 'center', margin: '10px 0 4px' }}>
              Block @{creatorLabel}?
            </p>
            <p style={{ fontSize: 12, color: '#9CA3AF', textAlign: 'center', marginBottom: 16 }}>
              You won't see their content again
            </p>
            {blockDone ? (
              <div style={{ padding: '16px 0', color: '#FFFFFF', fontSize: 13, fontWeight: 600, textAlign: 'center' }}>
                Creator blocked
              </div>
            ) : (
              <button
                type="button"
                data-testid="confirm-block-btn"
                onClick={handleBlock}
                disabled={blocking}
                style={{ background: '#FF073A', color: '#FFFFFF', border: 'none', borderRadius: 12, minHeight: 48, padding: '13px', fontSize: 14, fontWeight: 600, cursor: blocking ? 'wait' : 'pointer', opacity: blocking ? 0.65 : 1, width: '100%', marginBottom: 8 }}
              >
                {blocking ? 'Blocking...' : `Block @${creatorLabel}`}
              </button>
            )}
            <button type="button" onClick={() => setView('main')} style={{ background: 'none', border: 'none', color: '#9CA3AF', minHeight: 48, padding: '10px', fontSize: 14, cursor: 'pointer', width: '100%', textAlign: 'center' }}>
              Back
            </button>
          </>
        )}

        {/* ══ MAIN VIEW (FLATTENED LIST) ══ */}
        {view === 'main' && (
          <>
            <p style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF', textAlign: 'center', margin: '10px 0 6px' }}>More options</p>

            <div data-testid="reels-more-flat-list" style={{ display: 'flex', flexDirection: 'column' }}>
              <Row
                testId="more-row-speed"
                icon={<DownloadIcon />}
                label="Playback speed"
                sub={speed ? `${speed}x` : 'Normal'}
                onClick={() => { onToggleSpeedControl && onToggleSpeedControl(); onClose(); }}
              />

              {notIntDone ? (
                <div style={{ padding: '12px 0', minHeight: 48, color: '#9CA3AF', fontSize: 13, textAlign: 'center', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  Got it — we'll show fewer similar posts
                </div>
              ) : (
                <Row
                  testId="more-row-not-interested"
                  icon={<SlashIcon />}
                  label="Not interested"
                  sub="Show less similar content"
                  onClick={handleNotInterested}
                />
              )}

              <Row
                testId="more-row-save"
                icon={<BookmarkIcon active={isSaved} />}
                label={isSaved ? 'Remove from saved' : 'Save'}
                sub={isSaved ? 'Already in your saved reels' : 'Save this reel to your collection'}
                onClick={handleSave}
              />

              <Row
                testId="more-row-mute"
                icon={<MuteIcon />}
                label={isMuted ? `Unmute @${creatorLabel}` : `Mute @${creatorLabel}`}
                sub={isMuted ? "You'll see their posts again" : "Their reels won't appear in your feed"}
                right={
                  <div style={{ width: 38, height: 22, borderRadius: 11, background: isMuted ? '#FF073A' : 'rgba(255,255,255,0.14)', position: 'relative', transition: 'background 0.2s', flexShrink: 0 }}>
                    <div style={{ width: 18, height: 18, borderRadius: '50%', background: '#FFFFFF', position: 'absolute', top: 2, left: isMuted ? 18 : 2, transition: 'left 0.2s' }} />
                  </div>
                }
                onClick={() => { onMute && ownerId && onMute(ownerId); onClose(); }}
              />

              <Row
                testId="more-row-report"
                icon={<FlagIcon />}
                danger
                label="Report this video"
                sub="Inappropriate, spam, harassment, etc."
                onClick={() => setView('report')}
              />

              <Row
                testId="more-row-content"
                icon={<SlashIcon />}
                label="Hide this type of content"
                sub="Manage the categories you see"
                onClick={() => setView('content')}
              />

              {!isSelf && (
                blockDone ? (
                  <div style={{ padding: '12px 0', minHeight: 48, color: '#FFFFFF', fontSize: 13, textAlign: 'center', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    Creator blocked
                  </div>
                ) : (
                  <Row
                    testId="more-row-block"
                    icon={<ShieldIcon />}
                    danger
                    label={`Block @${creatorLabel}`}
                    sub="You won't see their content again"
                    onClick={() => setView('confirmBlock')}
                  />
                )
              )}

              <Row
                testId="more-row-about"
                icon={<ShieldIcon />}
                label="About this reel"
                sub="Upload date, audio, engagement stats"
                onClick={() => setView('about')}
              />

              <Row
                testId="more-row-profile"
                icon={<ShieldIcon />}
                label="View creator profile"
                sub={`Open @${creatorLabel}'s profile${isFollowingOwner ? ' · Following' : ''}`}
                onClick={() => { onViewProfile && ownerId && onViewProfile(ownerId); onClose(); }}
              />

              {isSelf && (
                <Row
                  testId="more-row-privacy"
                  icon={<ShieldIcon />}
                  label="Audience / Privacy"
                  sub="Change who can see this reel"
                  onClick={() => setView('privacy')}
                />
              )}

              {allowDownload && resolvedVideoUrl ? (
                <Row
                  testId="more-row-download"
                  icon={<DownloadIcon />}
                  label="Download"
                  sub="Save to your device"
                  onClick={handleDownloadClick}
                />
              ) : (
                <Row
                  testId="more-row-download-disabled"
                  icon={<DownloadIcon />}
                  label="Download not available"
                  sub={allowDownload ? 'Video URL unavailable' : 'Creator has disabled downloads'}
                  labelStyle={{ color: '#9CA3AF' }}
                  onClick={() => {}}
                />
              )}
            </div>

            <button type="button" onClick={onClose} style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, color: '#9CA3AF', minHeight: 48, padding: '12px', fontSize: 14, fontWeight: 500, cursor: 'pointer', width: '100%', marginTop: 12, textAlign: 'center' }}>
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default PrivacyMenu;
