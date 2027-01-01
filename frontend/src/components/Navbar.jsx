import React, { useState, useContext, useRef, Suspense } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import "../pages/Reels.css";
import { lazyWithRetry } from "../utils/lazyWithRetry";
import { prefetchRoute } from "../utils/routePrefetch";
import ErrorBoundary from "./ErrorBoundary";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { UserContext } from "../context/UserContext";
import DrandeeLogo from "./brand/DrandeeLogo";
import DrandeeWordmark from "./brand/DrandeeWordmark";
import DefaultAvatar from "./DefaultAvatar";
import { Bell, Settings, Search } from "lucide-react";

import {
  HomeNavIcon,
  ReelNavIcon,
  SpotlightNavIcon,
  UserNavIcon,
  PlusIcon,
} from "./reels/ReelsIcons";

const CreateChoice = lazyWithRetry(() => import("./studio/CreateChoice"));
const VideoUploadStudio = lazyWithRetry(() => import("./studio/VideoUploadStudio"));
const TextPostStudio = lazyWithRetry(() => import("./studio/TextPostStudio"));

const Navbar = ({
  onHomeTap,
  onHomeDoubleTap,
  onReelsDoubleTap,
  variant = 'default',
  transparent = false,
} = {}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const isOverlay = Boolean(transparent) || variant === 'overlay';
  const isReelsRoute = location.pathname === '/reels' || location.pathname.startsWith('/reels/');
  const isReelsDark = isOverlay || isReelsRoute;
  const navVariantAttr = isOverlay ? 'overlay' : (isReelsRoute ? 'reels-dark' : 'default');
  const { user, unreadCount } = useContext(UserContext) || {};
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const [showCreateChoice, setShowCreateChoice] = useState(false);
  const [studioInitialStep, setStudioInitialStep] = useState(null);
  const lastTapRef = useRef({ path: null, time: 0 });
  const lastRefreshRef = useRef(0);

  React.useEffect(() => {
    const handleOpenUpload = () => navigate('/upload');
    window.addEventListener('open-upload-studio', handleOpenUpload);
    return () => window.removeEventListener('open-upload-studio', handleOpenUpload);
  }, [navigate]);

  const isActive = (path) => {
    if (path === "/feed") {
      return location.pathname === "/feed";
    }
    return location.pathname.startsWith(path);
  };

  const fireDoubleTapRefresh = (path) => {
    const now = Date.now();
    if (now - lastRefreshRef.current < 350) return;
    lastRefreshRef.current = now;
    if (path === '/feed') {
      if (onHomeDoubleTap) onHomeDoubleTap();
      else window.dispatchEvent(new CustomEvent('feed_double_tap_refresh'));
    } else if (path === '/reels') {
      if (onReelsDoubleTap) onReelsDoubleTap();
      else window.dispatchEvent(new CustomEvent('reels_double_tap_refresh'));
    }
  };

  const handleNavItemClick = (path) => {
    if (location.pathname === path) {
      const now = Date.now();
      const prev = lastTapRef.current;
      if (prev.path === path && now - prev.time <= 320) {
        lastTapRef.current = { path: null, time: 0 };
        fireDoubleTapRefresh(path);
        return;
      }
      lastTapRef.current = { path, time: now };
      if (path === '/feed') {
        if (onHomeTap) onHomeTap();
        else window.dispatchEvent(new CustomEvent('feed_scroll_top'));
      }
      return;
    }
    lastTapRef.current = { path: null, time: 0 };
    navigate(path);
  };

  // ── Mobile bottom bar items (unchanged — 5 items) ──
  const navItems = [
    { path: "/feed",      icon: <HomeNavIcon />,      label: "Home" },
    { path: "/reels",     icon: <ReelNavIcon />,      label: "Reels" },
    { path: "/upload",    icon: null,                  label: "Upload", isUpload: true },
    { path: "/spotlight", icon: <SpotlightNavIcon />, label: "Spotlight" },
    { path: "/profile",   icon: <UserNavIcon />,      label: "Profile" },
  ];

  // ── Desktop sidebar items (separate array — 6 items) ──
  const desktopNavItems = [
    { path: "/feed",         icon: <HomeNavIcon inactiveStroke="currentColor" />,      label: "Home" },
    { path: "/reels",        icon: <ReelNavIcon inactiveStroke="currentColor" />,      label: "Reels" },
    { path: "/spotlight",    icon: <SpotlightNavIcon inactiveStroke="currentColor" />, label: "Spotlight" },
    { path: "/profile",      icon: <UserNavIcon inactiveStroke="currentColor" />,      label: "Profile" },
    { path: "/notifications", icon: <Bell size={24} strokeWidth={1.8} />, label: "Notifications", badge: unreadCount },
    { path: "/settings",      icon: <Settings size={24} strokeWidth={1.8} />, label: "Settings" },
  ];

  /* ─────────────────────────────────────────────
     DESKTOP CHROME — top header + left sidebar
     ───────────────────────────────────────────── */
  const renderDesktopChrome = () => (
    <>
      {/* Top header */}
      <header
        data-testid="desktop-navbar-header"
        data-variant={navVariantAttr}
        className={`fixed top-0 left-0 right-0 h-16 z-50 flex items-center border-b${isReelsDark ? '' : ' navbar-surface-bg'}`}
        style={
          isReelsDark
            ? {
                background: '#080808',
                borderColor: 'rgba(255, 255, 255, 0.08)',
                boxShadow: 'none',
                color: '#FFFFFF',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
              }
            : { borderColor: 'var(--border)' }
        }
      >
        {/* Left: logo + wordmark */}
        <div className="pl-6 flex items-center gap-2.5 shrink-0">
          <span className="logo-chip">
            <DrandeeLogo className="w-8 h-8" />
          </span>
          <DrandeeWordmark className={`text-xl${isReelsDark ? ' !text-white' : ''}`} showGradient={false} />
        </div>

        {/* Center: search trigger */}
        <div className="flex-1 max-w-md mx-auto px-4">
          <button
            onClick={() => navigate('/search')}
            className="w-full h-10 rounded-full flex items-center gap-2.5 px-4 text-left transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            style={
              isReelsDark
                ? {
                    background: 'rgba(255, 255, 255, 0.08)',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    color: 'rgba(255, 255, 255, 0.82)',
                  }
                : { background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }
            }
            aria-label="Search Drandee"
          >
            <Search size={18} strokeWidth={2} />
            <span className="text-sm font-medium">Search Drandee</span>
          </button>
        </div>

        {/* Right: create + avatar */}
        <div className="pr-6 flex items-center gap-3 shrink-0">
          <button
            onClick={() => navigate('/upload')}
            onMouseEnter={() => prefetchRoute('/upload')}
            onTouchStart={() => prefetchRoute('/upload')}
            className="h-10 px-4 rounded-full flex items-center gap-1.5 text-sm font-semibold text-white transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            style={{ background: 'var(--primary-btn, var(--primary))' }}
            aria-label="Create post"
          >
            <PlusIcon />
            <span>Create</span>
          </button>
          <button
            onClick={() => navigate('/profile')}
            onMouseEnter={() => prefetchRoute('/profile')}
            onTouchStart={() => prefetchRoute('/profile')}
            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            aria-label="Go to profile"
          >
            <DefaultAvatar size={36} src={user?.profilePic || user?.profile_pic} />
          </button>
        </div>
      </header>

      {/* Left sidebar */}
      <nav
        data-testid="desktop-navbar-sidebar"
        data-variant={navVariantAttr}
        className={`fixed left-0 top-16 bottom-0 w-[240px] z-40 hidden lg:flex flex-col py-4 gap-1 px-3 overflow-y-auto${isReelsDark ? '' : ' navbar-surface-bg'}`}
        style={
          isReelsDark
            ? { background: '#080808', borderRight: '1px solid rgba(255, 255, 255, 0.08)', boxShadow: 'none' }
            : { borderRight: '1px solid var(--border)' }
        }
        aria-label="Main navigation"
        onClick={(e) => e.stopPropagation()}
      >
        {desktopNavItems.map((item) => {
          const activeState = isActive(item.path);
          return (
            <button
              key={item.path}
              onClick={() => handleNavItemClick(item.path)}
              onDoubleClick={() => {
                if (item.path === '/feed' || item.path === '/reels') fireDoubleTapRefresh(item.path);
              }}
              className="flex items-center gap-3 px-3 py-2.5 min-h-[48px] rounded-xl text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              style={
                isReelsDark
                  ? {
                      color: activeState ? '#FFFFFF' : 'rgba(255, 255, 255, 0.62)',
                      background: activeState ? 'rgba(255, 7, 58, 0.14)' : 'transparent',
                      borderLeft: activeState ? '3px solid #FF073A' : '3px solid transparent',
                      fontWeight: activeState ? 600 : 500,
                    }
                  : {
                      color: activeState ? 'var(--primary)' : 'var(--text-secondary)',
                      background: activeState
                        ? 'color-mix(in srgb, var(--primary) 12%, transparent)'
                        : 'transparent',
                      fontWeight: activeState ? 600 : 500,
                    }
              }
              onMouseEnter={(e) => {
                prefetchRoute(item.path);
                if (!activeState) {
                  e.currentTarget.style.background = isReelsDark
                    ? 'rgba(255, 255, 255, 0.08)'
                    : 'var(--bg-secondary)';
                }
              }}
              onTouchStart={() => prefetchRoute(item.path)}
              onFocus={() => prefetchRoute(item.path)}
              onMouseLeave={(e) => { if (!activeState) e.currentTarget.style.background = 'transparent'; }}
              aria-current={activeState ? 'page' : undefined}
              aria-label={item.label}
            >
              <span className="flex items-center justify-center w-6 h-6 shrink-0">
                {React.cloneElement(item.icon, item.icon.type === Bell || item.icon.type === Settings
                  ? { active: activeState, size: 24, strokeWidth: activeState ? 2 : 1.8 }
                  : { active: activeState, inactiveStroke: isReelsDark ? 'rgba(255, 255, 255, 0.62)' : 'currentColor' })}
              </span>
              <span className="text-sm">{item.label}</span>
              {item.badge > 0 && (
                <span
                  className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full flex items-center justify-center text-[11px] font-bold text-white"
                  style={{ background: 'var(--primary-btn, var(--primary))' }}
                >
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </>
  );

  /* ─────────────────────────────────────────────
     MOBILE BOTTOM BAR (unchanged)
     ───────────────────────────────────────────── */
  const renderMobileNav = () => (
    <nav
      data-testid="mobile-navbar"
      data-variant={navVariantAttr}
      className={isReelsDark ? 'reels-nav reels-nav--dark' : 'reels-nav'}
      onClick={(e) => e.stopPropagation()}
      style={
        isReelsDark
          ? {
              zIndex: 40,
              background: '#080808',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              boxShadow: 'none',
            }
          : { zIndex: 40 }
      }
    >
      {navItems.map((item) => {
        const activeState = isActive(item.path);

          if (item.isUpload) {
          return (
            <div
              key="upload"
              className="reels-nav-item"
              onClick={() => handleNavItemClick('/upload')}
              onMouseEnter={() => prefetchRoute('/upload')}
              onTouchStart={() => prefetchRoute('/upload')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleNavItemClick('/upload'); } }}
              aria-label="Create post"
              aria-current={activeState ? 'page' : undefined}
            >
              <div className="reels-upload-btn"><PlusIcon /></div>
            </div>
          );
        }

        return (
          <div
            key={item.path}
            className="reels-nav-item"
            onClick={() => handleNavItemClick(item.path)}
            onMouseEnter={() => prefetchRoute(item.path)}
            onTouchStart={() => prefetchRoute(item.path)}
            onDoubleClick={() => {
              if (item.path === '/feed' || item.path === '/reels') fireDoubleTapRefresh(item.path);
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleNavItemClick(item.path); } }}
            aria-label={item.label}
            aria-current={activeState ? 'page' : undefined}
          >
            <div
              className="reels-nav-icon"
              style={
                isReelsDark
                  ? { opacity: 1, color: activeState ? '#FFFFFF' : 'rgba(255, 255, 255, 0.62)' }
                  : { opacity: activeState ? 1 : 0.85, color: activeState ? 'var(--text-primary)' : 'var(--text-muted)' }
              }
            >
              {React.cloneElement(item.icon, {
                active: activeState,
                inactiveStroke: isReelsDark ? 'rgba(255, 255, 255, 0.62)' : 'var(--text-muted)',
              })}
            </div>
            <span
              className="reels-nav-label"
              style={
                isReelsDark
                  ? { color: activeState ? '#FFFFFF' : 'rgba(255, 255, 255, 0.62)', fontWeight: activeState ? 600 : 500 }
                  : { color: activeState ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: activeState ? 600 : 500 }
              }
            >
              {item.label}
            </span>
            {activeState && (
              <div
                data-testid="reels-nav-dot"
                className="reels-nav-dot"
                style={isReelsDark ? { background: '#FF073A' } : undefined}
              />
            )}
          </div>
        );
      })}
    </nav>
  );

  return (
    <>
      {isDesktop ? renderDesktopChrome() : renderMobileNav()}

      {showCreateChoice && (
        <ErrorBoundary variant="route">
          <Suspense fallback={null}>
            <CreateChoice
              isOpen={showCreateChoice}
              onClose={() => setShowCreateChoice(false)}
              onSelectType={(type) => {
                setShowCreateChoice(false);
                setStudioInitialStep(type);
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {(studioInitialStep === 'video' || studioInitialStep === 'image') && (
        <ErrorBoundary variant="route">
          <Suspense fallback={null}>
            <VideoUploadStudio
              initialStep="gallery"
              postType={studioInitialStep}
              onClose={() => setStudioInitialStep(null)}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {studioInitialStep === 'text' && (
        <ErrorBoundary variant="route">
          <Suspense fallback={null}>
            <TextPostStudio
              onClose={() => setStudioInitialStep(null)}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );
};

export default Navbar;
