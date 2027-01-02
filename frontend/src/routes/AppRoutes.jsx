import React, { Suspense, useEffect, useCallback, useRef } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import ErrorBoundary from '../components/ErrorBoundary';
import { useAuth } from '../context/AuthContext';
import { getSafeRedirectPath } from '../utils/safeRedirect';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { schedulePrimaryRoutePrefetch } from '../utils/routePrefetch';
import NotFoundView from '../components/common/NotFoundView';
import { trackPageView } from '../utils/analytics';

import Landing from '../pages/Landing';

const Login = lazyWithRetry(() => import('../pages/Login'));

const Home = lazyWithRetry(() => import('../pages/Home'));
const Navbar = lazyWithRetry(() => import('../components/Navbar'));

// Heavy non-landing routes (Lazy with 1 chunk retry)
const About = lazyWithRetry(() => import('../pages/About'));
const Explore = lazyWithRetry(() => import('../pages/Explore'));
const CreatorsInfo = lazyWithRetry(() => import('../pages/CreatorsInfo'));
const ForBrands = lazyWithRetry(() => import('../pages/ForBrands'));
const HowItWorks = lazyWithRetry(() => import('../pages/HowItWorks'));
const CreatorGuidelines = lazyWithRetry(() => import('../pages/CreatorGuidelines'));
const Faq = lazyWithRetry(() => import('../pages/Faq'));
const Reels = lazyWithRetry(() => import('../pages/Reels'));
const Theatre = lazyWithRetry(() => import('../pages/Theatre'));
const Profile = lazyWithRetry(() => import('../pages/Profile'));
const Upload = lazyWithRetry(() => import('../pages/Upload'));
const Spotlight = lazyWithRetry(() => import('../pages/Spotlight'));
const Settings = lazyWithRetry(() => import('../pages/Settings'));
const Search = lazyWithRetry(() => import('../pages/Search'));
const HashtagPage = lazyWithRetry(() => import('../pages/HashtagPage'));
const AudioPage = lazyWithRetry(() => import('../components/reels/AudioPage'));
const Notifications = lazyWithRetry(() => import('../pages/Notifications'));
const OnboardingFlow = lazyWithRetry(() => import('../components/onboarding/OnboardingFlow'));
const CreatorDashboard = lazyWithRetry(() => import('../pages/creator/Dashboard'));
const CreatorAnalytics = lazyWithRetry(() => import('../pages/creator/Analytics'));
const CreatorTopPosts = lazyWithRetry(() => import('../pages/creator/TopPosts'));
const CreatorAudience = lazyWithRetry(() => import('../pages/creator/Audience'));
const AnalyticsDashboard = lazyWithRetry(() => import('../pages/AnalyticsDashboard'));
const PostDetail = lazyWithRetry(() => import('../pages/PostDetail'));
const TermsOfService = lazyWithRetry(() => import('../pages/TermsOfService'));
const PrivacyPolicy = lazyWithRetry(() => import('../pages/PrivacyPolicy'));
const SecurityPage = lazyWithRetry(() => import('../pages/Security'));
const GrievanceOfficer = lazyWithRetry(() => import('../pages/GrievanceOfficer'));
const SupportContact = lazyWithRetry(() => import('../pages/SupportContact'));

const RouteSkeleton = () => (
  <div
    className="min-h-screen w-full bg-[var(--bg-primary)] text-[var(--text-primary)] px-4 pt-6 pb-24"
    aria-busy="true"
    aria-label="Loading page"
  >
    <div className="max-w-[600px] mx-auto space-y-5">
      <div className="h-9 w-40 rounded-xl bg-[var(--bg-secondary)] animate-pulse" />
      <div className="rounded-2xl border border-[var(--border)] p-4 space-y-3 bg-[var(--bg-secondary)]/40">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[var(--bg-secondary)] animate-pulse" />
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-32 rounded bg-[var(--bg-secondary)] animate-pulse" />
            <div className="h-3 w-20 rounded bg-[var(--bg-secondary)] animate-pulse" />
          </div>
        </div>
        <div className="aspect-[4/5] w-full rounded-xl bg-[var(--bg-secondary)] animate-pulse" />
      </div>
    </div>
  </div>
);

// 1. Protected Route
const ProtectedRoute = ({ children }) => {
  const { user, loading, backendSyncStatus, backendSyncError, retryBackendSync, backendUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  // Stable callback: used as defense-in-depth. OnboardingFlow's own useEffect
  // handles navigation after state commit; this fires immediately on completion.
  const handleOnboardingComplete = useCallback(() => {
    navigate('/feed', { replace: true });
  }, [navigate]);

  // 1. Firebase auth still initializing
  if (loading) {
    return <RouteSkeleton />;
  }

  // 2. Not signed in → login (preserve the intended relative destination safely)
  if (!user) {
    const redirectPath = getSafeRedirectPath(`${location.pathname}${location.search}`, '/feed');
    return <Navigate to={`/login?next=${encodeURIComponent(redirectPath)}`} replace />;
  }

  // 3. Backend sync in progress — show skeleton, NOT a login redirect
  if (backendSyncStatus === 'idle' || backendSyncStatus === 'syncing') {
    return <RouteSkeleton />;
  }

  // 4. Backend sync failed — show retry, NOT a login redirect
  if (backendSyncStatus === 'error') {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-[var(--bg-primary)] gap-4" style={{ fontFamily: 'Inter, sans-serif' }}>
        <p className="text-[var(--text-primary)] text-base">
          {backendSyncError || 'Could not load your profile. Check your connection.'}
        </p>
        <button
          onClick={retryBackendSync}
          className="px-6 py-3 rounded-xl font-semibold text-white"
          style={{ background: 'var(--primary)' }}
        >
          Retry
        </button>
      </div>
    );
  }

  // 5. Sync ready — check onboarding
  const profileUser = backendUser;
  const needsOnboarding = profileUser && profileUser.id && !profileUser.onboardingCompleted;

  if (needsOnboarding) {
    return (
      <Suspense fallback={<RouteSkeleton />}>
        <OnboardingFlow onComplete={handleOnboardingComplete} />
      </Suspense>
    );
  }

  return children;
};

// 2. Public Route
const PublicRoute = ({ children }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <RouteSkeleton />;
  }

  if (user) {
    const params = new URLSearchParams(location.search);
    const target = getSafeRedirectPath(params.get('next'), '/feed');
    return <Navigate to={target} replace />;
  }
  return children;
};

// 3. Semi-public route — renders content logged-out, shows auth prompts on actions
const PublicProfileRoute = ({ children }) => {
  return children;
};

// 4. AuthGate — avoids blocking first paint for logged-out visitors while Firebase initializes;
// returning signed-in sessions keep showing RouteSkeleton until /feed redirect resolves.
const hasStoredSessionHint = () => {
  try {
    return Boolean(window.localStorage.getItem('token') || window.localStorage.getItem('user'));
  } catch {
    return false;
  }
};

const AuthGate = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading && hasStoredSessionHint()) return <RouteSkeleton />;
  if (user) return <Navigate to="/feed" replace />;
  return children;
};

const wrapRoute = (element) => (
  <ErrorBoundary variant="route">
    <Suspense fallback={<RouteSkeleton />}>
      {element}
    </Suspense>
  </ErrorBoundary>
);

const AppRoutes = () => {
  const location = useLocation();
  const { user } = useAuth();

  useEffect(() => {
    return schedulePrimaryRoutePrefetch(Boolean(user));
  }, [user]);

  // ── GA4: SPA route change tracker ────────────────────────────────────────
  // lastRawPathRef stores the previous raw pathname (never sent to GA) so we emit
  // once per pathname change, ignore query/hash-only changes, and skip StrictMode double-effects.
  const lastRawPathRef = useRef(null);
  useEffect(() => {
    if (lastRawPathRef.current === location.pathname) return;
    trackPageView(location.pathname, lastRawPathRef.current);
    lastRawPathRef.current = location.pathname;
  }, [location.pathname]);
  // ── end GA4 tracker ───────────────────────────────────────────────────────

  const hideNavbarRoutes = ['/login', '/spotlight', '/reels', '/theatre', '/upload', '/', '/explore', '/creators', '/for-brands', '/about', '/how-it-works', '/creator-guidelines', '/faq', '/terms', '/privacy', '/security', '/grievance', '/support'];
  const shouldShowNavbar = !hideNavbarRoutes.includes(location.pathname);

  return (
    <>
      <Routes>
        {/* AuthGate: logged-in → /feed, logged-out → Landing page */}
        <Route path="/" element={wrapRoute(<AuthGate><Landing /></AuthGate>)} />

        {/* ===== PUBLIC ROUTES ===== */}
        <Route path="/login" element={wrapRoute(<PublicRoute><Login /></PublicRoute>)} />

        {/* ===== PUBLIC CONTENT PAGES (no login required) ===== */}
        <Route path="/about" element={wrapRoute(<About />)} />
        <Route path="/how-it-works" element={wrapRoute(<HowItWorks />)} />
        <Route path="/creators" element={wrapRoute(<CreatorsInfo />)} />
        <Route path="/for-brands" element={wrapRoute(<ForBrands />)} />
        <Route path="/creator-guidelines" element={wrapRoute(<CreatorGuidelines />)} />
        <Route path="/faq" element={wrapRoute(<Faq />)} />

        <Route path="/explore" element={wrapRoute(<PublicProfileRoute><Explore /></PublicProfileRoute>)} />
        <Route path="/terms" element={wrapRoute(<TermsOfService />)} />
        <Route path="/privacy" element={wrapRoute(<PrivacyPolicy />)} />
        <Route path="/security" element={wrapRoute(<SecurityPage />)} />
        <Route path="/grievance" element={wrapRoute(<GrievanceOfficer />)} />
        <Route path="/support" element={wrapRoute(<SupportContact />)} />

        {/* ===== PROTECTED ROUTES ===== */}
        <Route path="/feed" element={wrapRoute(<ProtectedRoute><Home /></ProtectedRoute>)} />
        <Route path="/reels" element={wrapRoute(<PublicProfileRoute><Reels /></PublicProfileRoute>)} />
        <Route path="/theatre" element={wrapRoute(<PublicProfileRoute><Theatre /></PublicProfileRoute>)} />
        <Route path="/profile" element={wrapRoute(<ProtectedRoute><Profile /></ProtectedRoute>)} />
        <Route path="/profile/:id" element={wrapRoute(<ProtectedRoute><Profile /></ProtectedRoute>)} />
        <Route path="/u/:username" element={wrapRoute(<PublicProfileRoute><Profile /></PublicProfileRoute>)} />
        <Route path="/creator/:id" element={wrapRoute(<PublicProfileRoute><Profile /></PublicProfileRoute>)} />
        <Route path="/search" element={wrapRoute(<PublicProfileRoute><Search /></PublicProfileRoute>)} />
        <Route path="/notifications" element={wrapRoute(<ProtectedRoute><Notifications /></ProtectedRoute>)} />
        <Route path="/settings" element={wrapRoute(<ProtectedRoute><Settings /></ProtectedRoute>)} />
        <Route path="/upload" element={wrapRoute(<ProtectedRoute><Upload /></ProtectedRoute>)} />
        <Route path="/spotlight" element={wrapRoute(<ProtectedRoute><Spotlight /></ProtectedRoute>)} />
        <Route path="/tag/:tag" element={wrapRoute(<PublicProfileRoute><HashtagPage /></PublicProfileRoute>)} />
        <Route path="/post/:id" element={wrapRoute(<PublicProfileRoute><PostDetail /></PublicProfileRoute>)} />
        <Route path="/v/:id" element={wrapRoute(<PublicProfileRoute><PostDetail /></PublicProfileRoute>)} />
        <Route path="/audio/:audioId" element={wrapRoute(<PublicProfileRoute><AudioPage /></PublicProfileRoute>)} />
        <Route path="/audio/post/:postId" element={wrapRoute(<PublicProfileRoute><AudioPage /></PublicProfileRoute>)} />

        {/* ===== CREATOR ANALYTICS ROUTES ===== */}
        <Route path="/creator/dashboard" element={wrapRoute(<ProtectedRoute><CreatorDashboard /></ProtectedRoute>)} />
        <Route path="/creator/analytics" element={wrapRoute(<ProtectedRoute><CreatorAnalytics /></ProtectedRoute>)} />
        <Route path="/creator/top-posts" element={wrapRoute(<ProtectedRoute><CreatorTopPosts /></ProtectedRoute>)} />
        <Route path="/creator/audience" element={wrapRoute(<ProtectedRoute><CreatorAudience /></ProtectedRoute>)} />
        <Route path="/analytics" element={wrapRoute(<ProtectedRoute><AnalyticsDashboard /></ProtectedRoute>)} />

        {/* 404 — sets noindex so Google doesn't waste crawl budget on SPA routes */}
        <Route path="*" element={<ErrorBoundary variant="route"><NotFoundView /></ErrorBoundary>} />
      </Routes>

      {shouldShowNavbar && (
        <ErrorBoundary variant="route">
          <Suspense
            fallback={
              <div
                className="lg:hidden fixed bottom-0 left-0 right-0 h-14 bg-[var(--bg-primary)] border-t border-[var(--border)] z-40"
                aria-hidden="true"
              />
            }
          >
            <Navbar />
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );
};

export default AppRoutes;
