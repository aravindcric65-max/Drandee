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

const TOGGLES = [
  { key: 'respect',  label: 'Respect notifications',  desc: 'When someone gives Respect to your content.' },
  { key: 'comment',  label: 'Comment notifications',  desc: 'When someone comments on your post.' },
  { key: 'follow',   label: 'Follow notifications',   desc: 'When someone starts following you.' },
  { key: 'mention',  label: 'Mention notifications',  desc: 'When someone mentions you in a post or comment.' },
  { key: 'reply',    label: 'Reply notifications',    desc: 'When someone replies to your comment.' },
  { key: 'system',   label: 'System notifications',   desc: 'Important account and safety alerts from Drandee.' },
  { key: 'push',     label: 'Push notifications',     desc: 'Allow Drandee to send push notifications to this device.' },
  { key: 'email',    label: 'Email notifications',    desc: 'Receive notification summaries by email.' },
];

export default function NotificationPrefs() {
  const [notifs, setNotifs] = useState({});
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    apiCall('/settings/notifications').then(res => {
      if (res.success) setNotifs(res.notifications || {});
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const updateNotif = async (key, val) => {
    const prev = notifs;
    const payload = { ...notifs, [key]: val };
    setNotifs(payload); // optimistic
    const res = await apiCall('/settings/notifications', 'PUT', payload);
    if (!res.success) {
      setNotifs(prev);
      showToast('Failed to update notification preference', 'error');
    }
  };

  if (loading) return <Spinner />;

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto">
        <SettingsSection label="Notification preferences">
          {TOGGLES.map(({ key, label, desc }) => (
            <SettingsToggle
              key={key}
              active={!!notifs[key]}
              onChange={() => updateNotif(key, !notifs[key])}
              label={label}
              description={desc}
            />
          ))}
        </SettingsSection>
      </div>
      {toast && <Toast msg={toast.msg} type={toast.type} />}
    </div>
  );
}
