import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { apiCall } from '../utils/apiCall';
import { useAuth } from './AuthContext';

export const SettingsContext = createContext(null);

const DEFAULT_PRIVACY = {
  isPrivate: false,
  showActivityStatus: true,
  allowMentions: true,
  allowDms: true,
};

const DEFAULT_NOTIFICATIONS = {
  respect: true,
  comment: true,
  follow: true,
  mention: true,
  reply: true,
  system: true,
  push: true,
  email: true,
};

const DEFAULT_PREFERENCES = {
  autoplayVideos: true,
  dataSaverMode: false,
  theme: 'dark',
  language: 'en',
};

function syncUserLocalStorage(patch) {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const updated = { ...parsed, ...patch };
    localStorage.setItem('user', JSON.stringify(updated));
    window.dispatchEvent(new Event('user_updated'));
  } catch {}
}

export function SettingsProvider({ children }) {
  const { user: currentUser, loading: authLoading } = useAuth() || {};
  const authReady = !authLoading;

  const [privacy, setPrivacy] = useState(DEFAULT_PRIVACY);
  const [privacyLoaded, setPrivacyLoaded] = useState(false);
  const [notifications, setNotifications] = useState(DEFAULT_NOTIFICATIONS);
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);

  const privacyRef = useRef(DEFAULT_PRIVACY);
  const notificationsRef = useRef(DEFAULT_NOTIFICATIONS);
  const preferencesRef = useRef(DEFAULT_PREFERENCES);
  const revCounterRef = useRef(0);
  const keyRevsRef = useRef({});

  const refreshSlice = useCallback(async (slice) => {
    if (slice === 'privacy') {
      const res = await apiCall('/settings/privacy');
      if (res?.success && res.privacy) {
        const normalized = { ...DEFAULT_PRIVACY, ...res.privacy };
        privacyRef.current = normalized;
        setPrivacy(normalized);
        syncUserLocalStorage({
          isProtected: Boolean(normalized.isPrivate),
          privateAccount: Boolean(normalized.isPrivate),
        });
      }
      setPrivacyLoaded(true);
      return res;
    }
    if (slice === 'notifications') {
      const res = await apiCall('/settings/notifications');
      if (res?.success && res.notifications) {
        const normalized = { ...DEFAULT_NOTIFICATIONS, ...res.notifications };
        notificationsRef.current = normalized;
        setNotifications(normalized);
      }
      setNotificationsLoaded(true);
      return res;
    }
    if (slice === 'preferences') {
      const res = await apiCall('/settings/preferences');
      if (res?.success && res.preferences) {
        const normalized = {
          ...DEFAULT_PREFERENCES,
          ...res.preferences,
          autoplayVideos: res.preferences.autoplayVideos !== false,
          dataSaverMode: Boolean(res.preferences.dataSaverMode),
        };
        preferencesRef.current = normalized;
        setPreferences(normalized);
      }
      setPreferencesLoaded(true);
      return res;
    }
    return null;
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!currentUser) {
      privacyRef.current = DEFAULT_PRIVACY;
      notificationsRef.current = DEFAULT_NOTIFICATIONS;
      preferencesRef.current = DEFAULT_PREFERENCES;
      setPrivacy(DEFAULT_PRIVACY);
      setNotifications(DEFAULT_NOTIFICATIONS);
      setPreferences(DEFAULT_PREFERENCES);
      setPrivacyLoaded(false);
      setNotificationsLoaded(false);
      setPreferencesLoaded(false);
      return;
    }

    let cancelled = false;
    Promise.all([
      refreshSlice('privacy').catch(() => { if (!cancelled) setPrivacyLoaded(true); }),
      refreshSlice('notifications').catch(() => { if (!cancelled) setNotificationsLoaded(true); }),
      refreshSlice('preferences').catch(() => { if (!cancelled) setPreferencesLoaded(true); }),
    ]);
    return () => {
      cancelled = true;
    };
  }, [authReady, currentUser, refreshSlice]);

  const updateKeyedSlice = useCallback(async ({
    endpoint,
    responseField,
    stateRef,
    setState,
    sliceKey,
    key,
    val,
    onCommitted,
  }) => {
    const rev = ++revCounterRef.current;
    const trackingKey = `${sliceKey}:${key}`;
    keyRevsRef.current[trackingKey] = rev;

    const prevVal = stateRef.current[key];
    const nextState = { ...stateRef.current, [key]: val };
    stateRef.current = nextState;
    setState(nextState);

    if (onCommitted) onCommitted(nextState);

    try {
      const res = await apiCall(endpoint, 'PUT', nextState);
      if (!res?.success) {
        if (keyRevsRef.current[trackingKey] === rev) {
          const rolledBack = { ...stateRef.current, [key]: prevVal };
          stateRef.current = rolledBack;
          setState(rolledBack);
          if (onCommitted) onCommitted(rolledBack);
        }
        return { success: false, error: res?.error || 'Update failed' };
      }

      if (res[responseField]) {
        const merged = { ...stateRef.current };
        Object.keys(res[responseField]).forEach((k) => {
          const tKey = `${sliceKey}:${k}`;
          if (!keyRevsRef.current[tKey] || keyRevsRef.current[tKey] <= rev) {
            merged[k] = res[responseField][k];
          }
        });
        stateRef.current = merged;
        setState(merged);
        if (onCommitted) onCommitted(merged);
      }
      return { success: true };
    } catch (err) {
      if (keyRevsRef.current[trackingKey] === rev) {
        const rolledBack = { ...stateRef.current, [key]: prevVal };
        stateRef.current = rolledBack;
        setState(rolledBack);
        if (onCommitted) onCommitted(rolledBack);
      }
      return { success: false, error: err?.message || 'Update failed' };
    }
  }, []);

  const updatePrivacy = useCallback(
    (key, val) =>
      updateKeyedSlice({
        endpoint: '/settings/privacy',
        responseField: 'privacy',
        stateRef: privacyRef,
        setState: setPrivacy,
        sliceKey: 'privacy',
        key,
        val,
        onCommitted: (next) => {
          if (key === 'isPrivate') {
            syncUserLocalStorage({
              isProtected: Boolean(next.isPrivate),
              privateAccount: Boolean(next.isPrivate),
            });
          }
        },
      }),
    [updateKeyedSlice]
  );

  const updateNotificationPref = useCallback(
    (key, val) =>
      updateKeyedSlice({
        endpoint: '/settings/notifications',
        responseField: 'notifications',
        stateRef: notificationsRef,
        setState: setNotifications,
        sliceKey: 'notifications',
        key,
        val,
      }),
    [updateKeyedSlice]
  );

  const updateFeedPreference = useCallback(
    (key, val) =>
      updateKeyedSlice({
        endpoint: '/settings/preferences',
        responseField: 'preferences',
        stateRef: preferencesRef,
        setState: setPreferences,
        sliceKey: 'preferences',
        key,
        val,
      }),
    [updateKeyedSlice]
  );

  return (
    <SettingsContext.Provider
      value={{
        privacy,
        privacyLoaded,
        notifications,
        notificationsLoaded,
        preferences,
        preferencesLoaded,
        refreshSlice,
        updatePrivacy,
        updateNotificationPref,
        updateFeedPreference,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
