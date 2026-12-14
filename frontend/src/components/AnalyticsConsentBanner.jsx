import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  getAnalyticsConsent,
  setAnalyticsConsent,
  isBrowserOptedOut,
  CONSENT_CHANGED_EVENT,
} from '../utils/analytics';

const HIDE_NAVBAR_ROUTES = [
  '/login',
  '/spotlight',
  '/',
  '/about',
  '/how-it-works',
  '/creator-guidelines',
  '/faq',
  '/terms',
  '/privacy',
  '/grievance',
  '/support',
];

export default function AnalyticsConsentBanner() {
  const location = useLocation();
  const authCtx = useAuth();
  const backendUser = authCtx?.backendUser;
  const isOnboardingLocked = Boolean(
    (typeof document !== 'undefined' && document.documentElement?.dataset?.onboardingActive === '1') ||
    (backendUser && backendUser.id && !backendUser.onboardingCompleted)
  );
  const [onboardingActive, setOnboardingActive] = useState(isOnboardingLocked);
  const [visible, setVisible] = useState(() => !isBrowserOptedOut() && getAnalyticsConsent() === null);

  useEffect(() => {
    const syncVisibility = () => {
      setVisible(!isBrowserOptedOut() && getAnalyticsConsent() === null);
      const domActive = typeof document !== 'undefined' && document.documentElement?.dataset?.onboardingActive === '1';
      setOnboardingActive(Boolean(domActive || (backendUser && backendUser.id && !backendUser.onboardingCompleted)));
    };
    syncVisibility();
    window.addEventListener(CONSENT_CHANGED_EVENT, syncVisibility);
    window.addEventListener('drandee_onboarding_state', syncVisibility);
    window.addEventListener('user_updated', syncVisibility);
    return () => {
      window.removeEventListener(CONSENT_CHANGED_EVENT, syncVisibility);
      window.removeEventListener('drandee_onboarding_state', syncVisibility);
      window.removeEventListener('user_updated', syncVisibility);
    };
  }, [backendUser]);

  if (!visible || onboardingActive) return null;

  const hasBottomNav = !HIDE_NAVBAR_ROUTES.includes(location.pathname);
  const bottomPositionClass = hasBottomNav
    ? 'bottom-[calc(76px+env(safe-area-inset-bottom))] lg:bottom-6'
    : 'bottom-[calc(16px+env(safe-area-inset-bottom))] lg:bottom-6';

  const handleAccept = () => {
    setAnalyticsConsent(true);
    setVisible(false);
  };

  const handleReject = () => {
    setAnalyticsConsent(false);
    setVisible(false);
  };

  return (
    <aside
      role="region"
      aria-label="Analytics consent"
      data-testid="analytics-consent-banner"
      className={`fixed ${bottomPositionClass} left-3 right-3 sm:left-auto sm:right-6 sm:max-w-[420px] z-[950] rounded-2xl bg-[var(--bg-elevated,var(--bg-primary))] border border-[var(--border)] shadow-xl p-4`}
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)] leading-snug">
            Privacy &amp; Analytics
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
            Allow privacy-friendly usage analytics so we can improve Drandee. No personal data, cross-site tracking, or ad personalization is collected. You can change this anytime in Settings or read our{' '}
            <Link
              to="/privacy"
              className="underline font-medium text-[var(--primary)] hover:opacity-80"
            >
              Privacy Policy
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
          <button
            type="button"
            onClick={handleReject}
            className="min-h-[44px] px-4 py-2 rounded-xl text-[14px] font-semibold bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text-primary)] hover:opacity-90 active:scale-[0.99] transition"
          >
            Reject Analytics
          </button>
          <button
            type="button"
            onClick={handleAccept}
            className="min-h-[44px] px-4 py-2 rounded-xl text-[14px] font-semibold bg-[var(--primary-btn,var(--primary))] text-white hover:opacity-90 active:scale-[0.99] transition"
          >
            Accept Analytics
          </button>
        </div>
      </div>
    </aside>
  );
}
