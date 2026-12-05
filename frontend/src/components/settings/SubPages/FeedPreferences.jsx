import React, { useState, useEffect } from 'react';
import { apiCall } from '../../../utils/apiCall';
import SettingsToggle from '../SettingsToggle';
import SettingsSection from '../SettingsSection';

function Spinner() {
  return (
    <div className="flex items-center justify-center py-16">
      <div className="w-8 h-8 border-2 border-[var(--border)] border-t-[var(--primary)] rounded-full animate-spin" />
    </div>
  );
}

function Toast({ msg, type = 'success' }) {
  return (
    <div className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-[300] px-5 py-3 rounded-2xl text-[14px] font-medium shadow-xl ${type === 'error' ? 'bg-[var(--error)] text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border)]'}`}>
      {msg}
    </div>
  );
}

export default function FeedPreferences() {
  const [prefs, setPrefs] = useState({ autoplayVideos: true, dataSaverMode: false });
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    apiCall('/settings/preferences').then(res => {
      if (res.success) setPrefs({
        autoplayVideos: res.preferences?.autoplayVideos !== false,
        dataSaverMode: !!res.preferences?.dataSaverMode,
      });
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const updatePref = async (key, val) => {
    const prev = prefs;
    const updated = { ...prefs, [key]: val };
    setPrefs(updated);
    const res = await apiCall('/settings/preferences', 'PUT', updated);
    if (res.success) {
      showToast('Preference updated');
    } else {
      setPrefs(prev);
      showToast('Failed to update preference', 'error');
    }
  };

  if (loading) return <Spinner />;

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto">
        <SettingsSection label="Feed preferences">
          <SettingsToggle
            active={prefs.autoplayVideos}
            onChange={() => updatePref('autoplayVideos', !prefs.autoplayVideos)}
            label="Autoplay videos"
            description="Videos play automatically as you scroll."
          />
          <SettingsToggle
            active={prefs.dataSaverMode}
            onChange={() => updatePref('dataSaverMode', !prefs.dataSaverMode)}
            label="Data saver mode"
            description="Reduces video quality to save mobile data."
          />
        </SettingsSection>
      </div>
      {toast && <Toast msg={toast.msg} type={toast.type} />}
    </div>
  );
}
