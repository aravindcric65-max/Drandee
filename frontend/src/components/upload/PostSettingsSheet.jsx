import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { lockScroll, unlockScroll } from '../../utils/scrollLock';
import './PostSettingsSheet.css';

export default function PostSettingsSheet({
  isOpen,
  onClose,
  visibility,
  onVisibilityChange,
  allowComments,
  onAllowCommentsChange,
  allowReuse,
  onAllowReuseChange,
  hideLikeCount,
  onHideLikeCountChange,
  replyPolicy,
  onReplyPolicyChange,
  commentsOffWindow,
  onCommentsOffWindowChange,
  category,
  onCategoryChange,
  categories = [],
  location,
  onLocationChange,
  shareToReels,
  onShareToReelsChange,
  isPortraitVideo = false,
  scheduledAt,
  onScheduledAtChange,
  portfolio,
  onPortfolioChange,
  onSaveDraft,
}) {
  useEffect(() => {
    if (!isOpen) {
      unlockScroll('post-settings-sheet');
      return undefined;
    }
    lockScroll('post-settings-sheet');
    return () => {
      unlockScroll('post-settings-sheet');
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="post-settings-backdrop"
      role="presentation"
      onClick={onClose}
      data-testid="post-settings-backdrop"
    >
      <section
        className="post-settings-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Post settings"
        data-testid="post-settings-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="post-settings-sheet__handle" aria-hidden="true" />
        <header className="post-settings-sheet__header">
          <h2 className="post-settings-sheet__title">Post settings</h2>
          <button
            type="button"
            className="post-settings-sheet__close"
            onClick={onClose}
            aria-label="Close post settings"
          >
            <X size={20} />
          </button>
        </header>

        <div className="post-settings-sheet__body">
          {/* GROUP 1: WHO CAN SEE */}
          <div className="post-settings-group">
            <h3 className="post-settings-group__heading">WHO CAN SEE</h3>
            <div className="post-settings-radios" role="radiogroup" aria-label="Visibility">
              {[
                { value: 'public', label: 'Public' },
                { value: 'friends', label: 'Friends' },
                { value: 'private', label: 'Private' },
              ].map((opt) => {
                const active = visibility === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`post-settings-radio${active ? ' post-settings-radio--active' : ''}`}
                  >
                    <input
                      type="radio"
                      name="settings-visibility"
                      value={opt.value}
                      checked={active}
                      onChange={() => onVisibilityChange(opt.value)}
                      style={{ accentColor: '#ff073a' }}
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* GROUP 2: INTERACTIONS */}
          <div className="post-settings-group">
            <h3 className="post-settings-group__heading">INTERACTIONS</h3>

            <label className="post-settings-toggle" htmlFor="settings-allow-comments">
              <span>Allow comments</span>
              <input
                id="settings-allow-comments"
                type="checkbox"
                checked={allowComments}
                onChange={(e) => onAllowCommentsChange(e.target.checked)}
                className="post-settings-checkbox"
              />
            </label>

            <label className="post-settings-toggle" htmlFor="settings-allow-reuse">
              <span>Allow reuse / Remix</span>
              <input
                id="settings-allow-reuse"
                type="checkbox"
                checked={allowReuse}
                onChange={(e) => onAllowReuseChange(e.target.checked)}
                className="post-settings-checkbox"
              />
            </label>

            <label className="post-settings-toggle" htmlFor="settings-hide-likes">
              <span>Hide like count</span>
              <input
                id="settings-hide-likes"
                type="checkbox"
                checked={hideLikeCount}
                onChange={(e) => onHideLikeCountChange(e.target.checked)}
                className="post-settings-checkbox"
              />
            </label>

            <div className="post-settings-field">
              <label htmlFor="settings-reply-policy" className="post-settings-field__label">
                Reply policy
              </label>
              <select
                id="settings-reply-policy"
                value={replyPolicy}
                onChange={(e) => onReplyPolicyChange(e.target.value)}
                className="post-settings-control"
              >
                <option value="everyone">Everyone</option>
                <option value="friends">Friends</option>
                <option value="no_one">No one</option>
              </select>
            </div>

            {allowComments && (
              <div className="post-settings-field">
                <label htmlFor="settings-comments-off" className="post-settings-field__label">
                  Turn off comments automatically
                </label>
                <select
                  id="settings-comments-off"
                  value={commentsOffWindow}
                  onChange={(e) => onCommentsOffWindowChange(e.target.value)}
                  className="post-settings-control"
                >
                  <option value="">Never</option>
                  <option value="24h">After 24 hours</option>
                  <option value="7d">After 7 days</option>
                </select>
              </div>
            )}
          </div>

          {/* GROUP 3: DETAILS */}
          <div className="post-settings-group">
            <h3 className="post-settings-group__heading">DETAILS</h3>

            <div className="post-settings-field">
              <label htmlFor="settings-category" className="post-settings-field__label">
                Category
              </label>
              <select
                id="settings-category"
                value={category}
                onChange={(e) => onCategoryChange(e.target.value)}
                className="post-settings-control"
              >
                <option value="">Select category (optional)</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="post-settings-field">
              <label htmlFor="settings-location" className="post-settings-field__label">
                Location
              </label>
              <input
                id="settings-location"
                type="text"
                maxLength={120}
                value={location}
                onChange={(e) => onLocationChange(e.target.value.slice(0, 120))}
                placeholder="Add city or place"
                className="post-settings-control"
              />
            </div>

            <label className="post-settings-toggle" htmlFor="settings-share-reels">
              <span>Share to Reels</span>
              <input
                id="settings-share-reels"
                type="checkbox"
                checked={isPortraitVideo ? shareToReels : false}
                disabled={!isPortraitVideo}
                onChange={(e) => onShareToReelsChange(e.target.checked)}
                className="post-settings-checkbox"
              />
            </label>
          </div>

          {/* GROUP 4: ADVANCED */}
          <div className="post-settings-group">
            <h3 className="post-settings-group__heading">ADVANCED</h3>

            <div className="post-settings-field">
              <label htmlFor="settings-schedule" className="post-settings-field__label">
                Schedule post
              </label>
              <input
                id="settings-schedule"
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => onScheduledAtChange(e.target.value)}
                className="post-settings-control"
              />
            </div>

            <label className="post-settings-toggle" htmlFor="settings-portfolio">
              <span>Also add to Portfolio</span>
              <input
                id="settings-portfolio"
                type="checkbox"
                checked={portfolio}
                onChange={(e) => onPortfolioChange(e.target.checked)}
                className="post-settings-checkbox"
              />
            </label>

            <button
              type="button"
              className="post-settings-draft-btn"
              onClick={onSaveDraft}
            >
              Save draft
            </button>
          </div>
        </div>

        <footer className="post-settings-sheet__footer">
          <button
            type="button"
            className="post-settings-done-btn"
            onClick={onClose}
          >
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}
