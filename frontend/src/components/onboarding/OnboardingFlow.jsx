import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Camera } from 'lucide-react';
import { useUser } from '../../context/UserContext';
import { useAuth } from '../../context/AuthContext';
import DrandeeLogo from '../brand/DrandeeLogo';
import DefaultAvatar from '../DefaultAvatar';
import { API_URL, apiPost } from '../../api';
import { validateUsername } from '../../utils/usernameRules';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { trackEvent } from '../../utils/analytics';

const STEPS = ['username', 'profile', 'interests'];

const STEP_META = {
  username: { num: 1, label: 'Handle' },
  profile: { num: 2, label: 'Profile' },
  interests: { num: 3, label: 'Pick 3 interests' },
};

function resolveValidStep(rawStep) {
  if (rawStep === 'creators') return 'interests';
  return STEPS.includes(rawStep) ? rawStep : null;
}

const interestsList = [
  { id: 'music', label: 'Music', icon: '🎵' },
  { id: 'technology', label: 'Technology', icon: '💻' },
  { id: 'gaming', label: 'Gaming', icon: '🎮' },
  { id: 'fashion', label: 'Fashion', icon: '👗' },
  { id: 'fitness', label: 'Fitness', icon: '🏋️' },
  { id: 'photography', label: 'Photography', icon: '📸' },
  { id: 'travel', label: 'Travel', icon: '✈️' },
  { id: 'art', label: 'Art', icon: '🎨' },
  { id: 'comedy', label: 'Comedy', icon: '😂' },
  { id: 'business', label: 'Business', icon: '📈' },
  { id: 'sports', label: 'Sports', icon: '⚽' },
  { id: 'movies', label: 'Movies', icon: '🍿' },
  { id: 'food', label: 'Food', icon: '🍕' },
  { id: 'lifestyle', label: 'Lifestyle', icon: '✨' },
];

const getDraftKey = (userId) => (userId ? `drandee_onboarding_draft_${userId}` : null);

function readDraft(userId) {
  const key = getDraftKey(userId);
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function writeDraft(userId, draft) {
  const key = getDraftKey(userId);
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch (_) {}
}

function clearDraft(userId) {
  const key = getDraftKey(userId);
  if (!key) return;
  try {
    window.localStorage.removeItem(key);
  } catch (_) {}
}

function sanitizeDisplayName(rawName) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'user') return '';
  return trimmed.slice(0, 50);
}

const OnboardingFlow = ({ onComplete }) => {
  const { user, updateUser } = useUser();
  const { updateBackendUser } = useAuth() || {};
  const navigate = useNavigate();

  const initialDraft = readDraft(user?.id);

  const [step, setStep] = useState(() => {
    const draftStep = resolveValidStep(initialDraft?.step);
    if (draftStep) {
      return draftStep;
    }
    return !user?.onboardingCompleted && !user?.usernameSet ? 'username' : 'profile';
  });

  // Step 1: Handle
  const [usernameInput, setUsernameInput] = useState(() => {
    if (typeof initialDraft?.usernameInput === 'string') return initialDraft.usernameInput;
    if (!user?.usernameSet && user?.username) return user.username;
    return '';
  });
  const [usernameStatus, setUsernameStatus] = useState('idle'); // idle | checking | available | taken | error
  const [errorMessage, setErrorMessage] = useState('');
  const [usernameSuggestions, setUsernameSuggestions] = useState([]);
  const [canRetryCheck, setCanRetryCheck] = useState(false);
  const [checkRetryTick, setCheckRetryTick] = useState(0);

  // Step 2: Profile
  const [displayName, setDisplayName] = useState(() => {
    if (typeof initialDraft?.displayName === 'string') return initialDraft.displayName;
    return sanitizeDisplayName(user?.name);
  });
  const [bio, setBio] = useState(() => {
    if (typeof initialDraft?.bio === 'string') return initialDraft.bio.slice(0, 150);
    return String(user?.bio || '').slice(0, 150);
  });
  const [avatarUrl, setAvatarUrl] = useState(() => {
    if (typeof initialDraft?.avatarUrl === 'string') return initialDraft.avatarUrl;
    return user?.profilePic || '';
  });
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const avatarInputRef = useRef(null);

  // Step 3: Interests
  const [selectedInterests, setSelectedInterests] = useState(() => {
    if (Array.isArray(initialDraft?.selectedInterests)) return initialDraft.selectedInterests;
    return Array.isArray(user?.interests) ? user.interests : [];
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [stepError, setStepError] = useState('');

  const navigationTriggeredRef = useRef(false);
  const submitLockRef = useRef(false);
  const checkSeqRef = useRef(0);
  const activeCheckControllerRef = useRef(null);
  const hydratedUserIdRef = useRef(user?.id || null);
  const lastTrackedStepRef = useRef(null);

  const stepIndex = Math.max(0, STEPS.indexOf(step));
  const stepMeta = STEP_META[step] || STEP_META.username;

  // Hide AnalyticsConsentBanner cleanly while onboarding overlay is mounted
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.documentElement.dataset.onboardingActive = '1';
    window.dispatchEvent(new Event('drandee_onboarding_state'));
    return () => {
      delete document.documentElement.dataset.onboardingActive;
      window.dispatchEvent(new Event('drandee_onboarding_state'));
    };
  }, []);

  // Re-hydrate if user.id becomes available after first render
  useEffect(() => {
    if (!user?.id || hydratedUserIdRef.current === user.id) return;
    hydratedUserIdRef.current = user.id;
    const saved = readDraft(user.id);
    if (saved) {
      const savedStep = resolveValidStep(saved.step);
      if (savedStep) setStep(savedStep);
      if (typeof saved.usernameInput === 'string') setUsernameInput(saved.usernameInput);
      if (typeof saved.displayName === 'string') setDisplayName(saved.displayName);
      if (typeof saved.bio === 'string') setBio(saved.bio.slice(0, 150));
      if (typeof saved.avatarUrl === 'string') setAvatarUrl(saved.avatarUrl);
      if (Array.isArray(saved.selectedInterests)) setSelectedInterests(saved.selectedInterests);
    } else {
      if (!user.usernameSet && user.username && !usernameInput) setUsernameInput(user.username);
      if (!displayName) setDisplayName(sanitizeDisplayName(user.name));
      if (!bio && user.bio) setBio(String(user.bio).slice(0, 150));
      if (!avatarUrl && user.profilePic) setAvatarUrl(user.profilePic);
      if (selectedInterests.length === 0 && Array.isArray(user.interests) && user.interests.length > 0) {
        setSelectedInterests(user.interests);
      }
    }
  }, [user, usernameInput, displayName, bio, avatarUrl, selectedInterests.length]);

  // Persist localStorage draft keyed by user.id so refresh resumes seamlessly
  useEffect(() => {
    if (!user?.id || user?.onboardingCompleted) return;
    writeDraft(user.id, {
      step,
      usernameInput,
      displayName,
      bio,
      avatarUrl,
      selectedInterests,
    });
  }, [user?.id, user?.onboardingCompleted, step, usernameInput, displayName, bio, avatarUrl, selectedInterests]);

  // StrictMode-safe GA4 step-view event (sanitized step key only, zero PII)
  useEffect(() => {
    if (lastTrackedStepRef.current === step) return;
    lastTrackedStepRef.current = step;
    trackEvent('onboarding_step_view', { step });
  }, [step]);

  const syncUserAndAuth = useCallback((updatedUser) => {
    if (!updatedUser || typeof updatedUser !== 'object') return;
    try {
      const prevStored = JSON.parse(window.localStorage.getItem('user') || '{}') || {};
      window.localStorage.setItem('user', JSON.stringify({ ...prevStored, ...updatedUser }));
    } catch (_) {}
    updateUser(updatedUser);
    if (typeof updateBackendUser === 'function') {
      updateBackendUser(updatedUser);
    }
    window.dispatchEvent(new Event('user_updated'));
  }, [updateUser, updateBackendUser]);

  // Navigate to /feed once onboardingCompleted becomes true
  useEffect(() => {
    if (user?.onboardingCompleted && !navigationTriggeredRef.current) {
      navigationTriggeredRef.current = true;
      clearDraft(user?.id);
      if (typeof onComplete === 'function') onComplete();
      navigate('/feed', { replace: true });
    }
  }, [user?.onboardingCompleted, user?.id, navigate, onComplete]);

  // Debounced username availability check with AbortController + sequence ID
  useEffect(() => {
    if (step !== 'username') return undefined;

    if (activeCheckControllerRef.current) {
      activeCheckControllerRef.current.abort();
      activeCheckControllerRef.current = null;
    }

    const seq = ++checkSeqRef.current;
    const rawTrimmed = usernameInput.trim();

    if (!rawTrimmed) {
      setUsernameStatus('idle');
      setErrorMessage('');
      setUsernameSuggestions([]);
      setCanRetryCheck(false);
      return undefined;
    }

    const clientCheck = validateUsername(rawTrimmed);
    if (!clientCheck.valid && clientCheck.reason !== 'reserved') {
      setUsernameStatus('error');
      setErrorMessage(clientCheck.error);
      setUsernameSuggestions([]);
      setCanRetryCheck(false);
      return undefined;
    }

    let timer = null;
    const checkUsername = async () => {
      const controller = new AbortController();
      activeCheckControllerRef.current = controller;
      setUsernameStatus('checking');
      setErrorMessage('');
      setCanRetryCheck(false);

      try {
        const clean = clientCheck.normalized;
        const response = await window.fetch(
          `${API_URL}/api/user/check-username?username=${encodeURIComponent(clean)}`,
          { method: 'GET', signal: controller.signal }
        );
        let res = {};
        try {
          res = await response.json();
        } catch (_) {}

        if (controller.signal.aborted || seq !== checkSeqRef.current) return;

        if (!response.ok) {
          const code = res?.code;
          const status = response.status;
          if (code === 'ACCOUNT_NOT_FOUND' || status === 403) {
            setUsernameStatus('error');
            setErrorMessage('Account setup incomplete. Please refresh and try again.');
            setCanRetryCheck(false);
          } else if (status === 401) {
            setUsernameStatus('error');
            setErrorMessage('Session expired. Please refresh and sign in again.');
            setCanRetryCheck(false);
          } else {
            setUsernameStatus('error');
            setErrorMessage('Could not check username right now. Please retry.');
            setCanRetryCheck(true);
          }
          setUsernameSuggestions([]);
          return;
        }

        const nextSuggestions = Array.isArray(res.suggestions) ? res.suggestions.slice(0, 3) : [];
        if (res.available) {
          setUsernameStatus('available');
          setErrorMessage('');
          setUsernameSuggestions([]);
          setCanRetryCheck(false);
        } else {
          setUsernameStatus(res.reason === 'reserved' ? 'error' : 'taken');
          setErrorMessage(
            res.error ||
              (res.reason === 'reserved'
                ? 'That username is reserved. Please choose another.'
                : 'Username is already taken.')
          );
          setUsernameSuggestions(nextSuggestions);
          setCanRetryCheck(false);
        }
      } catch (err) {
        if (controller.signal.aborted || err?.name === 'AbortError' || seq !== checkSeqRef.current) {
          return;
        }
        setUsernameStatus('error');
        setErrorMessage('Network error checking username. Check your connection and retry.');
        setUsernameSuggestions([]);
        setCanRetryCheck(true);
      } finally {
        if (activeCheckControllerRef.current === controller) {
          activeCheckControllerRef.current = null;
        }
      }
    };

    timer = setTimeout(checkUsername, 400);
    return () => {
      clearTimeout(timer);
      if (activeCheckControllerRef.current) {
        activeCheckControllerRef.current.abort();
        activeCheckControllerRef.current = null;
      }
    };
  }, [usernameInput, step, checkRetryTick]);

  const goToStep = (nextStep) => {
    setStepError('');
    setStep(nextStep);
  };

  const handleBack = () => {
    if (submitLockRef.current || isSubmitting || stepIndex <= 0) return;
    goToStep(STEPS[stepIndex - 1]);
  };

  // Step 1: Submit or Keep handle
  const handleUsernameSubmit = async (e) => {
    if (e) e.preventDefault();
    const validation = validateUsername(usernameInput);
    if (!validation.valid) {
      setUsernameStatus('error');
      setErrorMessage(validation.error);
      setCanRetryCheck(false);
      return;
    }
    if (submitLockRef.current || isSubmitting || usernameStatus !== 'available') return;

    submitLockRef.current = true;
    setIsSubmitting(true);
    setStepError('');
    try {
      const res = await apiPost('/api/user/onboarding', { username: validation.normalized }, {});
      if (res?.success) {
        syncUserAndAuth(res.user);
        goToStep('profile');
      } else {
        setErrorMessage(res?.error || res?.message || 'Something went wrong. Please try again.');
        setUsernameStatus('error');
      }
    } catch (err) {
      const code = err?.response?.data?.code || err?.code;
      if (err?.response?.status === 409 || code === 'USERNAME_TAKEN') {
        setUsernameStatus('taken');
        setErrorMessage('Username is already taken.');
      } else if (code === 'RESERVED_USERNAME' || code === 'INVALID_USERNAME') {
        setUsernameStatus('error');
        setErrorMessage(err?.response?.data?.message || 'Invalid username.');
      } else {
        setErrorMessage('Something went wrong. Please try again.');
        setUsernameStatus('error');
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleKeepHandle = () => {
    if (submitLockRef.current || isSubmitting) return;
    trackEvent('onboarding_skip', { step: 'username' });
    goToStep('profile');
  };

  // Step 2: Avatar upload (uses existing /api/upload/avatar endpoint)
  const handleAvatarSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarError('');
    if (file.size > 5 * 1024 * 1024) {
      setAvatarError('Photo must be under 5MB.');
      return;
    }
    setAvatarUploading(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const res = await window.fetch(`${API_URL}/api/upload/avatar`, {
        method: 'POST',
        body: formData,
      });
      let data = {};
      try {
        data = await res.json();
      } catch (_) {}
      if (!res.ok || !data?.success || !data?.url) {
        setAvatarError(data?.error?.message || data?.error || 'Could not upload photo. You can still skip or retry.');
        return;
      }
      setAvatarUrl(`${data.url}?v=${Date.now()}`);
    } catch (_) {
      setAvatarError('Upload error. You can skip for now and add a photo later.');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleProfileSubmit = async (e) => {
    if (e) e.preventDefault();
    if (submitLockRef.current || isSubmitting || avatarUploading) return;

    const cleanName = displayName.trim().slice(0, 50);
    const cleanBio = bio.trim().slice(0, 150);
    const payload = { bio: cleanBio };
    if (cleanName) payload.name = cleanName;
    if (avatarUrl) payload.profilePic = avatarUrl;

    submitLockRef.current = true;
    setIsSubmitting(true);
    setStepError('');
    try {
      const res = await apiPost('/api/user/onboarding', payload, {});
      if (res?.success) {
        syncUserAndAuth(res.user);
        goToStep('interests');
      } else {
        setStepError(res?.error || 'Could not save profile. Please try again.');
      }
    } catch (err) {
      setStepError(err?.response?.data?.error || 'Could not save profile. Please try again.');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSkipProfile = () => {
    if (submitLockRef.current || isSubmitting) return;
    trackEvent('onboarding_skip', { step: 'profile' });
    goToStep('interests');
  };

  // Step 3: Interests (final step — optimistic completion & instant navigation)
  const toggleInterest = (id) => {
    setSelectedInterests((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const finishOnboarding = (payload, { wasSkipped = false } = {}) => {
    if (submitLockRef.current || isSubmitting) return;
    submitLockRef.current = true;
    setStepError('');

    clearDraft(user?.id);
    if (wasSkipped) {
      trackEvent('onboarding_skip', { step: 'interests' });
    }
    trackEvent('onboarding_complete', { step: 'interests' });

    const optimisticUser = {
      ...(user && typeof user === 'object' ? user : {}),
      ...(Array.isArray(payload.interests) ? { interests: payload.interests } : {}),
      onboardingCompleted: true,
    };
    syncUserAndAuth(optimisticUser);

    if (!navigationTriggeredRef.current) {
      navigationTriggeredRef.current = true;
      if (typeof onComplete === 'function') onComplete();
      navigate('/feed', { replace: true });
    }

    apiPost('/api/user/onboarding', payload, {})
      .then((res) => {
        if (res?.success && res?.user) {
          syncUserAndAuth({ ...res.user, onboardingCompleted: true });
        }
      })
      .catch(() => {})
      .finally(() => {
        submitLockRef.current = false;
      });
  };

  const handleInterestsSubmit = () => {
    finishOnboarding({ interests: selectedInterests, complete: true });
  };

  const handleSkipInterests = () => {
    finishOnboarding({ complete: true }, { wasSkipped: true });
  };

  return (
    <div
      data-testid="onboarding-flow"
      className="fixed inset-0 z-50 bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col overflow-y-auto"
    >
      {/* Top Progress Header */}
      <header className="w-full max-w-lg mx-auto px-4 pt-[max(16px,env(safe-area-inset-top))] pb-3 flex-none">
        <div className="flex items-center justify-between gap-3 mb-3">
          {stepIndex > 0 ? (
            <button
              type="button"
              onClick={handleBack}
              disabled={isSubmitting}
              aria-label="Back"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[var(--text-primary)] bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] hover:opacity-90 disabled:opacity-50"
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
          ) : (
            <div className="min-w-[44px] flex items-center">
              <span className="brand-logo-badge">
                <DrandeeLogo className="w-8 h-8" />
              </span>
            </div>
          )}

          <div className="text-center">
            <span className="text-[length:var(--text-caption)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Step {stepMeta.num} of {STEPS.length} · {stepMeta.label}
            </span>
          </div>

          <div className="min-w-[44px] flex justify-end">
            {stepIndex > 0 && (
              <span className="brand-logo-badge">
                <DrandeeLogo className="w-7 h-7" />
              </span>
            )}
          </div>
        </div>

        <div
          role="progressbar"
          aria-label="Onboarding progress"
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={stepMeta.num}
          className="w-full h-1.5 rounded-full bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] overflow-hidden"
        >
          <div
            className="h-full rounded-full bg-[var(--primary)] transition-all duration-200"
            style={{ width: `${(stepMeta.num / STEPS.length) * 100}%` }}
          />
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 pb-[max(24px,env(safe-area-inset-bottom))] flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {/* STEP 1: HANDLE */}
          {step === 'username' && (
            <motion.div
              key="username"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              className="w-full flex flex-col items-center py-4"
            >
              <span className="brand-logo-badge brand-logo-badge-lg mb-4">
                <DrandeeLogo className="w-14 h-14" />
              </span>
              <h1 className="text-[length:var(--text-h1)] sm:text-[length:var(--text-display)] font-bold tracking-[-0.02em] mb-2 text-center">
                Claim your handle
              </h1>
              <p className="text-[var(--text-secondary)] text-[length:var(--text-body)] leading-[1.6] mb-6 text-center max-w-sm">
                Discover talent, not just followers. Pick a handle people will remember your work by.
              </p>

              <form onSubmit={handleUsernameSubmit} aria-label="Choose username form" className="w-full max-w-md">
                <label htmlFor="username-input" className="sr-only">Choose a username</label>
                <div className="relative flex items-center mb-2">
                  <span className="absolute left-4 text-[var(--text-muted)] font-medium text-lg select-none">@</span>
                  <input
                    id="username-input"
                    type="text"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="yourname"
                    maxLength={20}
                    className="w-full bg-[var(--bg-elevated,var(--bg-secondary))] border-2 border-[var(--border)] focus:border-[var(--primary)] rounded-[var(--radius-md)] py-3.5 pl-10 pr-12 text-[length:var(--text-body)] text-[var(--text-primary)] font-medium outline-none transition-[border-color] duration-[150ms] placeholder-[var(--text-muted)]"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck="false"
                    disabled={isSubmitting}
                    aria-invalid={usernameStatus === 'error' || usernameStatus === 'taken'}
                    aria-describedby="username-status-msg"
                  />

                  <div className="absolute right-4 flex items-center justify-center">
                    {usernameStatus === 'checking' && (
                      <div className="w-5 h-5 border-2 border-[var(--border)] border-t-[var(--primary)] rounded-full animate-spin" />
                    )}
                    {usernameStatus === 'available' && (
                      <svg className="w-5 h-5 text-[var(--success)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                    {(usernameStatus === 'taken' || usernameStatus === 'error') && (
                      <svg className="w-5 h-5 text-[var(--error)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    )}
                  </div>
                </div>

                <div id="username-status-msg" className="min-h-[24px] px-1 mb-3 flex items-center justify-between gap-2">
                  {usernameStatus === 'error' || usernameStatus === 'taken' ? (
                    <>
                      <p role="alert" className="text-[length:var(--text-caption)] text-[var(--error)]">{errorMessage}</p>
                      {canRetryCheck && (
                        <button
                          type="button"
                          onClick={() => setCheckRetryTick((t) => t + 1)}
                          className="min-h-[44px] px-3 text-[length:var(--text-caption)] font-semibold text-[var(--primary)] underline flex-shrink-0"
                        >
                          Retry
                        </button>
                      )}
                    </>
                  ) : usernameStatus === 'available' ? (
                    <p className="text-[length:var(--text-caption)] text-[var(--success)]">Username is available!</p>
                  ) : (
                    <p className="text-[length:var(--text-caption)] text-[var(--text-muted)]">3-20 letters, numbers, or underscores</p>
                  )}
                </div>

                {/* Username Suggestions */}
                {usernameSuggestions.length > 0 && (
                  <div className="mb-5" aria-label="Available username suggestions">
                    <p className="text-[length:var(--text-caption)] text-[var(--text-muted)] mb-2">Try one of these:</p>
                    <div className="flex flex-wrap gap-2">
                      {usernameSuggestions.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => setUsernameInput(suggestion)}
                          className="min-h-[44px] px-4 py-2 rounded-full text-[13px] font-medium bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] text-[var(--text-primary)] hover:border-[var(--primary)]"
                        >
                          @{suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={usernameStatus !== 'available' || isSubmitting}
                  className="w-full py-3.5 min-h-[44px] rounded-[var(--radius-md)] font-semibold text-[length:var(--text-body)] bg-[var(--primary-btn,var(--primary))] text-white hover:bg-[var(--primary-dark)] disabled:opacity-50 disabled:cursor-not-allowed transition-[background] duration-[150ms] mb-3"
                >
                  {isSubmitting ? 'Saving...' : 'Confirm username'}
                </button>

                <button
                  type="button"
                  onClick={handleKeepHandle}
                  disabled={isSubmitting}
                  className="w-full py-3 min-h-[44px] rounded-[var(--radius-md)] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] text-[length:var(--text-body)] transition-[color] duration-[150ms]"
                >
                  {!user?.usernameSet && user?.username ? `Keep @${user.username} for now` : 'Keep this handle'}
                </button>
              </form>
            </motion.div>
          )}

          {/* STEP 2: PROFILE (NAME, BIO, AVATAR) */}
          {step === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              className="w-full flex flex-col items-center py-4"
            >
              <h1 className="text-[length:var(--text-h1)] sm:text-[length:var(--text-display)] font-bold tracking-[-0.02em] mb-2 text-center">
                Make your profile yours
              </h1>
              <p className="text-[var(--text-secondary)] text-[length:var(--text-body)] leading-[1.6] mb-6 text-center max-w-sm">
                Show the creator behind the work. Everything here can be updated later.
              </p>

              <form onSubmit={handleProfileSubmit} aria-label="Profile details form" className="w-full max-w-md space-y-4">
                <div className="flex flex-col items-center gap-3 mb-2">
                  <div className="relative">
                    <DefaultAvatar
                      size={84}
                      src={resolveMediaUrl(avatarUrl)}
                      creatorId={user?.id}
                      creatorName={displayName || user?.username}
                    />
                  </div>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    aria-label="Upload avatar file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={handleAvatarSelected}
                  />
                  <button
                    type="button"
                    disabled={avatarUploading || isSubmitting}
                    onClick={() => avatarInputRef.current?.click()}
                    className="min-h-[44px] px-4 py-2 rounded-full text-[13px] font-semibold inline-flex items-center gap-2 bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] text-[var(--text-primary)] hover:border-[var(--primary)]"
                  >
                    <Camera size={16} aria-hidden="true" />
                    {avatarUploading ? 'Uploading...' : avatarUrl ? 'Change photo' : 'Upload photo'}
                  </button>
                  {avatarError && (
                    <p role="alert" className="text-[length:var(--text-caption)] text-[var(--error)] text-center">
                      {avatarError}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="onboarding-name" className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                    Display name
                  </label>
                  <input
                    id="onboarding-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                    maxLength={50}
                    disabled={isSubmitting}
                    className="w-full bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] focus:border-[var(--primary)] rounded-[var(--radius-md)] px-4 py-3 text-[length:var(--text-body)] text-[var(--text-primary)] outline-none placeholder-[var(--text-muted)]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="onboarding-bio" className="block text-[13px] font-medium text-[var(--text-secondary)]">
                      Bio
                    </label>
                    <span className="text-[12px] text-[var(--text-muted)]">{bio.length}/150</span>
                  </div>
                  <textarea
                    id="onboarding-bio"
                    value={bio}
                    onChange={(e) => setBio(e.target.value.slice(0, 150))}
                    placeholder="What do you create or enjoy?"
                    rows={3}
                    maxLength={150}
                    disabled={isSubmitting}
                    className="w-full bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] focus:border-[var(--primary)] rounded-[var(--radius-md)] px-4 py-3 text-[length:var(--text-body)] text-[var(--text-primary)] outline-none resize-none placeholder-[var(--text-muted)]"
                  />
                </div>

                {stepError && (
                  <p role="alert" className="text-[length:var(--text-caption)] text-[var(--error)] text-center">
                    {stepError}
                  </p>
                )}

                <div className="pt-2 space-y-2">
                  <button
                    type="submit"
                    disabled={isSubmitting || avatarUploading}
                    className="w-full py-3.5 min-h-[44px] rounded-[var(--radius-md)] font-semibold text-[length:var(--text-body)] bg-[var(--primary-btn,var(--primary))] text-white hover:bg-[var(--primary-dark)] disabled:opacity-50"
                  >
                    {isSubmitting ? 'Saving...' : 'Continue'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSkipProfile}
                    disabled={isSubmitting}
                    className="w-full py-3 min-h-[44px] rounded-[var(--radius-md)] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] text-[length:var(--text-body)]"
                  >
                    Skip for now
                  </button>
                </div>
              </form>
            </motion.div>
          )}

          {/* STEP 3: INTERESTS */}
          {step === 'interests' && (
            <motion.div
              key="interests"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              className="w-full flex flex-col items-center py-4"
            >
              <h1 className="text-[length:var(--text-h1)] sm:text-[length:var(--text-display)] font-bold tracking-[-0.02em] mb-2 text-center">
                What are you into?
              </h1>
              <p className="text-[var(--text-secondary)] text-[length:var(--text-body)] leading-[1.6] mb-2 text-center max-w-sm">
                Tune your feed around original voices you care about.
              </p>
              <p className="text-[length:var(--text-caption)] text-[var(--text-muted)] mb-6 text-center">
                {selectedInterests.length >= 3
                  ? `${selectedInterests.length} selected — great mix`
                  : `${selectedInterests.length} selected — we recommend picking 3 (optional)`}
              </p>

              <div className="flex flex-wrap justify-center gap-2.5 mb-6 w-full">
                {interestsList.map((interest) => {
                  const isSelected = selectedInterests.includes(interest.id);
                  return (
                    <motion.button
                      key={interest.id}
                      type="button"
                      aria-pressed={isSelected}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => toggleInterest(interest.id)}
                      className={`min-h-[44px] flex items-center gap-2 px-4 py-2.5 rounded-full font-medium transition-all duration-[150ms] ${
                        isSelected
                          ? 'bg-[var(--primary)]/15 border border-[var(--primary)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--primary)]/50 hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span aria-hidden="true">{interest.icon}</span>
                      <span>{interest.label}</span>
                    </motion.button>
                  );
                })}
              </div>

              {stepError && (
                <p role="alert" className="text-[length:var(--text-caption)] text-[var(--error)] mb-4 text-center">
                  {stepError}
                </p>
              )}

              <div className="w-full max-w-md space-y-2">
                <button
                  type="button"
                  onClick={handleInterestsSubmit}
                  disabled={isSubmitting}
                  className="w-full py-3.5 min-h-[44px] rounded-[var(--radius-md)] font-semibold text-[length:var(--text-body)] bg-[var(--primary-btn,var(--primary))] text-white hover:bg-[var(--primary-dark)] disabled:opacity-50"
                >
                  Finish
                </button>
                <button
                  type="button"
                  onClick={handleSkipInterests}
                  disabled={isSubmitting}
                  className="w-full py-3 min-h-[44px] rounded-[var(--radius-md)] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] text-[length:var(--text-body)]"
                >
                  Skip for now
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
};

export default OnboardingFlow;
