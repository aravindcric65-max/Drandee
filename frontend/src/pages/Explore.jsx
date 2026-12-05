import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import DefaultAvatar from '../components/DefaultAvatar';
import Navbar from '../components/Navbar';
import { resolveMediaUrl } from '../utils/mediaUrl';

const TABS = [
  { id: 'trending', label: 'Trending' },
  { id: 'creators', label: 'Creators' },
  { id: 'hashtags', label: 'Hashtags' },
];

function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 px-4 py-3 animate-pulse">
      <div className="w-11 h-11 rounded-full bg-[var(--border)] flex-shrink-0" />
      <div className="flex-1 space-y-2">
        <div className="h-3 w-32 rounded bg-[var(--border)]" />
        <div className="h-2.5 w-20 rounded bg-[var(--border)]" />
      </div>
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className="rounded-2xl bg-[var(--bg-secondary)] animate-pulse overflow-hidden">
      <div className="aspect-video bg-[var(--border)]" />
      <div className="p-3 space-y-2">
        <div className="h-3 w-28 rounded bg-[var(--border)]" />
        <div className="h-2.5 w-16 rounded bg-[var(--border)]" />
      </div>
    </div>
  );
}

function EmptyState({ message }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-[var(--text-muted)]">
      <span className="text-4xl" aria-hidden>🔍</span>
      <p className="text-[15px]">{message}</p>
    </div>
  );
}

export default function Explore() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('trending');
  const [data, setData] = useState({ trending: [], creators: [], hashtags: [] });
  const [loading, setLoading] = useState({ trending: false, creators: false, hashtags: false });
  const [error, setError] = useState({ trending: null, creators: null, hashtags: null });
  const [followed, setFollowed] = useState({});

  const fetchTab = useCallback(async (tab) => {
    if (data[tab].length > 0) return; // cached
    setLoading(p => ({ ...p, [tab]: true }));
    setError(p => ({ ...p, [tab]: null }));
    try {
      let url;
      if (tab === 'trending') url = '/api/discover/trending?limit=20';
      else if (tab === 'creators') url = '/api/discover/creators?type=emerging&limit=20';
      else url = '/api/discover/hashtags?limit=30';
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const items = tab === 'trending' ? json.posts : tab === 'creators' ? json.creators : json.hashtags;
      setData(p => ({ ...p, [tab]: items || [] }));
    } catch (e) {
      setError(p => ({ ...p, [tab]: 'Could not load. Pull to retry.' }));
    } finally {
      setLoading(p => ({ ...p, [tab]: false }));
    }
  }, [data]);

  useEffect(() => { fetchTab(activeTab); }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleFollow = async (creatorId) => {
    const isFollowing = followed[creatorId];
    setFollowed(p => ({ ...p, [creatorId]: !isFollowing }));
    try {
      await fetch(`/api/user/follow/${creatorId}`, { method: isFollowing ? 'DELETE' : 'POST' });
    } catch (_) {
      setFollowed(p => ({ ...p, [creatorId]: isFollowing })); // rollback
    }
  };

  const renderContent = () => {
    if (loading[activeTab]) {
      return (
        <div className="p-4">
          {activeTab === 'trending' && <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{Array(6).fill(0).map((_, i) => <SkeletonCard key={i} />)}</div>}
          {activeTab !== 'trending' && Array(8).fill(0).map((_, i) => <SkeletonRow key={i} />)}
        </div>
      );
    }
    if (error[activeTab]) {
      return (
        <div className="text-center py-16">
          <p className="text-[var(--text-muted)] mb-4">{error[activeTab]}</p>
          <button onClick={() => { setData(p => ({ ...p, [activeTab]: [] })); fetchTab(activeTab); }} className="px-5 py-2 rounded-xl bg-[var(--primary)] text-white text-[14px] font-medium">Retry</button>
        </div>
      );
    }

    if (activeTab === 'trending') {
      if (!data.trending.length) return <EmptyState message="No trending posts right now. Check back later." />;
      return (
        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
          {data.trending.map(post => (
            <button
              key={post.id}
              onClick={() => navigate(`/v/${post.id}`)}
              className="rounded-2xl bg-[var(--bg-secondary)] overflow-hidden text-left hover:ring-2 hover:ring-[var(--primary)]/30 transition-all"
            >
              <div className="aspect-video bg-[var(--border)] relative overflow-hidden">
                {(post.thumbnailUrl || post.thumbnail_url) && (
                  <img src={resolveMediaUrl(post.thumbnailUrl || post.thumbnail_url)} alt="" className="w-full h-full object-cover" />
                )}
              </div>
              <div className="p-2.5">
                <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">{post.user_name || post.creator?.displayName || 'Creator'}</p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{(post.total_respects || 0).toLocaleString()} respects</p>
              </div>
            </button>
          ))}
        </div>
      );
    }

    if (activeTab === 'creators') {
      if (!data.creators.length) return <EmptyState message="No creator suggestions right now." />;
      return (
        <div className="divide-y divide-[var(--border)]">
          {data.creators.map(creator => (
            <div key={creator.id} className="flex items-center gap-3 px-4 py-3">
              <button onClick={() => navigate(`/u/${creator.username}`)} className="flex-shrink-0">
                <DefaultAvatar size={44} src={resolveMediaUrl(creator.avatar)} creatorId={creator.id} creatorName={creator.name || creator.username} />
              </button>
              <button className="flex-1 min-w-0 text-left" onClick={() => navigate(`/u/${creator.username}`)}>
                <p className="text-[15px] font-medium text-[var(--text-primary)] truncate">{creator.name || creator.username}</p>
                <p className="text-[13px] text-[var(--text-muted)] truncate">@{creator.username} · {creator.followerCount?.toLocaleString() || 0} followers</p>
              </button>
              <button
                onClick={() => toggleFollow(creator.id)}
                className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${followed[creator.id] ? 'bg-[var(--border)] text-[var(--text-secondary)]' : 'bg-[var(--primary)] text-white'}`}
              >
                {followed[creator.id] ? 'Following' : 'Follow'}
              </button>
            </div>
          ))}
        </div>
      );
    }

    if (activeTab === 'hashtags') {
      if (!data.hashtags.length) return <EmptyState message="No trending hashtags right now." />;
      return (
        <div className="p-4 flex flex-wrap gap-2">
          {data.hashtags.map(h => (
            <button
              key={h.id || h.tag}
              onClick={() => navigate(`/tag/${encodeURIComponent(h.tag)}`)}
              className="px-3.5 py-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border)] text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--primary)]/10 hover:border-[var(--primary)]/30 transition-colors"
            >
              #{h.tag}
              {h.postCount > 0 && <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">{h.postCount.toLocaleString()}</span>}
            </button>
          ))}
        </div>
      );
    }
  };

  return (
    <div className="h-[100dvh] overflow-hidden bg-[var(--bg-primary)] flex flex-col pb-[calc(64px+env(safe-area-inset-bottom))]">
      {/* Header */}
      <header className="flex-none border-b border-[var(--border)] bg-[var(--bg-primary)]">
        <div className="flex items-center px-4 h-14">
          <h1 className="text-[20px] font-semibold text-[var(--text-primary)]">Explore</h1>
        </div>
        {/* Tabs */}
        <div className="flex gap-0 px-4 pb-0">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 py-3 text-[13px] font-medium transition-colors relative ${activeTab === tab.id ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
            >
              {tab.label}
              {activeTab === tab.id && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-[2px] rounded-full bg-[var(--primary)]" />}
            </button>
          ))}
        </div>
      </header>
      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {renderContent()}
      </div>
      <Navbar />
    </div>
  );
}
