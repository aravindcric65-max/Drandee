import React, { useState, useEffect, useCallback } from 'react';
import { ExternalLink, Plus, Trash2, X, Check, AlertCircle } from 'lucide-react';

const MAX_LINKS = 3;

function validateUrl(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { ok: false, msg: 'URL is required' };
  // Allow input without protocol — auto-prefix https://
  const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(url);
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { ok: false, msg: 'Enter a valid URL (e.g. https://example.com)' };
    }
    return { ok: true, url };
  } catch {
    return { ok: false, msg: 'Enter a valid URL (e.g. https://example.com)' };
  }
}

function domainLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const LinkInBio = ({ userId, isOwn }) => {
  const [links, setLinks] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [urlError, setUrlError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const fetchLinks = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/profile/links/${userId}`);
      const data = await res.json();
      if (data.success) setLinks(data.links);
    } catch (err) {
      console.error('Failed to fetch links', err);
    }
  }, [userId]);

  useEffect(() => { fetchLinks(); }, [fetchLinks]);

  const handleSave = async () => {
    if (links.length >= MAX_LINKS) {
      setUrlError(`Maximum ${MAX_LINKS} links allowed`);
      return;
    }
    const { ok, url: normalizedUrl, msg } = validateUrl(urlInput);
    if (!ok) { setUrlError(msg); return; }

    const title = titleInput.trim() || domainLabel(normalizedUrl);
    setSaving(true);
    setUrlError('');
    try {
      const res = await fetch('/api/profile/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, url: normalizedUrl }),
      });
      const data = await res.json();
      if (data.success) {
        setLinks((prev) => [...prev, data.link]);
        setShowForm(false);
        setUrlInput('');
        setTitleInput('');
      } else {
        setUrlError(data.error || 'Failed to save link');
      }
    } catch (err) {
      setUrlError('Network error. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (linkId) => {
    setDeleting(linkId);
    try {
      await fetch(`/api/profile/links/${linkId}`, { method: 'DELETE' });
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
    } catch (err) {
      console.error('Failed to delete link', err);
    } finally {
      setDeleting(null);
    }
  };

  const handleCancel = () => {
    setShowForm(false);
    setUrlInput('');
    setTitleInput('');
    setUrlError('');
  };

  const handleLinkClick = async (link) => {
    window.open(link.url, '_blank', 'noopener,noreferrer');
    try {
      await fetch(`/api/profile/links/${link.id}/click`, { method: 'POST' });
    } catch (e) {
      // non-critical
    }
  };

  const hasLinks = links.length > 0;
  const canAdd = isOwn && links.length < MAX_LINKS;
  const atLimit = isOwn && links.length >= MAX_LINKS;

  if (!hasLinks && !isOwn) return null;

  return (
    <div style={{ width: '100%', maxWidth: 400, marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Existing links */}
      {links.map((link) => (
        <div
          key={link.id}
          style={{ display: 'flex', alignItems: 'center', gap: 8 }}
        >
          <button
            onClick={() => handleLinkClick(link)}
            style={{
              flex: 1, background: 'var(--bg-elevated, rgba(255,255,255,0.05))',
              border: '1px solid var(--border)', borderRadius: 12,
              padding: '11px 14px', color: 'var(--text-primary)',
              fontSize: 14, fontWeight: 600,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              cursor: 'pointer', transition: 'background 0.15s', textAlign: 'left',
              minHeight: 44,
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
              {link.title}
            </span>
            <ExternalLink size={15} style={{ color: 'var(--text-muted)', flexShrink: 0, marginLeft: 8 }} />
          </button>
          {isOwn && (
            <button
              onClick={() => handleDelete(link.id)}
              disabled={deleting === link.id}
              style={{
                width: 36, height: 44, borderRadius: 10, border: '1px solid var(--border)',
                background: 'transparent', cursor: 'pointer', display: 'flex',
                alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                opacity: deleting === link.id ? 0.4 : 1,
              }}
              aria-label="Delete link"
            >
              <Trash2 size={15} style={{ color: 'var(--error, #FF3B30)' }} />
            </button>
          )}
        </div>
      ))}

      {/* Add link form */}
      {isOwn && showForm && (
        <div style={{
          background: 'var(--bg-elevated, rgba(255,255,255,0.05))',
          border: '1px solid var(--border)', borderRadius: 14, padding: '14px 14px 10px',
          display: 'flex', flexDirection: 'column', gap: 8,
        }}>
          <input
            type="url"
            placeholder="https://yoursite.com"
            value={urlInput}
            onChange={(e) => { setUrlInput(e.target.value); setUrlError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') handleCancel(); }}
            autoFocus
            style={{
              background: 'var(--bg-primary)', border: `1px solid ${urlError ? 'var(--error, #FF3B30)' : 'var(--border)'}`,
              borderRadius: 9, padding: '9px 12px', fontSize: 14,
              color: 'var(--text-primary)', outline: 'none', width: '100%', boxSizing: 'border-box',
            }}
            aria-label="Link URL"
          />
          <input
            type="text"
            placeholder="Label (optional)"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') handleCancel(); }}
            style={{
              background: 'var(--bg-primary)', border: '1px solid var(--border)',
              borderRadius: 9, padding: '9px 12px', fontSize: 14,
              color: 'var(--text-primary)', outline: 'none', width: '100%', boxSizing: 'border-box',
            }}
            aria-label="Link label"
          />
          {urlError && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--error, #FF3B30)', fontSize: 12 }}>
              <AlertCircle size={13} />
              <span>{urlError}</span>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button
              onClick={handleCancel}
              style={{
                padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border)',
                background: 'transparent', color: 'var(--text-secondary)', fontSize: 13,
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, minHeight: 36,
              }}
            >
              <X size={14} /> Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              style={{
                padding: '7px 16px', borderRadius: 8, border: 'none',
                background: 'var(--primary, #7F77DD)', color: '#fff', fontSize: 13,
                fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer',
                opacity: saving ? 0.65 : 1,
                display: 'flex', alignItems: 'center', gap: 4, minHeight: 36,
              }}
            >
              <Check size={14} /> {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {/* Add link button */}
      {canAdd && !showForm && (
        <button
          onClick={() => setShowForm(true)}
          style={{
            background: 'transparent', border: '1px dashed var(--border)', borderRadius: 12,
            padding: '10px 14px', color: 'var(--text-muted)', fontSize: 14,
            fontWeight: 500, cursor: 'pointer', display: 'flex', alignItems: 'center',
            justifyContent: 'center', gap: 6, transition: 'border-color 0.15s, color 0.15s',
            minHeight: 44, width: '100%',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--primary)'; e.currentTarget.style.color = 'var(--primary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-muted)'; }}
          aria-label="Add link to bio"
        >
          <Plus size={16} />
          Add link
        </button>
      )}

      {/* At limit message */}
      {atLimit && !showForm && (
        <p style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', margin: 0 }}>
          Maximum {MAX_LINKS} links · <button onClick={() => {}} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 11, cursor: 'default', padding: 0 }}>Remove one to add another</button>
        </p>
      )}
    </div>
  );
};

export default LinkInBio;
