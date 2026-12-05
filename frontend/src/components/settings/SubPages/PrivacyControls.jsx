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

export default function PrivacyControls() {
  const [privacy, setPrivacy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    apiCall('/settings/privacy').then(res => {
      if (res.success) setPrivacy(res.privacy);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const updatePrivacy = async (key, val) => {
    const prev = privacy;
    const updated = { ...privacy, [key]: val };
    setPrivacy(updated); // optimistic
    const res = await apiCall('/settings/privacy', 'PUT', updated);
    if (!res.success) {
      setPrivacy(prev); // rollback
      showToast("Couldn't update this setting. Try again.", 'error');
    }
  };

  if (loading) return <Spinner />;

  const selectCls = "w-full bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl px-4 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:ring-2 focus:ring-[var(--primary)]/30 appearance-none cursor-pointer";

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto space-y-4">
        <SettingsSection label="Account privacy">
          <SettingsToggle
            active={!!privacy?.isPrivate}
            onChange={() => updatePrivacy('isPrivate', !privacy?.isPrivate)}
            label="Private account"
            description="Only approved followers can see your posts."
          />
          <SettingsToggle
            active={!!privacy?.showActivityStatus}
            onChange={() => updatePrivacy('showActivityStatus', !privacy?.showActivityStatus)}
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
                onChange={e => updatePrivacy('allowDms', e.target.value === 'true')}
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
                onChange={e => updatePrivacy('allowMentions', e.target.value === 'true')}
              >
                <option value="true">Everyone</option>
                <option value="false">No one</option>
              </select>
            </div>
          </div>
        </SettingsSection>
      </div>
      {toast && <Toast msg={toast.msg} type={toast.type} />}
    </div>
  );
}
