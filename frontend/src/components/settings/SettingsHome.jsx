import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, User, UserPlus, Key, Monitor, Shield, Ban, VolumeX, Bell,
  Rss, Activity, TrendingUp, Flag, BookOpen, Download,
  AlertTriangle, HelpCircle, Info, LogOut, FileText, Lock, MessageSquare, ChevronRight
} from 'lucide-react';
import SettingsRow from './SettingsRow';
import SettingsSection from './SettingsSection';
import SettingsToggle from './SettingsToggle';
import BackButton from './BackButton';
import { getTheme, toggleTheme, applyTheme, THEME_STORAGE_KEY, THEME_CHANGE_EVENT } from '../../utils/theme';

const ROWS = [
  { id: 'account',    section: 'account',    icon: <User size={20}/>,          title: 'Account Centre',        description: 'Avatar, name, username', keywords: 'profile photo avatar name username account' },
  { id: 'personal',   section: 'account',    icon: <User size={20}/>,          title: 'Personal details',      description: 'Name, bio, birthday, city', keywords: 'name bio birthday city contact' },
  { id: 'password',   section: 'account',    icon: <Key size={20}/>,           title: 'Password & security',   description: 'Change password or email', keywords: 'password email login change' },
  { id: 'providers',  section: 'account',    icon: <Key size={20}/>,           title: 'Connected sign-in',     description: 'Google, Apple, email/password', keywords: 'google apple provider link oauth' },
  { id: 'sessions',   section: 'account',    icon: <Monitor size={20}/>,       title: 'Active sessions',       description: 'Devices signed in to your account', keywords: 'sessions devices login history' },
  { id: 'privacy',    section: 'privacy',    icon: <Shield size={20}/>,        title: 'Privacy controls',      description: 'Private account, activity, analytics, messaging', keywords: 'private activity messages mentions analytics consent cookies tracking' },
  { id: 'followRequests', section: 'privacy', icon: <UserPlus size={20}/>,     title: 'Follow requests',       description: 'Approve or decline pending requests', keywords: 'follow requests pending approve decline private' },
  { id: 'mutes',      section: 'privacy',    icon: <VolumeX size={20}/>,       title: 'Muted accounts',        keywords: 'mute unmute list' },
  { id: 'notifications', section: 'notifications', icon: <Bell size={20}/>,   title: 'Notifications',         description: 'Respect, comment, follow, push, email', keywords: 'push email alerts respect comment follow' },
  { id: 'feed',       section: 'content',    icon: <Rss size={20}/>,           title: 'Feed preferences',      description: 'Autoplay, data saver', keywords: 'autoplay video data saver feed' },
  { id: 'activity',   section: 'content',    icon: <Activity size={20}/>,      title: 'Activity log',          description: 'Respects, saves, comments', keywords: 'history respects saves comments activity' },
  { id: 'creator',    section: 'content',    icon: <TrendingUp size={20}/>,    title: 'Drandee Studio',        description: 'Analytics, dashboard and creator tools', keywords: 'drandee studio creator analytics views dashboard tools' },
  { id: 'report',          section: 'trust', icon: <Flag size={20}/>,          title: 'Report a problem',       description: 'Report a bug or safety concern',     keywords: 'report bug problem issue safety' },
  { id: 'blocks',          section: 'trust', icon: <Ban size={20}/>,           title: 'Block someone',          description: 'Manage blocked accounts',              keywords: 'block unblock' },
  { id: 'terms_ext',       section: 'trust', icon: <FileText size={20}/>,      title: 'Terms of Service',       keywords: 'terms legal conditions' },
  { id: 'privacy_ext',     section: 'trust', icon: <Lock size={20}/>,          title: 'Privacy Policy',         keywords: 'privacy data gdpr' },
  { id: 'grievance_ext',   section: 'trust', icon: <Shield size={20}/>,        title: 'Grievance Officer',      description: 'India IT Rules compliance',            keywords: 'grievance officer legal india' },
  { id: 'guidelines_ext',  section: 'trust', icon: <BookOpen size={20}/>,      title: 'Community guidelines',   keywords: 'rules guidelines content creators' },
  { id: 'feedback',        section: 'trust', icon: <MessageSquare size={20}/>, title: 'Send feedback',          description: 'Share ideas or report issues',         keywords: 'feedback suggest idea improve' },
  { id: 'data',       section: 'data',       icon: <Download size={20}/>,      title: 'Download my data',      keywords: 'export download data' },
  { id: 'delete',     section: 'data',       icon: <AlertTriangle size={20}/>, title: 'Delete account',        danger: true, keywords: 'delete deactivate remove account' },
  { id: 'help',       section: 'support',    icon: <HelpCircle size={20}/>,    title: 'Help & support',         description: 'Get help or contact us', keywords: 'help support contact' },
  { id: 'about_ext',  section: 'support',    icon: <Info size={20}/>,          title: 'About Drandee',          keywords: 'about mission' },
  { id: 'logout',     section: 'session',    icon: <LogOut size={20}/>,        title: 'Log out',               danger: true, keywords: 'log out sign out' },
];

const SECTION_LABELS = {
  account:       'Account',
  privacy:       'Privacy & safety',
  notifications: 'Notifications',
  content:       'Content & creators',
  trust:         'Trust & safety',
  data:          'Data',
  support:       'Support',
  session:       'Session',
};

export default function SettingsHome({ onNavigate, isDesktop, activeSection }) {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [pendingRequestCount, setPendingRequestCount] = useState(0);
  const [theme, setThemeState] = useState(() => getTheme());

  useEffect(() => {
    const syncTheme = () => {
      const current = getTheme();
      applyTheme(current);
      setThemeState(current);
    };
    syncTheme();

    const onThemeChange = (e) => {
      const next = e?.detail?.theme;
      if (next === 'light' || next === 'dark') {
        setThemeState(next);
      } else {
        syncTheme();
      }
    };
    const onStorage = (e) => {
      if (!e || e.key === THEME_STORAGE_KEY || e.key === null) {
        syncTheme();
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const handleThemeToggle = useCallback(() => {
    const next = toggleTheme();
    setThemeState(next);
  }, []);

  const showAppearance = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return 'appearance dark mode light mode theme'.includes(q);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/user/follow-requests?limit=100', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.requests)) {
          setPendingRequestCount(data.requests.length);
        }
      })
      .catch(() => {});

    const handleUpdated = (e) => {
      if (typeof e?.detail?.count === 'number') {
        setPendingRequestCount(e.detail.count);
      }
    };
    window.addEventListener('follow_requests_updated', handleUpdated);
    return () => {
      controller.abort();
      window.removeEventListener('follow_requests_updated', handleUpdated);
    };
  }, []);

  const handleRow = useCallback((rowId) => {
    if (rowId === 'guidelines_ext') { navigate('/creator-guidelines'); return; }
    if (rowId === 'about_ext') { navigate('/about'); return; }
    if (rowId === 'terms_ext') { navigate('/terms'); return; }
    if (rowId === 'privacy_ext') { navigate('/privacy'); return; }
    if (rowId === 'grievance_ext') { navigate('/grievance'); return; }
    onNavigate && onNavigate(rowId);
  }, [onNavigate, navigate]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return ROWS;
    return ROWS.filter(r => r.title.toLowerCase().includes(q) || (r.keywords || '').includes(q));
  }, [search]);

  const sections = useMemo(() => {
    const g = {};
    filtered.forEach(r => { if (!g[r.section]) g[r.section] = []; g[r.section].push(r); });
    return g;
  }, [filtered]);

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)]">
      {!isDesktop && (
        <header className="flex-none flex items-center gap-3 px-4 min-h-[56px] pt-[env(safe-area-inset-top)] pb-1 border-b border-[var(--border)] bg-[var(--bg-primary)] sticky top-0 z-10">
          <BackButton onClick={() => navigate(-1)} />
          <h1 className="text-[20px] font-semibold text-[var(--text-primary)]">Settings</h1>
        </header>
      )}
      <div className="flex-none px-4 py-3 border-b border-[var(--border)]">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            placeholder="Search settings…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-[var(--bg-secondary)] rounded-xl pl-9 pr-4 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--primary)]/30 border border-[var(--border)]"
          />
        </div>
      </div>
      <div className={`flex-1 overflow-y-auto ${!isDesktop ? 'pb-[calc(80px+env(safe-area-inset-bottom))]' : ''}`}>
        {showAppearance && (
          <SettingsSection label="Appearance">
            <SettingsToggle
              label="Dark mode"
              description={theme === 'dark' ? 'Dark theme' : 'Light theme'}
              active={theme === 'dark'}
              onChange={handleThemeToggle}
            />
          </SettingsSection>
        )}
        {Object.entries(SECTION_LABELS).map(([sId, label]) => {
          const rows = sections[sId];
          if (!rows || rows.length === 0) return null;
          return (
            <SettingsSection key={sId} label={label}>
              {rows.map(row => (
                <SettingsRow
                  key={row.id}
                  icon={row.icon}
                  title={row.title}
                  description={row.description}
                  danger={row.danger}
                  onClick={() => handleRow(row.id)}
                  rightElement={
                    row.id === 'followRequests' && pendingRequestCount > 0 ? (
                      <span className="flex items-center gap-2 flex-shrink-0">
                        <span
                          data-testid="settings-follow-requests-badge"
                          aria-label={`${pendingRequestCount} pending follow requests`}
                          className="min-w-[24px] h-6 px-2 rounded-full bg-[var(--primary)] text-white text-[12px] font-semibold inline-flex items-center justify-center"
                        >
                          {pendingRequestCount}
                        </span>
                        <ChevronRight size={16} className="text-[var(--text-muted)]" />
                      </span>
                    ) : undefined
                  }
                  className={isDesktop && activeSection === row.id ? 'bg-[var(--primary)]/10 text-[var(--primary)]' : ''}
                />
              ))}
            </SettingsSection>
          );
        })}
      </div>
    </div>
  );
}
