import React, { useState, useContext, useCallback, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { UserContext } from '../context/UserContext';
import Navbar from '../components/Navbar';
import BackButton from '../components/settings/BackButton';
import SettingsHome from '../components/settings/SettingsHome';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { useNoindex } from '../hooks/useNoindex';

const LogoutConfirm = lazyWithRetry(() => import('../components/settings/SubPages/LogoutConfirm'));
const ActivityLog = lazyWithRetry(() => import('../components/settings/SubPages/ActivityLog'));
const AccountCentre = lazyWithRetry(() => import('../components/settings/SubPages/AccountCentre'));
const PrivacyControls = lazyWithRetry(() => import('../components/settings/SubPages/PrivacyControls'));
const FollowRequests = lazyWithRetry(() => import('../components/settings/SubPages/FollowRequests'));
const NotificationPrefs = lazyWithRetry(() => import('../components/settings/SubPages/NotificationPrefs'));
const FeedPreferences = lazyWithRetry(() => import('../components/settings/SubPages/FeedPreferences'));
const BlocksList = lazyWithRetry(() => import('../components/settings/SubPages/BlocksList'));
const MutesList = lazyWithRetry(() => import('../components/settings/SubPages/MutesList'));
const DataActivity = lazyWithRetry(() => import('../components/settings/SubPages/DataActivity'));
const FeedbackForm = lazyWithRetry(() => import('../components/settings/SubPages/FeedbackForm'));
const ReportProblemForm = lazyWithRetry(() => import('../components/settings/SubPages/ReportProblemForm'));

const SECTION_TITLES = {
  account: 'Account Centre',
  personal: 'Personal details',
  password: 'Password & security',
  providers: 'Connected sign-in',
  sessions: 'Active sessions',
  privacy: 'Privacy controls',
  followRequests: 'Follow requests',
  blocks: 'Blocked accounts',
  mutes: 'Muted accounts',
  notifications: 'Notifications',
  feed: 'Feed preferences',
  activity: 'Activity log',
  creator: 'Drandee Studio',
  data: 'Data & activity',
  delete: 'Delete account',
  report: 'Report a problem',
  feedback: 'Send feedback',
  help: 'Help & support',
};

export default function Settings() {
  const navigate = useNavigate();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [activeSection, setActiveSection] = useState(null);
  const [showLogout, setShowLogout] = useState(false);
  const { logout } = useContext(UserContext) || {};

  React.useEffect(() => { document.title = 'Settings — Drandee'; }, []);
  useNoindex('noindex, follow');

  React.useEffect(() => {
    if (isDesktop && !activeSection) setActiveSection('account');
  }, [isDesktop]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleNavigate = useCallback((rowId) => {
    if (rowId === 'logout') { setShowLogout(true); return; }
    setActiveSection(rowId);
  }, []);

  const renderDetail = () => {
    switch (activeSection) {
      case 'account':
      case 'personal':
      case 'password':
      case 'providers':
      case 'sessions':
        return <AccountCentre initialSection={activeSection} onSelectSection={setActiveSection} />;
      case 'privacy':     return <PrivacyControls />;
      case 'followRequests': return <FollowRequests />;
      case 'blocks':      return <BlocksList />;
      case 'mutes':       return <MutesList />;
      case 'notifications': return <NotificationPrefs />;
      case 'feed':        return <FeedPreferences />;
      case 'activity': return <ActivityLog />;
      case 'creator':     return <AccountCentre initialSection="creator" onSelectSection={setActiveSection} />;
      case 'data':
      case 'delete':      return <DataActivity defaultSection={activeSection} />;
      case 'report':      return <ReportProblemForm title="Report a problem" />;
      case 'feedback':    return <FeedbackForm defaultCategory="bug" title="Send feedback" />;
      case 'help':        return <FeedbackForm defaultCategory="other" title="Help & support" />;
      default:            return <AccountCentre initialSection="account" onSelectSection={setActiveSection} />;
    }
  };

  const logoutAndRedirect = () => { logout?.(); navigate('/'); };

  if (!isDesktop) {
    if (!activeSection) {
      return (
        <div className="h-[100dvh] overflow-hidden bg-[var(--bg-primary)]">
          <SettingsHome onNavigate={handleNavigate} />
          {showLogout && (
            <Suspense fallback={null}>
              <LogoutConfirm onConfirm={logoutAndRedirect} onCancel={() => setShowLogout(false)} />
            </Suspense>
          )}
          <Navbar />
        </div>
      );
    }
    return (
      <div className="h-[100dvh] flex flex-col overflow-hidden bg-[var(--bg-primary)]">
        <header className="flex-none flex items-center gap-3 px-4 min-h-[56px] pt-[env(safe-area-inset-top)] pb-1 border-b border-[var(--border)] sticky top-0 z-10 bg-[var(--bg-primary)]">
          <BackButton onClick={() => setActiveSection(null)} />
          <h1 className="text-[20px] font-semibold text-[var(--text-primary)]">{SECTION_TITLES[activeSection] || 'Settings'}</h1>
        </header>
        <div className="flex-1 overflow-y-auto pb-[calc(80px+env(safe-area-inset-bottom))]">
          <Suspense fallback={null}>
            {renderDetail()}
          </Suspense>
        </div>
        {showLogout && (
          <Suspense fallback={null}>
            <LogoutConfirm onConfirm={logoutAndRedirect} onCancel={() => setShowLogout(false)} />
          </Suspense>
        )}
      </div>
    );
  }

  // Desktop two-pane
  return (
    <div className="flex h-[100dvh] overflow-hidden bg-[var(--bg-primary)] pb-[calc(64px+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-[240px] lg:pt-16">
      <nav className="w-[280px] flex-shrink-0 border-r border-[var(--border)] overflow-y-auto">
        <header className="flex items-center gap-3 px-4 h-14 border-b border-[var(--border)] sticky top-0 z-10 bg-[var(--bg-primary)]">
          <BackButton onClick={() => navigate(-1)} />
          <h1 className="text-[20px] font-semibold text-[var(--text-primary)]">Settings</h1>
        </header>
        <SettingsHome onNavigate={handleNavigate} isDesktop activeSection={activeSection} />
      </nav>
      <main className="flex-1 overflow-y-auto">
        {activeSection && SECTION_TITLES[activeSection] && (
          <div className="sticky top-0 z-10 flex items-center gap-3 px-6 h-14 border-b border-[var(--border)] bg-[var(--bg-primary)]/95 backdrop-blur-sm">
            {activeSection !== 'account' && (
              <BackButton onClick={() => setActiveSection('account')} />
            )}
            <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
              {SECTION_TITLES[activeSection]}
            </h2>
          </div>
        )}
        <Suspense fallback={null}>
          {renderDetail()}
        </Suspense>
      </main>
      {showLogout && (
        <Suspense fallback={null}>
          <LogoutConfirm onConfirm={logoutAndRedirect} onCancel={() => setShowLogout(false)} />
        </Suspense>
      )}
      <Navbar />
    </div>
  );
}
