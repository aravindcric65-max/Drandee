import React, { useState, useEffect } from 'react';
import { useSettings } from '../../../context/SettingsContext';
import SettingsToggle from '../SettingsToggle';
import SettingsSection from '../SettingsSection';
import {
  getAnalyticsConsent,
  setAnalyticsConsent,
  isBrowserOptedOut,
  CONSENT_CHANGED_EVENT,
} from '../../../utils/analytics';

function Spinner() {
  return (
    <div className="flex items-center justify-center py-16">
      <div className="w-8 h-8 border-2 border-[var(--border)] border-t-[var(--primary)] rounded-full animate-spin" />
    </div>
  );
}

function Toast({ msg, type = 'success' }) {
  return (
    <div role="status" className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-[300] px-5 py-3 rounded-2xl text-[14px] font-medium shadow-xl ${type === 'error' ? 'bg-[var(--error)] text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border)]'}`}>
      {msg}
    </div>
  );
}

export default function PrivacyControls() {
  const { privacy, privacyLoaded, refreshSlice, updatePrivacy } = useSettings();
  const [toast, setToast] = useState(null);
  const [analyticsOptedOut, setAnalyticsOptedOut] = useState(() => isBrowserOptedOut());
  const [analyticsEnabled, setAnalyticsEnabled] = useState(
    () => !isBrowserOptedOut() && getAnalyticsConsent() === 'granted'
  );

  useEffect(() => {
    const syncConsent = () => {
      const optedOut = isBrowserOptedOut();
      setAnalyticsOptedOut(optedOut);
      setAnalyticsEnabled(!optedOut && getAnalyticsConsent() === 'granted');
    };
    window.addEventListener(CONSENT_CHANGED_EVENT, syncConsent);
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, syncConsent);
  }, []);

  const handleAnalyticsToggle = () => {
    if (analyticsOptedOut) return;
    const next = !analyticsEnabled;
    setAnalyticsConsent(next);
    setAnalyticsEnabled(next);
    showToast(next ? 'Analytics enabled' : 'Analytics disabled');
  };

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    if (!privacyLoaded) {
      refreshSlice('privacy').catch(() => {});
    }
  }, [privacyLoaded, refreshSlice]);

  const handleUpdate = async (key, val) => {
    const res = await updatePrivacy(key, val);
    if (!res?.success) {
      showToast("Couldn't update this setting. Try again.", 'error');
    }
  };

  const selectCls = "w-full bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl px-4 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:ring-2 focus:ring-[var(--primary)]/30 appearance-none cursor-pointer";

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto space-y-4">
        <SettingsSection label="Analytics &amp; consent">
          <SettingsToggle
            active={analyticsEnabled}
            disabled={analyticsOptedOut}
            onChange={handleAnalyticsToggle}
            label="Usage analytics"
            description={
              analyticsOptedOut
                ? 'Disabled automatically because your browser sends Do Not Track or Global Privacy Control.'
                : 'Share anonymous page-view and feature usage metrics to help improve Drandee. No personal data is collected.'
            }
          />
        </SettingsSection>

        {!privacyLoaded ? (
          <Spinner />
        ) : (
          <>
            <SettingsSection label="Account privacy">
              <SettingsToggle
                active={!!privacy?.isPrivate}
                onChange={() => handleUpdate('isPrivate', !privacy?.isPrivate)}
                label="Private account"
                description="Only approved followers can see your posts."
              />
              <SettingsToggle
                active={!!privacy?.showActivityStatus}
                onChange={() => handleUpdate('showActivityStatus', !privacy?.showActivityStatus)}
                label="Activity status"
                description="Let followers see when you are active."
              />
            </SettingsSection>

            <SettingsSection label="Interactions">
              <div className="px-4 py-4 space-y-4">
                <div>
                  <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">Who can message me</label>
                  <select
                    className={selectCls}
                    value={privacy?.allowDms === false ? 'false' : 'true'}
                    onChange={e => handleUpdate('allowDms', e.target.value === 'true')}
                  >
                    <option value="true">Everyone</option>
                    <option value="false">No one</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">Who can mention me</label>
                  <select
                    className={selectCls}
                    value={privacy?.allowMentions === false ? 'false' : 'true'}
                    onChange={e => handleUpdate('allowMentions', e.target.value === 'true')}
                  >
                    <option value="true">Everyone</option>
                    <option value="false">No one</option>
                  </select>
                </div>
              </div>
            </SettingsSection>
          </>
        )}
      </div>
      {toast && <Toast msg={toast.msg} type={toast.type} />}
    </div>
  );
}
