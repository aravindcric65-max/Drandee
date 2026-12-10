import React, { useState, useEffect, useCallback, useRef, useReducer } from 'react';
import { Monitor, Smartphone, Globe, LogIn, AlertTriangle, Info, ChevronDown, RefreshCw, Shield, Trash2 } from 'lucide-react';

// ── Helpers ─────────────────────────────────────────────────────────────────

function relativeTime(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function groupByDay(items, dateKey) {
  const today    = new Date(); today.setHours(0,0,0,0);
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  const groups = { Today: [], Yesterday: [], Earlier: [] };
  items.forEach(item => {
    const d = new Date(item[dateKey]); d.setHours(0,0,0,0);
    if (d.getTime() === today.getTime()) groups.Today.push(item);
    else if (d.getTime() === yesterday.getTime()) groups.Yesterday.push(item);
    else groups.Earlier.push(item);
  });
  return groups;
}

function platformIcon(platform, device) {
  const p = (platform || device || '').toLowerCase();
  if (p.includes('mobile') || p.includes('ios') || p.includes('android')) {
    return <Smartphone size={18} aria-hidden="true" />;
  }
  return <Monitor size={18} aria-hidden="true" />;
}

function StatusBadge({ status }) {
  const isSuccess = (status || '').toUpperCase() === 'SUCCESS' || (status || '').toUpperCase() === 'ACTIVE';
  const isFailed  = (status || '').toUpperCase() === 'FAILED' || (status || '').toUpperCase() === 'BLOCKED';
  const label = status || 'Unknown';
  if (isSuccess) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-[var(--border)] text-[var(--text-secondary)] bg-[var(--bg-elevated)]" aria-label={`Status: ${label}`}>
        <LogIn size={11} aria-hidden="true" /> {label}
      </span>
    );
  }
  if (isFailed) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-[var(--error)]/40 text-[var(--error)] bg-[var(--error)]/10" aria-label={`Status: ${label}`}>
        <AlertTriangle size={11} aria-hidden="true" /> {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-[var(--border)] text-[var(--text-muted)] bg-[var(--bg-elevated)]" aria-label={`Status: ${label}`}>
      <Info size={11} aria-hidden="true" /> {label}
    </span>
  );
}

// ── Skeleton ─────────────────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] animate-pulse" aria-hidden="true">
      <div className="w-9 h-9 rounded-full bg-[var(--border)] flex-shrink-0" />
      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="h-3 bg-[var(--border)] rounded w-3/4" />
        <div className="h-3 bg-[var(--border)] rounded w-1/2" />
      </div>
      <div className="h-5 w-16 bg-[var(--border)] rounded-full" />
    </div>
  );
}

function SkeletonGroup({ rows = 3 }) {
  return (
    <div className="space-y-2">
      <div className="h-3 bg-[var(--border)] rounded w-16 mb-3 animate-pulse" aria-hidden="true" />
      {Array.from({ length: rows }).map((_, i) => <SkeletonRow key={i} />)}
    </div>
  );
}

// ── Item rows ────────────────────────────────────────────────────────────────

function LoginRow({ item }) {
  const ts = item.createdAt || item.created_at;
  const dateStr = ts ? new Date(ts).toLocaleString() : '';
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]">
      <div className="w-9 h-9 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-center flex-shrink-0 text-[var(--text-secondary)]">
        {platformIcon(item.platform, item.device)}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-[var(--text-primary)] truncate leading-5">
          {[item.device, item.browser].filter(Boolean).join(' · ') || 'Unknown device'}
        </p>
        <p className="text-[12px] text-[var(--text-muted)] leading-5">
          {item.provider ? <span className="capitalize">{item.provider.replace('.com','')}</span> : null}
          {item.provider && item.ip ? ' · ' : null}
          {item.ip || null}
        </p>
        <p className="text-[11px] text-[var(--text-muted)] leading-5">
          <time dateTime={ts} title={dateStr}>{relativeTime(ts)}</time>
        </p>
      </div>
      <div className="flex-shrink-0 pt-0.5">
        <StatusBadge status={item.status} />
      </div>
    </div>
  );
}

function SessionRow({ item }) {
  const ts = item.lastActive || item.last_active || item.createdAt || item.created_at;
  const dateStr = ts ? new Date(ts).toLocaleString() : '';
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]">
      <div className="w-9 h-9 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-center flex-shrink-0 text-[var(--text-secondary)]">
        {platformIcon(item.platform, item.device)}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-[var(--text-primary)] truncate leading-5">
          {[item.device, item.browser].filter(Boolean).join(' · ') || 'Unknown device'}
        </p>
        <p className="text-[12px] text-[var(--text-muted)] leading-5">{item.ip || 'Unknown IP'}</p>
        <p className="text-[11px] text-[var(--text-muted)] leading-5">
          Last active: <time dateTime={ts} title={dateStr}>{relativeTime(ts)}</time>
        </p>
      </div>
    </div>
  );
}

function AccountRow({ item }) {
  const ts = item.createdAt || item.created_at;
  const dateStr = ts ? new Date(ts).toLocaleString() : '';
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]">
      <div className="w-9 h-9 rounded-full bg-[var(--error)]/10 border border-[var(--error)]/20 flex items-center justify-center flex-shrink-0 text-[var(--error)]">
        <Trash2 size={18} aria-hidden="true" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-[var(--text-primary)] leading-5">
          Account deletion request
        </p>
        {item.scheduledFor && (
          <p className="text-[12px] text-[var(--text-muted)] leading-5">
            Scheduled for {new Date(item.scheduledFor).toLocaleDateString()}
          </p>
        )}
        <p className="text-[11px] text-[var(--text-muted)] leading-5">
          <time dateTime={ts} title={dateStr}>{relativeTime(ts)}</time>
        </p>
      </div>
      <div className="flex-shrink-0 pt-0.5">
        <StatusBadge status={item.status} />
      </div>
    </div>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

const TABS = [
  { id: 'logins',   label: 'Sign-ins',   dateKey: 'createdAt'  },
  { id: 'sessions', label: 'Devices',    dateKey: 'lastActive' },
  { id: 'account',  label: 'Account',    dateKey: 'createdAt'  },
];

function tabReducer(state, action) {
  switch (action.type) {
    case 'LOAD_START':
      return { ...state, loading: true, error: null };
    case 'LOAD_MORE_START':
      return { ...state, loadingMore: true, error: null };
    case 'LOAD_SUCCESS':
      return { ...state, loading: false, loadingMore: false, items: action.append ? [...state.items, ...action.items] : action.items, hasMore: action.hasMore, nextOffset: action.nextOffset, addedCount: action.append ? action.items.length : 0 };
    case 'LOAD_ERROR':
      return { ...state, loading: false, loadingMore: false, error: action.error };
    case 'RESET':
      return { loading: true, loadingMore: false, items: [], hasMore: false, nextOffset: null, error: null, addedCount: 0 };
    default:
      return state;
  }
}

export default function ActivityLog() {
  const [activeTab, setActiveTab] = useState('logins');
  const [tabStates, setTabStates] = useState(() =>
    Object.fromEntries(TABS.map(t => [t.id, { loading: true, loadingMore: false, items: [], hasMore: false, nextOffset: null, error: null, addedCount: 0 }]))
  );
  const liveRef = useRef(null);
  const tabRefs = useRef({});

  const updateTab = useCallback((tabId, action) => {
    setTabStates(prev => ({
      ...prev,
      [tabId]: tabReducer(prev[tabId], action),
    }));
  }, []);

  const fetchTab = useCallback(async (tabId, offset = 0, append = false) => {
    updateTab(tabId, append ? { type: 'LOAD_MORE_START' } : { type: 'LOAD_START' });
    try {
      const res = await fetch(`/api/settings/activity?type=${tabId}&limit=20&offset=${offset}`);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load');
      updateTab(tabId, {
        type: 'LOAD_SUCCESS',
        items: data.items || [],
        hasMore: Boolean(data.hasMore),
        nextOffset: data.nextOffset ?? null,
        append,
      });
    } catch (err) {
      updateTab(tabId, { type: 'LOAD_ERROR', error: err.message || 'Failed to load activity' });
    }
  }, [updateTab]);

  // Fetch active tab on mount and tab switch
  useEffect(() => {
    const st = tabStates[activeTab];
    if (st.loading && st.items.length === 0 && !st.error) {
      fetchTab(activeTab, 0, false);
    }
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard navigation for tablist
  const handleTabKeyDown = useCallback((e, tabId) => {
    const ids = TABS.map(t => t.id);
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

  const handleTabChange = useCallback((tabId) => {
    setActiveTab(tabId);
    const st = tabStates[tabId];
    // Fetch if not yet loaded
    if (st.loading && st.items.length === 0 && !st.error) {
      fetchTab(tabId, 0, false);
    }
  }, [tabStates, fetchTab]);

  const tab = TABS.find(t => t.id === activeTab);
  const st = tabStates[activeTab];
  const groups = st.items.length > 0 ? groupByDay(st.items, tab.dateKey === 'lastActive' ? 'lastActive' : 'createdAt') : null;

  const hasFailed = activeTab === 'logins' && st.items.some(i => (i.status || '').toUpperCase() === 'FAILED');

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto space-y-5">

        {/* Tablist */}
        <div
          role="tablist"
          aria-label="Activity log sections"
          className="flex gap-1 p-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)]"
        >
          {TABS.map(t => (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              role="tab"
              aria-selected={activeTab === t.id}
              aria-controls={`panel-${t.id}`}
              ref={el => tabRefs.current[t.id] = el}
              onClick={() => handleTabChange(t.id)}
              onKeyDown={e => handleTabKeyDown(e, t.id)}
              tabIndex={activeTab === t.id ? 0 : -1}
              className={`flex-1 py-2 px-3 rounded-lg text-[13px] font-semibold transition-colors min-h-[36px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${
                activeTab === t.id
                  ? 'bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Panel */}
        <div
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className="space-y-4"
        >
          {/* Failed login advisory */}
          {hasFailed && !st.loading && (
            <div className="flex gap-2 p-3 rounded-xl border border-[var(--error)]/30 bg-[var(--error)]/8 text-[var(--error)] text-[12px]" role="alert">
              <AlertTriangle size={15} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
              <span>Unrecognized sign-in attempts detected. If you don&apos;t recognize these, consider changing your password.</span>
            </div>
          )}

          {/* Loading skeleton */}
          {st.loading && (
            <div aria-label="Loading activity" aria-busy="true">
              <SkeletonGroup rows={3} />
              <div className="mt-4"><SkeletonGroup rows={2} /></div>
            </div>
          )}

          {/* Error state */}
          {st.error && !st.loading && (
            <div className="flex flex-col items-center gap-3 py-10 text-center" role="alert">
              <AlertTriangle size={32} className="text-[var(--error)]" aria-hidden="true" />
              <p className="text-[14px] text-[var(--text-secondary)]">{st.error}</p>
              <button
                onClick={() => fetchTab(activeTab, 0, false)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-[13px] font-semibold min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
              >
                <RefreshCw size={14} aria-hidden="true" /> Retry
              </button>
            </div>
          )}

          {/* Empty state */}
          {!st.loading && !st.error && st.items.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <Shield size={32} className="text-[var(--text-muted)]" aria-hidden="true" />
              <p className="text-[14px] font-medium text-[var(--text-secondary)]">No activity yet</p>
              <p className="text-[12px] text-[var(--text-muted)]">
                {activeTab === 'logins' && 'Sign-in history will appear here.'}
                {activeTab === 'sessions' && 'Active device sessions will appear here when available.'}
                {activeTab === 'account' && 'Account events will appear here.'}
              </p>
            </div>
          )}

          {/* Grouped items */}
          {!st.loading && !st.error && groups && (
            <div className="space-y-6">
              {Object.entries(groups).map(([label, items]) =>
                items.length === 0 ? null : (
                  <section key={label} aria-label={label}>
                    <h3 className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2">{label}</h3>
                    <div className="space-y-2">
                      {items.map((item, i) => {
                        const key = item.createdAt || item.lastActive || i;
                        if (activeTab === 'logins')   return <LoginRow   key={key} item={item} />;
                        if (activeTab === 'sessions') return <SessionRow key={key} item={item} />;
                        if (activeTab === 'account')  return <AccountRow key={key} item={item} />;
                        return null;
                      })}
                    </div>
                  </section>
                )
              )}
            </div>
          )}

          {/* Load more */}
          {!st.loading && !st.error && st.hasMore && (
            <div className="flex justify-center pt-2">
              <button
                onClick={() => fetchTab(activeTab, st.nextOffset, true)}
                disabled={st.loadingMore}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text-primary)] text-[13px] font-semibold min-h-[44px] disabled:opacity-60 hover:bg-[var(--bg-elevated)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                aria-label="Load more items"
              >
                <ChevronDown size={15} aria-hidden="true" />
                {st.loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}

          {/* aria-live announcement for load more */}
          <div ref={liveRef} aria-live="polite" aria-atomic="true" className="sr-only">
            {st.addedCount > 0 ? `${st.addedCount} more items loaded` : ''}
          </div>
        </div>
      </div>
    </div>
  );
}
