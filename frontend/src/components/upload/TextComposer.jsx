import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart2, Film, Image as ImageIcon, Link2, X } from 'lucide-react';
import { useChunkedUpload } from '../../hooks/useChunkedUpload';
import { extractHashtags, extractUrls } from '../../utils/textFormat';
import { dispatchNewPostPublished } from '../../utils/engagementSync';
import { publishToast } from '../../context/PublishToastContext';
import { computeSampledChecksum } from '../../utils/uploadClient';
import { lockScroll, unlockScroll } from '../../utils/scrollLock';
import { API_URL } from '../../api';
import './TextComposer.css';

const MAX_TEXT_CHARS = 500;
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50MB
const MAX_POLL_OPTIONS = 4;
const MAX_POLL_OPTION_CHARS = 80;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export default function TextComposer({
  isOpen,
  onClose,
  onPublished,
  uploadHookOptions = {},
  fetchImpl,
}) {
  const [textBody, setTextBody] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [replyPolicy, setReplyPolicy] = useState('everyone');

  // Images
  const [images, setImages] = useState([]); // { id, name, dataUrl, previewUrl }
  const imageInputRef = useRef(null);

  // Video (reuses chunked upload hook)
  const [videoFile, setVideoFile] = useState(null);
  const videoInputRef = useRef(null);
  const chunkUpload = useChunkedUpload(uploadHookOptions);

  // Poll
  const [showPoll, setShowPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollDurationDays, setPollDurationDays] = useState(1);

  // Link preview
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkPreview, setLinkPreview] = useState(null);
  const [linkLoading, setLinkLoading] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [isPosting, setIsPosting] = useState(false);

  const textareaRef = useRef(null);
  const dragStartYRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      lockScroll('text-composer');
      const id = setTimeout(() => {
        textareaRef.current?.focus();
      }, 40);
      return () => {
        clearTimeout(id);
        unlockScroll('text-composer');
      };
    }
    unlockScroll('text-composer');
    return undefined;
  }, [isOpen]);

  const detectedUrls = useMemo(() => extractUrls(textBody), [textBody]);
  const detectedTags = useMemo(() => extractHashtags(textBody), [textBody]);

  // Auto-grow textarea height without internal scrolling until viewport bounds
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(140, el.scrollHeight)}px`;
  }, [textBody, isOpen]);

  const linkCountError = detectedUrls.length > 2 ? 'Max 2 links per post' : '';

  const pollValidation = useMemo(() => {
    if (!showPoll) return { valid: true, options: [], reason: '' };
    const cleaned = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (cleaned.length < 2) {
      return { valid: false, options: cleaned, reason: 'Add at least 2 poll options' };
    }
    for (const opt of cleaned) {
      if (opt.length > MAX_POLL_OPTION_CHARS) {
        return { valid: false, options: cleaned, reason: 'Poll options must be 80 chars or less' };
      }
    }
    const unique = new Set(cleaned.map((o) => o.toLowerCase()));
    if (unique.size !== cleaned.length) {
      return { valid: false, options: cleaned, reason: 'Poll options must be unique' };
    }
    return { valid: true, options: cleaned, reason: '' };
  }, [showPoll, pollOptions]);

  const hasContentOrAttachment =
    textBody.trim().length > 0 ||
    images.length > 0 ||
    Boolean(videoFile) ||
    Boolean(linkPreview) ||
    (showPoll && pollValidation.valid && pollValidation.options.length >= 2);

  const canPost =
    !isPosting &&
    !linkCountError &&
    (!showPoll || pollValidation.valid) &&
    hasContentOrAttachment &&
    textBody.length <= MAX_TEXT_CHARS;

  if (!isOpen) return null;

  const handleTextChange = (e) => {
    const val = e.target.value;
    setTextBody(val.length > MAX_TEXT_CHARS ? val.slice(0, MAX_TEXT_CHARS) : val);
    setErrorMsg('');
  };

  const applyFormat = (kind) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? textBody.length;
    const end = el?.selectionEnd ?? textBody.length;
    const selected = textBody.slice(start, end);
    let nextText = textBody;

    if (kind === 'bold') {
      const insertion = `**${selected || 'bold'}**`;
      nextText = textBody.slice(0, start) + insertion + textBody.slice(end);
    } else if (kind === 'italic') {
      const insertion = `_${selected || 'italic'}_`;
      nextText = textBody.slice(0, start) + insertion + textBody.slice(end);
    } else {
      const prefix = kind === 'ul' ? '- ' : kind === 'ol' ? '1. ' : '> ';
      const needsNewline = start > 0 && textBody[start - 1] !== '\n' ? '\n' : '';
      nextText = textBody.slice(0, start) + needsNewline + prefix + textBody.slice(start);
    }

    setTextBody(nextText.slice(0, MAX_TEXT_CHARS));
    textareaRef.current?.focus();
  };

  const handlePickImages = async (e) => {
    const picked = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (picked.length === 0) return;
    setErrorMsg('');

    const slotsLeft = MAX_IMAGES - images.length;
    if (slotsLeft <= 0) {
      setErrorMsg('Max 4 images per post');
      return;
    }

    const added = [];
    for (const file of picked.slice(0, slotsLeft)) {
      if (!ALLOWED_IMAGE_MIMES.has(String(file.type || '').toLowerCase())) {
        setErrorMsg('Images must be JPEG, PNG, or WebP');
        return;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        setErrorMsg('Images must be 8MB or less');
        return;
      }
      const dataUrl = await readFileAsDataUrl(file);
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        dataUrl,
        previewUrl: dataUrl,
      });
    }
    setImages((prev) => [...prev, ...added].slice(0, MAX_IMAGES));
  };

  const handlePickVideo = (e) => {
    const file = e.target?.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;
    if (file.size > MAX_VIDEO_BYTES) {
      setErrorMsg('Video too large (max 50MB)');
      return;
    }
    setErrorMsg('');
    setVideoFile(file);
  };

  const handleFetchLinkPreview = async () => {
    const raw = linkUrlInput.trim() || detectedUrls[0] || '';
    if (!raw) {
      setErrorMsg('Enter an https:// URL first');
      return;
    }
    setLinkLoading(true);
    setErrorMsg('');
    try {
      const fn = fetchImpl || window.fetch;
      const res = await fn(`${API_URL}/api/link-preview?url=${encodeURIComponent(raw)}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'Could not load link preview');
      }
      setLinkPreview({
        title: data.title || raw,
        description: data.description || '',
        image: data.image || null,
        site: data.site || '',
        url: data.url || raw,
      });
      setShowLinkInput(false);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to fetch link preview');
    } finally {
      setLinkLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!canPost) return;
    setIsPosting(true);
    setErrorMsg('');

    try {
      let uploadedVideoUrl = null;
      let uploadedThumbUrl = null;
      if (videoFile) {
        const checksum = await computeSampledChecksum(videoFile);
        const resUpload = await chunkUpload.startUpload(videoFile, { checksum });
        if (!resUpload?.videoUrl) {
          throw new Error(chunkUpload.error || 'Video upload failed');
        }
        uploadedVideoUrl = resUpload.videoUrl;
        uploadedThumbUrl = resUpload.thumbnailUrl || null;
      }

      const fn = fetchImpl || window.fetch;
      const payload = {
        post_type: showPoll ? 'poll' : 'text',
        text_body: textBody.trim(),
        tags: detectedTags,
        visibility,
        reply_policy: replyPolicy,
        ...(images.length > 0 ? { imageDataUrls: images.map((im) => im.dataUrl) } : {}),
        ...(uploadedVideoUrl ? { videoUrl: uploadedVideoUrl, thumbnailUrl: uploadedThumbUrl } : {}),
        ...(showPoll
          ? {
              poll_data: {
                options: pollValidation.options,
                durationDays: pollDurationDays,
              },
            }
          : {}),
        ...(linkPreview ? { link_preview: linkPreview } : {}),
      };

      const res = await fn(`${API_URL}/api/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not publish post');
      }

      dispatchNewPostPublished(data.post);
      publishToast.show({
        type: 'success',
        title: 'Posted · Your post is live',
        postId: data.post?.id ?? null,
        action: {
          label: 'View',
          to: data.post?.id ? `/post/${data.post.id}` : '/feed',
        },
      });
      onPublished?.(data.post);
    } catch (err) {
      const msg = err?.message || 'Could not publish post';
      setErrorMsg(msg);
      publishToast.show({
        type: 'error',
        title: "Couldn't publish. Tap to retry.",
        action: { onClick: handleSubmit },
      });
    } finally {
      setIsPosting(false);
    }
  };

  const charCount = textBody.length;
  const counterClass =
    charCount >= MAX_TEXT_CHARS
      ? 'text-composer__counter text-composer__counter--max'
      : charCount >= 450
      ? 'text-composer__counter text-composer__counter--amber'
      : 'text-composer__counter';

  return (
    <div
      className="text-composer-scrim"
      data-testid="text-composer-scrim"
      role="presentation"
    >
      <section
        className="text-composer-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Text post composer"
        data-testid="text-composer"
      >
        <div
          className="text-composer__handle-row"
          onPointerDown={(e) => {
            dragStartYRef.current = e.clientY;
          }}
          onPointerUp={(e) => {
            if (dragStartYRef.current !== null && e.clientY - dragStartYRef.current > 80) {
              onClose?.();
            }
            dragStartYRef.current = null;
          }}
        >
          <div className="text-composer__handle" aria-hidden="true" />
        </div>

        <header className="text-composer__header">
          <button
            type="button"
            className="text-composer__close-btn"
            onClick={onClose}
            aria-label="Close composer"
          >
            <X size={20} />
          </button>
          <h1 className="text-composer__header-title">New post</h1>
          <button
            type="button"
            className="text-composer__post-btn"
            disabled={!canPost}
            onClick={handleSubmit}
            aria-label={isPosting ? 'Posting' : 'Post'}
            data-testid="composer-header-post-btn"
          >
            {isPosting ? 'Posting' : 'Post'}
          </button>
        </header>

        <div className="text-composer__body">
          <div className="text-composer__editor-wrap">
            <textarea
              ref={textareaRef}
              className="text-composer__textarea"
              placeholder="What's on your mind?"
              aria-label="Post text"
              maxLength={MAX_TEXT_CHARS}
              value={textBody}
              onChange={handleTextChange}
            />
          </div>

          {(detectedTags.length > 0 || detectedUrls.length > 0) && (
            <div className="text-composer__detected-bar" aria-label="Detected tags and links">
              {detectedTags.map((t) => (
                <span key={`tag-${t}`} className="text-composer__detected-tag">
                  #{t}
                </span>
              ))}
              {detectedUrls.map((u, idx) => (
                <span key={`url-${idx}`} className="text-composer__detected-url">
                  {u}
                </span>
              ))}
            </div>
          )}

          <div className="text-composer__counter-row">
            <span className={counterClass} data-testid="text-composer-counter">
              {charCount} / {MAX_TEXT_CHARS}
            </span>
          </div>

          {/* Inline validation errors */}
          {(linkCountError || errorMsg) && (
            <div className="text-composer__error" role="alert">
              {linkCountError || errorMsg}
            </div>
          )}

          {/* Markdown-lite formatting strip */}
          <div className="text-composer__format-strip" role="toolbar" aria-label="Text formatting">
            <button type="button" className="text-composer__fmt-btn" onClick={() => applyFormat('bold')} aria-label="Bold">
              <strong>B</strong>
            </button>
            <button type="button" className="text-composer__fmt-btn" onClick={() => applyFormat('italic')} aria-label="Italic">
              <em>I</em>
            </button>
            <button type="button" className="text-composer__fmt-btn" onClick={() => applyFormat('ul')} aria-label="Bullet list">
              • list
            </button>
            <button type="button" className="text-composer__fmt-btn" onClick={() => applyFormat('ol')} aria-label="Numbered list">
              1. list
            </button>
            <button type="button" className="text-composer__fmt-btn" onClick={() => applyFormat('quote')} aria-label="Quote block">
              “ quote
            </button>
          </div>

          {/* Attach row (12px gap) */}
          <div className="text-composer__attach-row" aria-label="Attachments">
            <input
              ref={imageInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePickImages}
              className="sr-only"
              aria-label="Attach images"
              data-testid="composer-image-input"
            />
            <button
              type="button"
              className="text-composer__attach-btn"
              onClick={() => imageInputRef.current?.click()}
              aria-label="Image"
            >
              <ImageIcon size={16} />
              <span>Image</span>
            </button>

            <input
              ref={videoInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm"
              onChange={handlePickVideo}
              className="sr-only"
              aria-label="Attach video"
              data-testid="composer-video-input"
            />
            <button
              type="button"
              className="text-composer__attach-btn"
              onClick={() => videoInputRef.current?.click()}
              aria-label="Video"
            >
              <Film size={16} />
              <span>Video</span>
            </button>

            <button
              type="button"
              className={`text-composer__attach-btn${showPoll ? ' text-composer__attach-btn--active' : ''}`}
              onClick={() => setShowPoll((p) => !p)}
              aria-label="Poll"
            >
              <BarChart2 size={16} />
              <span>Poll</span>
            </button>

            <button
              type="button"
              className={`text-composer__attach-btn${showLinkInput || linkPreview ? ' text-composer__attach-btn--active' : ''}`}
              onClick={() => setShowLinkInput((p) => !p)}
              aria-label="Link"
            >
              <Link2 size={16} />
              <span>Link</span>
            </button>
          </div>

          {/* Attached images grid */}
          {images.length > 0 && (
            <div className="text-composer__thumbs" data-testid="composer-image-grid">
              {images.map((im) => (
                <div key={im.id} className="text-composer__thumb">
                  <img src={im.previewUrl} alt={im.name || 'Attachment'} />
                  <button
                    type="button"
                    className="text-composer__thumb-remove"
                    onClick={() => setImages((prev) => prev.filter((x) => x.id !== im.id))}
                    aria-label={`Remove ${im.name || 'attachment'}`}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Attached video chip */}
          {videoFile && (
            <div className="text-composer__panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Video attached: {videoFile.name}</span>
                <button
                  type="button"
                  className="text-composer__fmt-btn"
                  onClick={() => setVideoFile(null)}
                  aria-label="Remove video"
                >
                  Remove
                </button>
              </div>
              {chunkUpload.state === 'uploading' && (
                <div role="progressbar" aria-valuenow={Math.round(chunkUpload.progress?.percent || 0)} aria-valuemin={0} aria-valuemax={100}>
                  Uploading video ({Math.round(chunkUpload.progress?.percent || 0)}%)
                </div>
              )}
            </div>
          )}

          {/* Inline Poll Builder */}
          {showPoll && (
            <div className="text-composer__panel" data-testid="composer-poll-panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 14 }}>Poll</strong>
                <button
                  type="button"
                  className="text-composer__fmt-btn"
                  onClick={() => {
                    setShowPoll(false);
                    setPollOptions(['', '']);
                  }}
                >
                  Remove poll
                </button>
              </div>
              {pollOptions.map((opt, idx) => (
                <div key={`poll-opt-${idx}`} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    className="text-composer__input"
                    maxLength={MAX_POLL_OPTION_CHARS}
                    placeholder={`Option ${idx + 1}`}
                    aria-label={`Poll option ${idx + 1}`}
                    value={opt}
                    onChange={(e) => {
                      const next = [...pollOptions];
                      next[idx] = e.target.value;
                      setPollOptions(next);
                    }}
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      className="text-composer__fmt-btn"
                      onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove option ${idx + 1}`}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {pollOptions.length < MAX_POLL_OPTIONS && (
                <button
                  type="button"
                  className="text-composer__fmt-btn"
                  onClick={() => setPollOptions((prev) => [...prev, ''])}
                >
                  + Add option
                </button>
              )}
              <div className="text-composer__chip-row" role="group" aria-label="Poll duration">
                {[1, 3, 7].map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`text-composer__chip${pollDurationDays === d ? ' text-composer__chip--active' : ''}`}
                    onClick={() => setPollDurationDays(d)}
                  >
                    {d} {d === 1 ? 'day' : 'days'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Link Preview Builder */}
          {showLinkInput && (
            <div className="text-composer__panel" data-testid="composer-link-panel">
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="url"
                  className="text-composer__input"
                  placeholder="https://example.com"
                  aria-label="Link preview URL"
                  value={linkUrlInput}
                  onChange={(e) => setLinkUrlInput(e.target.value)}
                />
                <button
                  type="button"
                  className="text-composer__fmt-btn"
                  onClick={handleFetchLinkPreview}
                  disabled={linkLoading}
                >
                  {linkLoading ? 'Loading...' : 'Preview'}
                </button>
              </div>
            </div>
          )}

          {linkPreview && (
            <div className="text-composer__panel" data-testid="composer-link-preview-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#9ca3af' }}>{linkPreview.site}</span>
                <button
                  type="button"
                  className="text-composer__fmt-btn"
                  onClick={() => setLinkPreview(null)}
                  aria-label="Remove link preview"
                >
                  Remove
                </button>
              </div>
              {linkPreview.image && (
                <img
                  src={linkPreview.image}
                  alt={linkPreview.title || 'Link preview'}
                  style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 10 }}
                />
              )}
              <strong style={{ fontSize: 14 }}>{linkPreview.title}</strong>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <footer className="text-composer__footer">
          <div className="text-composer__footer-left">
            <select
              aria-label="Who can see this"
              className="text-composer__select-pill"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
            >
              <option value="public">Public</option>
              <option value="friends">Friends</option>
              <option value="private">Private</option>
            </select>

            <select
              aria-label="Replies"
              className="text-composer__select-pill"
              value={replyPolicy}
              onChange={(e) => setReplyPolicy(e.target.value)}
            >
              <option value="everyone">Replies: Everyone</option>
              <option value="friends">Replies: Friends</option>
              <option value="no_one">Replies: No one</option>
            </select>
          </div>

          <button
            type="button"
            className="text-composer__post-btn"
            disabled={!canPost}
            onClick={handleSubmit}
            aria-label={isPosting ? 'Posting now' : 'Publish post'}
          >
            {isPosting ? 'Posting' : 'Post'}
          </button>
        </footer>
      </section>
    </div>
  );
}
