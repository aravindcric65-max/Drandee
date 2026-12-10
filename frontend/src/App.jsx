import React from 'react';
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
import './index.css';

function App() {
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
