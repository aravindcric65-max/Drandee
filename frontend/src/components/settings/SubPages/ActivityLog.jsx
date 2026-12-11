import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Film, FileText, Image, AlertTriangle, RefreshCw, ChevronRight } from 'lucide-react';

const TABS = [
  { id: 'media', label: 'Media', icon: Film, endpoint: '/api/activity/saved-videos' },
  { id: 'post', label: 'Posts', icon: Image, endpoint: '/api/activity/saved-posts' },
  { id: 'text', label: 'Text', icon: FileText, endpoint: '/api/activity/comments' },
];

function relTime(d) {
  if (!d) return '';
  const m = Math.floor((Date.now() - new Date(d)) / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ago';
  return new Date(d).toLocaleDateString();
}

function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 px-3 py-3 border-b border-[var(--border)] animate-pulse" aria-hidden="true">
      <div className="w-9 h-9 rounded-lg bg-[var(--border)] flex-shrink-0" />
      <div className="flex-1 space-y-1.5">
        <div className="h-3 bg-[var(--border)] rounded w-3/4" />
        <div className="h-3 bg-[var(--border)] rounded w-1/2" />
      </div>
    </div>
  );
}

function EntryRow({ item, onOpen }) {
  const text = (item.content || '').slice(0, 60);
  const author = item.post_author || '';
  const date = item.created_at;
  return (
    <button
      onClick={() => onOpen(item)}
      className="w-full flex items-center gap-3 px-3 py-3 border-b border-[var(--border)] hover:bg-[var(--bg-elevated)] text-left transition-colors"
      aria-label={(text || 'Entry') + (author ? ' by ' + author : '')}
    >
      <div className="w-9 h-9 rounded-lg bg-[var(--bg-elevated)] flex items-center justify-center flex-shrink-0 text-[var(--text-secondary)]">
        <Image size={16} aria-hidden="true" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-[var(--text-primary)] truncate leading-5">{text || 'No caption'}</p>
        <p className="text-[11px] text-[var(--text-muted)] leading-4">{author ? '@' + author + ' · ' : ''}{relTime(date)}</p>
      </div>
      <ChevronRight size={16} className="text-[var(--text-muted)] flex-shrink-0" aria-hidden="true" />
    </button>
  );
}
export default function ActivityLog() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('media');
  const [data, setData] = useState({});
  const [loading, setLoading] = useState({});
  const [error, setError] = useState({});
  const tabRefs = useRef({});

  const fetchTab = useCallback(async (tabId) => {
    const tab = TABS.find((t) => t.id === tabId);
    if (!tab) return;
    setLoading((p) => ({ ...p, [tabId]: true }));
    setError((p) => ({ ...p, [tabId]: null }));
    try {
      const res = await fetch(tab.endpoint);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to load');
      setData((p) => ({ ...p, [tabId]: json.activity || [] }));
    } catch (err) {
      setError((p) => ({ ...p, [tabId]: err.message || 'Failed to load' }));
    } finally {
      setLoading((p) => ({ ...p, [tabId]: false }));
    }
  }, []);

  useEffect(() => {
    if (data[activeTab] === undefined && !loading[activeTab]) {
      fetchTab(activeTab);
    }
  }, [activeTab, data, loading, fetchTab]);

  const handleTabKey = useCallback((e, tabId) => {
    const ids = TABS.map((t) => t.id);
    const idx = ids.indexOf(tabId);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = ids[(idx + 1) % ids.length];
      setActiveTab(next);
      tabRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = ids[(idx - 1 + ids.length) % ids.length];
      setActiveTab(prev);
      tabRefs.current[prev]?.focus();
    }
  }, []);

  const handleOpen = useCallback((item) => {
    if (item.post_id) {
      navigate('/reels?postId=' + item.post_id);
    } else if (item.post_author) {
      navigate('/u/' + item.post_author);
    }
  }, [navigate]);

  const tabItems = data[activeTab] || [];
  const isLoading = loading[activeTab];
  const tabError = error[activeTab];

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto space-y-5">
        <div role="tablist" aria-label="Activity types" className="flex gap-1 p-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)]">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                id={'tab-' + t.id}
                role="tab"
                aria-selected={activeTab === t.id}
                aria-controls={'panel-' + t.id}
                ref={(el) => { tabRefs.current[t.id] = el; }}
                onClick={() => setActiveTab(t.id)}
                onKeyDown={(e) => handleTabKey(e, t.id)}
                tabIndex={activeTab === t.id ? 0 : -1}
                className={'flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-[13px] font-semibold transition-colors min-h-[36px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ' + (activeTab === t.id ? 'bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]')}
              >
                <Icon size={14} aria-hidden="true" /> {t.label}
              </button>
            );
          })}
        </div>
        <div id={'panel-' + activeTab} role="tabpanel" aria-labelledby={'tab-' + activeTab} className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] overflow-hidden">
          {isLoading && (
            <div aria-label="Loading activity" aria-busy="true">{[0,1,2,3].map((i) => <SkeletonRow key={i} />)}</div>
          )}
          {tabError && !isLoading && (
            <div className="flex flex-col items-center gap-3 py-12 text-center" role="alert">
              <AlertTriangle size={24} className="text-[var(--error)]" aria-hidden="true" />
              <p className="text-[13px] text-[var(--text-secondary)]">{tabError}</p>
              <button onClick={() => fetchTab(activeTab)} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-[13px] font-semibold min-h-[44px]">
                <RefreshCw size={14} aria-hidden="true" /> Retry
              </button>
            </div>
          )}
          {!isLoading && !tabError && tabItems.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-12 text-center">
              <p className="text-[14px] font-medium text-[var(--text-secondary)]">No activity yet</p>
              <p className="text-[12px] text-[var(--text-muted)]">Your saved and interacted content will appear here.</p>
            </div>
          )}
          {!isLoading && !tabError && tabItems.length > 0 && (
            <div>{tabItems.map((item, i) => <EntryRow key={item.save_id || item.respect_id || item.id || i} item={item} onOpen={handleOpen} />)}</div>
          )}
        </div>
      </div>
    </div>
  );
}
