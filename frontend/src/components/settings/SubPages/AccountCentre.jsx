import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { User, Key, Monitor, Activity, TrendingUp } from 'lucide-react';
import { apiCall } from '../../../utils/apiCall';
import { validateUsername, normalizeUsername } from '../../../utils/usernameRules';
import DefaultAvatar from '../../DefaultAvatar';
import SettingsSection from '../SettingsSection';
import SettingsRow from '../SettingsRow';

function maskEmail(e) {
  if (!e || !e.includes('@')) return '•••@•••';
  const [l, d] = e.split('@');
  return l.slice(0, 2) + '•'.repeat(Math.max(3, l.length - 2)) + '@' + d;
}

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

export default function AccountCentre({ initialSection = 'account', onSelectSection }) {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const [passwordForm, setPasswordForm] = useState({ current: '', newPw: '', confirm: '' });
  const [passwordLoading, setPasswordLoading] = useState(false);

  const [emailForm, setEmailForm] = useState({ newEmail: '', currentPassword: '' });
  const [emailLoading, setEmailLoading] = useState(false);

  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [loginHistory, setLoginHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const savedUsernameRef = useRef('');
  const [usernameStatus, setUsernameStatus] = useState('idle'); // idle | checking | available | taken | error
  const [usernameError, setUsernameError] = useState('');
  const usernameSeqRef = useRef(0);
  const usernameAbortRef = useRef(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    Promise.all([
      apiCall('/settings/profile'),
      apiCall('/settings/providers'),
    ]).then(([profileRes, provRes]) => {
      if (profileRes.success) {
        setProfile(profileRes.profile);
        savedUsernameRef.current = normalizeUsername(profileRes.profile?.username);
      }
      if (provRes.success) setProviders(provRes.providers || []);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!profile) return undefined;
    const raw = profile.username || '';
    const norm = normalizeUsername(raw);
    if (!norm || norm === savedUsernameRef.current) {
      setUsernameStatus('idle');
      setUsernameError('');
      return undefined;
    }

    const clientCheck = validateUsername(norm);
    if (!clientCheck.valid) {
      setUsernameStatus('error');
      setUsernameError(clientCheck.error);
      return undefined;
    }

    setUsernameStatus('checking');
    setUsernameError('');
    const seq = ++usernameSeqRef.current;
    const timer = setTimeout(async () => {
      if (usernameAbortRef.current) usernameAbortRef.current.abort();
      const controller = new AbortController();
      usernameAbortRef.current = controller;
      try {
        const res = await fetch(`/api/username/available?u=${encodeURIComponent(clientCheck.normalized)}`, {
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted || seq !== usernameSeqRef.current) return;
        if (!res.ok) {
          setUsernameStatus('error');
          setUsernameError(data?.error || 'Could not check username.');
          return;
        }
        if (data.available) {
          setUsernameStatus('available');
          setUsernameError('');
        } else {
          setUsernameStatus(data.reason === 'taken' ? 'taken' : 'error');
          setUsernameError(data.error || (data.reason === 'taken' ? 'Username is already taken.' : 'Invalid username.'));
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && seq === usernameSeqRef.current) {
          setUsernameStatus('error');
          setUsernameError('Could not verify username availability.');
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      usernameAbortRef.current?.abort();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.username]);

  useEffect(() => {
    if (initialSection === 'sessions') {
      setSessionsLoading(true);
      apiCall('/security/sessions').then(res => {
        if (res.success) setSessions(res.sessions || []);
        setSessionsLoading(false);
      }).catch(() => setSessionsLoading(false));
    } else if (initialSection === 'activity') {
      setHistoryLoading(true);
      apiCall('/security/login-history').then(res => {
        if (res.success) setLoginHistory(res.history || []);
        setHistoryLoading(false);
      }).catch(() => setHistoryLoading(false));
    }
  }, [initialSection]);

  const saveProfile = async () => {
    if (!profile) return;
    const editedNorm = normalizeUsername(profile.username);
    const usernameChanged = editedNorm !== savedUsernameRef.current;
    if (usernameChanged) {
      const check = validateUsername(editedNorm);
      if (!check.valid) {
        setUsernameStatus('error');
        setUsernameError(check.error);
        return;
      }
      if (usernameStatus === 'checking' || usernameStatus === 'taken' || usernameStatus === 'error') {
        return;
      }
    }
    const trimmedCity = String(profile.city || '').trim();
    const trimmedState = String(profile.state || '').trim();
    const res = await apiCall('/settings/profile', 'PUT', {
      name: profile.name,
      username: usernameChanged ? editedNorm : profile.username,
      bio: profile.bio,
      city: trimmedCity,
      state: trimmedState,
      clearLocation: !trimmedCity && !trimmedState,
      birthday: profile.birthday || null,
    });
    if (res.success) {
      setProfile(res.profile);
      savedUsernameRef.current = normalizeUsername(res.profile?.username);
      setUsernameStatus('idle');
      setUsernameError('');
      try {
        const stored = JSON.parse(localStorage.getItem('user') || '{}');
        localStorage.setItem('user', JSON.stringify({ ...stored, username: res.profile.username || stored.username, city: res.profile.city || '', state: res.profile.state || '' }));
        window.dispatchEvent(new Event('user_updated'));
      } catch (_) {}
      showToast('Profile updated');
    } else {
      const isConflict = res.code === 'USERNAME_TAKEN' || res.code === 'RESERVED_USERNAME' || res.code === 'INVALID_USERNAME';
      if (isConflict) {
        setUsernameStatus(res.code === 'USERNAME_TAKEN' ? 'taken' : 'error');
        setUsernameError(res.error || 'That username is already taken.');
      }
      showToast(res.error || 'Failed to update', 'error');
    }
  };

  const removeLocation = async () => {
    const res = await apiCall('/user/location', 'PUT', { clearLocation: true });
    if (res.success) {
      setProfile((p) => (p ? { ...p, city: '', state: '' } : p));
      try {
        const stored = JSON.parse(localStorage.getItem('user') || '{}');
        localStorage.setItem('user', JSON.stringify({ ...stored, city: '', state: '' }));
        window.dispatchEvent(new Event('user_updated'));
      } catch (_) {}
      showToast('Location removed');
    } else {
      showToast(res.error || 'Could not remove location', 'error');
    }
  };

  const unlinkProvider = async (pid) => {
    if (providers.length <= 1) { showToast("Can't remove your only sign-in method", 'error'); return; }
    const res = await apiCall(`/settings/providers/${pid}`, 'DELETE');
    if (res.success) {
      setProviders(res.providers || providers.filter(p => p !== pid));
      showToast(`${pid.replace('.com', '')} unlinked`);
    } else {
      showToast(res.error || 'Failed to unlink', 'error');
    }
  };

  const changePassword = async () => {
    if (!passwordForm.current || !passwordForm.newPw) { showToast('Fill all password fields', 'error'); return; }
    if (passwordForm.newPw.length < 8) { showToast('New password must be ≥ 8 characters', 'error'); return; }
    if (passwordForm.newPw !== passwordForm.confirm) { showToast("Passwords don't match", 'error'); return; }
    setPasswordLoading(true);
    const res = await apiCall('/settings/password', 'PUT', { currentPassword: passwordForm.current, newPassword: passwordForm.newPw });
    setPasswordLoading(false);
    if (res.success) { setPasswordForm({ current: '', newPw: '', confirm: '' }); showToast('Password updated'); }
    else showToast(res.error || 'Failed to update password', 'error');
  };

  const changeEmail = async () => {
    if (!emailForm.newEmail || !emailForm.currentPassword) { showToast('Fill all fields', 'error'); return; }
    if (!emailForm.newEmail.includes('@')) { showToast('Enter a valid email', 'error'); return; }
    setEmailLoading(true);
    const res = await apiCall('/settings/account', 'PUT', { email: emailForm.newEmail, currentPassword: emailForm.currentPassword });
    setEmailLoading(false);
    if (res.success) {
      setProfile(p => p ? { ...p, email: emailForm.newEmail } : p);
      setEmailForm({ newEmail: '', currentPassword: '' });
      showToast('Email updated');
    } else {
      showToast(res.error || 'Failed to update email', 'error');
    }
  };

  const revokeAllSessions = async () => {
    const res = await apiCall('/security/sessions/all', 'DELETE');
    if (res.success) {
      showToast('All other sessions revoked');
      apiCall('/security/sessions').then(r => r.success && setSessions(r.sessions || []));
    } else {
      showToast(res.error || 'Failed to revoke sessions', 'error');
    }
  };

  if (loading) return <Spinner />;

  const inputCls = "w-full bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl px-4 py-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--primary)]/30";
  const labelCls = "block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5";
  const btnPrimary = "px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-[14px] font-semibold disabled:opacity-50";
  const btnSecondary = "px-5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text-primary)] text-[14px] font-semibold";

  return (
    <div className="p-4 md:p-8 overflow-y-auto">
      <div className="max-w-[600px] mx-auto space-y-6">

        {/* Identity Header */}
        <div className="flex items-center gap-4 py-2">
          <DefaultAvatar
            size={64}
            src={profile?.profilePic}
            creatorId={profile?.id}
            creatorName={profile?.name || profile?.username}
          />
          <div className="min-w-0">
            <p className="text-[18px] font-semibold text-[var(--text-primary)] truncate">{profile?.name || '—'}</p>
            <p className="text-[14px] text-[var(--text-secondary)] truncate">@{profile?.username || '—'}</p>
            <p className="text-[13px] text-[var(--text-muted)] mt-0.5">{maskEmail(profile?.email)}</p>
          </div>
        </div>

        {/* Quick nav */}
        {initialSection === 'account' && (
          <SettingsSection label="Manage">
            <SettingsRow icon={<User size={18}/>} title="Personal details" description="Name, bio, city" onClick={() => onSelectSection?.('personal')} />
            <SettingsRow icon={<Key size={18}/>} title="Password & security" description="Change password" onClick={() => onSelectSection?.('password')} />
            <SettingsRow icon={<Key size={18}/>} title="Connected sign-in" description="Linked providers" onClick={() => onSelectSection?.('providers')} />
            <SettingsRow icon={<Monitor size={18}/>} title="Active sessions" description="Signed-in devices" onClick={() => onSelectSection?.('sessions')} />
            <SettingsRow icon={<Activity size={18}/>} title="Activity log" description="Respects, saves, sign-in history" onClick={() => onSelectSection?.('activity')} />
            <SettingsRow icon={<TrendingUp size={18}/>} title="Drandee Studio" description="Analytics, dashboard and creator tools" onClick={() => onSelectSection?.('creator')} />
          </SettingsSection>
        )}

        {/* Personal details */}
        {initialSection === 'personal' && (
          <><div id="section-personal" /><SettingsSection label="Personal details">
            <div className="px-4 py-4 space-y-4">
              <div>
                <label className={labelCls}>Display name</label>
                <input
                  className={inputCls}
                  value={profile?.name || ''}
                  onChange={e => setProfile(p => p ? { ...p, name: e.target.value } : p)}
                  maxLength={50}
                  placeholder="Your display name"
                />
                <span className={`text-[11px] mt-1 block ${(profile?.name || '').length > 45 ? 'text-[var(--error)]' : 'text-[var(--text-muted)]'}`}>
                  {(profile?.name || '').length}/50
                </span>
              </div>
              <div>
                <label className={labelCls}>Bio</label>
                <input
                  className={inputCls}
                  value={profile?.bio || ''}
                  onChange={e => setProfile(p => p ? { ...p, bio: e.target.value } : p)}
                  maxLength={150}
                  placeholder="Tell people about yourself"
                />
                <span className={`text-[11px] mt-1 block ${(profile?.bio || '').length > 140 ? 'text-[var(--error)]' : 'text-[var(--text-muted)]'}`}>
                  {(profile?.bio || '').length}/150
                </span>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[13px] font-medium text-[var(--text-secondary)]">City &amp; Region</label>
                  {(profile?.city || profile?.state) && (
                    <button
                      type="button"
                      onClick={removeLocation}
                      className="text-[12px] font-semibold text-[var(--error)] hover:underline min-h-[32px] px-2"
                    >
                      Remove location
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    className={inputCls}
                    value={profile?.city || ''}
                    onChange={e => setProfile(p => p ? { ...p, city: e.target.value } : p)}
                    maxLength={50}
                    placeholder="City (e.g. Chennai)"
                    aria-label="City"
                  />
                  <input
                    className={inputCls}
                    value={profile?.state || ''}
                    onChange={e => setProfile(p => p ? { ...p, state: e.target.value } : p)}
                    maxLength={50}
                    placeholder="Region / State"
                    aria-label="Region or State"
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>Username</label>
                <input
                  className={inputCls}
                  value={profile?.username || ''}
                  onChange={e => setProfile(p => p ? { ...p, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') } : p)}
                  maxLength={20}
                  placeholder="your_username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  aria-invalid={usernameStatus === 'taken' || usernameStatus === 'error'}
                />
                {usernameStatus === 'checking' && (
                  <span className="text-[11px] mt-1 block text-[var(--text-muted)]">Checking availability…</span>
                )}
                {usernameStatus === 'available' && (
                  <span className="text-[11px] mt-1 block text-[var(--success,#10B981)]">Username is available</span>
                )}
                {(usernameStatus === 'taken' || usernameStatus === 'error') && usernameError && (
                  <span role="alert" className="text-[11px] mt-1 block text-[var(--error,#FF073A)]">{usernameError}</span>
                )}
                {usernameStatus === 'idle' && (
                  <span className="text-[11px] mt-1 block text-[var(--text-muted)]">
                    3–20 lowercase letters, numbers, or underscores.
                  </span>
                )}
              </div>
              <div>
                <label className={labelCls}>Birthday</label>
                <input
                  type="date"
                  className={inputCls}
                  value={profile?.birthday ? profile.birthday.split('T')[0] : ''}
                  onChange={e => setProfile(p => p ? { ...p, birthday: e.target.value } : p)}
                />
              </div>
              <button
                className={btnPrimary}
                onClick={saveProfile}
                disabled={usernameStatus === 'checking' || usernameStatus === 'taken' || usernameStatus === 'error'}
              >
                Save changes
              </button>
            </div>
          </SettingsSection></>
        )}

        {/* Connected providers */}
        {initialSection === 'providers' && (
          <><div id="section-providers" /><SettingsSection label="Connected sign-in">
            <div className="px-4 py-2 space-y-3">
              {['password', 'google.com', 'apple.com'].map(p => {
                const isLinked = providers.includes(p);
                return (
                  <div key={p} className="flex items-center justify-between py-2 border-b border-[var(--border)] last:border-0">
                    <div>
                      <p className="text-[15px] font-medium text-[var(--text-primary)] capitalize">{p.replace('.com', '')}</p>
                      <p className="text-[13px] text-[var(--text-secondary)]">{isLinked ? 'Connected' : 'Not connected'}</p>
                    </div>
                    {isLinked ? (
                      <button className={btnSecondary + ' text-[var(--error)] border-[var(--error)]/30'} onClick={() => unlinkProvider(p)}>Unlink</button>
                    ) : (
                      <button className={btnSecondary} disabled>Link</button>
                    )}
                  </div>
                );
              })}
            </div>
          </SettingsSection></>
        )}

        {/* Password */}
        {initialSection === 'password' && (
          <><div id="section-password" /><SettingsSection label="Change password">
            <div className="px-4 py-4 space-y-4">
              <div>
                <label className={labelCls}>Current password</label>
                <input type="password" className={inputCls} placeholder="Enter current password" value={passwordForm.current} onChange={e => setPasswordForm(p => ({ ...p, current: e.target.value }))} />
              </div>
              <div>
                <label className={labelCls}>New password</label>
                <input type="password" className={inputCls} placeholder="At least 8 characters" value={passwordForm.newPw} onChange={e => setPasswordForm(p => ({ ...p, newPw: e.target.value }))} />
              </div>
              <div>
                <label className={labelCls}>Confirm new password</label>
                <input type="password" className={inputCls} placeholder="Re-enter new password" value={passwordForm.confirm} onChange={e => setPasswordForm(p => ({ ...p, confirm: e.target.value }))} />
              </div>
              <button className={btnPrimary} onClick={changePassword} disabled={passwordLoading}>
                {passwordLoading ? 'Updating…' : 'Update password'}
              </button>
            </div>
          </SettingsSection></>
        )}

        {/* Email */}
        {initialSection === 'password' && (
          <SettingsSection label="Change email">
            <div className="px-4 py-4 space-y-4">
              <div>
                <label className={labelCls}>Current email</label>
                <input type="email" className={inputCls + ' opacity-60'} value={profile?.email || ''} disabled />
              </div>
              <div>
                <label className={labelCls}>New email</label>
                <input type="email" className={inputCls} placeholder="Enter new email address" value={emailForm.newEmail} onChange={e => setEmailForm(p => ({ ...p, newEmail: e.target.value }))} />
              </div>
              <div>
                <label className={labelCls}>Current password (for verification)</label>
                <input type="password" className={inputCls} placeholder="Enter current password" value={emailForm.currentPassword} onChange={e => setEmailForm(p => ({ ...p, currentPassword: e.target.value }))} />
              </div>
              <button className={btnPrimary} onClick={changeEmail} disabled={emailLoading}>
                {emailLoading ? 'Updating…' : 'Update email'}
              </button>
            </div>
          </SettingsSection>
        )}

        {/* Sessions */}
        {initialSection === 'sessions' && (
          <><div id="section-sessions" /><SettingsSection label="Active sessions">
            <div className="px-4 py-4">
              {sessionsLoading ? (
                <Spinner />
              ) : (
                <>
                  <div className="flex justify-end mb-4">
                    <button className={btnSecondary + ' text-[var(--error)] border-[var(--error)]/30'} onClick={revokeAllSessions}>Log out all other devices</button>
                  </div>
                  {sessions.length === 0 ? (
                    <p className="text-[var(--text-muted)] text-[14px]">No active sessions found.</p>
                  ) : (
                    <div className="space-y-3">
                      {sessions.map(s => (
                        <div key={s.id} className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)]">
                          <Monitor size={20} className="text-[var(--text-secondary)] flex-shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">{s.device || 'Unknown Device'} · {s.browser || 'Unknown Browser'}</p>
                            <p className="text-[12px] text-[var(--text-muted)]">{s.ip_address} · {new Date(s.last_active).toLocaleString()}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </SettingsSection></>
        )}

        {/* Activity log */}
        {initialSection === 'activity' && (
          <>
            <SettingsSection label="Quick links">
              <SettingsRow
                icon={<User size={18} />}
                title="View your posts & saved items"
                description="Open your profile to manage posts and saved collections"
                onClick={() => navigate(profile?.username ? `/u/${profile.username}` : '/profile')}
              />
              <SettingsRow
                icon={<Activity size={18} />}
                title="Download account archive"
                description="Request a full export of your Drandee data"
                onClick={() => onSelectSection?.('data')}
              />
            </SettingsSection>

            <SettingsSection label="Recent sign-in history">
              <div className="px-4 py-4">
                {historyLoading ? (
                  <Spinner />
                ) : loginHistory.length === 0 ? (
                  <p className="text-[var(--text-muted)] text-[14px]">No recent sign-in activity recorded.</p>
                ) : (
                  <div className="space-y-3">
                    {loginHistory.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)]">
                        <div className="min-w-0">
                          <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                            {item.device || 'Device'} · {item.browser || item.provider || 'Sign-in'}
                          </p>
                          <p className="text-[12px] text-[var(--text-muted)]">
                            {item.ip_address || 'Unknown IP'} · {new Date(item.created_at).toLocaleString()}
                          </p>
                        </div>
                        <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-secondary)]">
                          {item.status || 'SUCCESS'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </SettingsSection>
          </>
        )}

        {/* Drandee Studio */}
        {initialSection === 'creator' && (
          <SettingsSection label="Drandee Studio">
            <div className="p-4">
              <div className="p-5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] space-y-4">
                <div className="flex items-start gap-3">
                  <span className="w-10 h-10 rounded-xl bg-[var(--primary)]/10 text-[var(--primary)] flex items-center justify-center shrink-0">
                    <TrendingUp size={20} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-semibold text-[var(--text-primary)] leading-snug">
                      Drandee Studio
                    </h3>
                    <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                      Analytics, dashboard and creator tools
                    </p>
                  </div>
                </div>
                <p className="text-[13px] text-[var(--text-muted)] leading-relaxed">
                  Track views, Respects, audience growth, and top posts across your content.
                </p>
                <button
                  type="button"
                  className={`${btnPrimary} w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center`}
                  onClick={() => navigate('/analytics')}
                >
                  Open Drandee Studio
                </button>
              </div>
            </div>
          </SettingsSection>
        )}

      </div>
      {toast && <Toast msg={toast.msg} type={toast.type} />}
    </div>
  );
}
