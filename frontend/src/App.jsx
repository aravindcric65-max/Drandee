import React, { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter as Router } from 'react-router-dom';
import AppRoutes from './routes/AppRoutes';
import { UploadProvider } from './context/UploadContext';
import { AuthProvider } from './context/AuthContext';
import { UserProvider } from './context/UserContext';
import { SettingsProvider } from './context/SettingsContext';
import GlobalUploadToast from './components/studio/GlobalUploadToast';
import PushNotification from './components/notifications/PushNotification';
import ErrorBoundary from './components/ErrorBoundary';
import OfflineBanner from './components/OfflineBanner';
import AnalyticsConsentBanner from './components/AnalyticsConsentBanner';
import { initAnalyticsConsent } from './utils/analytics';
import { applyTheme, getTheme, THEME_STORAGE_KEY } from './utils/theme';
import { startVersionCheck } from './utils/versionCheck';
import './index.css';

function App() {
  // Remove the pre-React brand splash once React has mounted.
  useEffect(() => {
    const splash = document.getElementById('brand-splash');
    if (!splash) return undefined;
    splash.dataset.reactMounted = '1';
    const t = setTimeout(() => {
      splash.classList.add('brand-splash-hide');
      setTimeout(() => { if (splash.parentNode) splash.parentNode.removeChild(splash); }, 300);
    }, 150);
    return () => clearTimeout(t);
  }, []);

  // Initialize stored analytics preference after mount (respects GPC/DNT and defaults to disabled).
  useEffect(() => {
    initAnalyticsConsent();
  }, []);

  // Sync persisted theme preference across initial mount and other tabs.
  useEffect(() => {
    applyTheme(getTheme());
    const onStorage = (e) => {
      if (!e || e.key === THEME_STORAGE_KEY || e.key === null) {
        applyTheme(getTheme());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Silently check for newer deployed bundles every 15m and on window focus.
  useEffect(() => startVersionCheck(), []);

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary variant="app">
        <AuthProvider>
          <UserProvider>
            <SettingsProvider>
              <UploadProvider>
                <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                  <OfflineBanner />
                  <AppRoutes />
                  <AnalyticsConsentBanner />
                  <GlobalUploadToast />
                  <PushNotification />
                </Router>
              </UploadProvider>
            </SettingsProvider>
          </UserProvider>
        </AuthProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}

export default App;
