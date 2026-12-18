import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import OnboardingFlow from './OnboardingFlow';
import AnalyticsConsentBanner from '../AnalyticsConsentBanner';
import * as api from '../../api';
import { trackEvent } from '../../utils/analytics';

const mockUpdateUser = jest.fn();
const mockUpdateBackendUser = jest.fn();
const mockNavigate = jest.fn();

let mockUserState = {
  id: 22,
  name: 'User',
  username: 'user_abc123',
  onboardingCompleted: false,
  usernameSet: false,
  interests: [],
};

jest.mock('../../context/UserContext', () => ({
  useUser: () => ({
    user: mockUserState,
    updateUser: mockUpdateUser,
  }),
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    backendUser: mockUserState,
    updateBackendUser: mockUpdateBackendUser,
  }),
}));

jest.mock('../../utils/analytics', () => ({
  trackEvent: jest.fn(),
  getAnalyticsConsent: jest.fn(() => null),
  setAnalyticsConsent: jest.fn(),
  isBrowserOptedOut: jest.fn(() => false),
  CONSENT_CHANGED_EVENT: 'drandee_analytics_consent_changed',
}));

jest.mock('../DefaultAvatar', () => ({ creatorName, src }) => (
  <div data-testid="onboarding-avatar" data-src={src || ''} aria-label={creatorName || 'Avatar'} />
));

jest.mock('framer-motion', () => ({
  motion: {
    div: ({ initial, animate, exit, children, ...rest }) => <div {...rest}>{children}</div>,
    button: ({ whileTap, children, ...rest }) => <button {...rest}>{children}</button>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe('OnboardingFlow 3-step overhaul, validation, draft resume & GA4', () => {
  let origFetch;

  beforeEach(() => {
    jest.useFakeTimers();
    origFetch = global.fetch;
    window.localStorage.clear();
    delete document.documentElement.dataset.onboardingActive;
    jest.clearAllMocks();
    mockUserState = {
      id: 22,
      name: 'User',
      username: 'user_abc123',
      onboardingCompleted: false,
      usernameSet: false,
      interests: [],
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = origFetch;
    window.localStorage.clear();
    delete document.documentElement.dataset.onboardingActive;
  });

  test('aborts earlier username request and ignores stale response', async () => {
    mockUserState.username = '';
    const requests = [];
    global.fetch = jest.fn((url, opts) => {
      return new Promise((resolve, reject) => {
        requests.push({ url, signal: opts.signal, resolve, reject });
      });
    });

    render(
      <MemoryRouter>
        <OnboardingFlow />
      </MemoryRouter>
    );

    const input = screen.getByLabelText('Choose a username');

    fireEvent.change(input, { target: { value: 'alpha_one' } });
    act(() => { jest.advanceTimersByTime(450); });
    expect(requests.length).toBe(1);
    const firstReq = requests[0];

    fireEvent.change(input, { target: { value: 'beta_two' } });
    expect(firstReq.signal.aborted).toBe(true);

    act(() => { jest.advanceTimersByTime(450); });
    expect(requests.length).toBe(2);
    const secondReq = requests[1];

    await act(async () => {
      secondReq.resolve({
        ok: true,
        status: 200,
        json: async () => ({ available: false, reason: 'taken', suggestions: ['beta_two_1'] }),
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Username is already taken.')).toBeInTheDocument();
    });

    // Late stale response must be ignored
    await act(async () => {
      firstReq.resolve({
        ok: true,
        status: 200,
        json: async () => ({ available: true, suggestions: [] }),
      });
    });

    expect(screen.queryByText('Username is available!')).toBeNull();
    expect(screen.getByText('Username is already taken.')).toBeInTheDocument();
  });

  test('network error shows retry message and Retry button instead of resetting to idle', async () => {
    mockUserState.username = '';
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ available: true, suggestions: [] }),
      });

    render(
      <MemoryRouter>
        <OnboardingFlow />
      </MemoryRouter>
    );

    const input = screen.getByLabelText('Choose a username');
    fireEvent.change(input, { target: { value: 'retry_user' } });
    act(() => { jest.advanceTimersByTime(450); });

    await waitFor(() => {
      expect(screen.getByText(/Network error checking username/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    act(() => { jest.advanceTimersByTime(450); });

    await waitFor(() => {
      expect(screen.getByText('Username is available!')).toBeInTheDocument();
    });
  });

  test('validates invalid chars, reserved words, renders up to 3 suggestions, and guards double submit', async () => {
    mockUserState.username = '';
    global.fetch = jest.fn(async (url) => {
      const u = new URL(String(url), 'http://localhost');
      if (u.searchParams.get('username') === 'taken_name') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            available: false,
            reason: 'taken',
            suggestions: ['taken_name_1', 'taken_name_2', 'taken_name_3', 'extra_4'],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ available: true, suggestions: [] }) };
    });

    let resolvePost;
    const postSpy = jest.spyOn(api, 'apiPost').mockImplementation(
      () => new Promise((resolve) => { resolvePost = resolve; })
    );

    render(
      <MemoryRouter>
        <OnboardingFlow />
      </MemoryRouter>
    );

    const form = screen.getByRole('form', { name: 'Choose username form' });
    fireEvent.submit(form);
    expect(screen.getByText('Please enter a username.')).toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();

    const input = screen.getByLabelText('Choose a username');
    fireEvent.change(input, { target: { value: 'bad.dot' } });
    expect(screen.getByText(/lowercase letters, numbers, or underscores/i)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'taken_name' } });
    act(() => { jest.advanceTimersByTime(450); });

    await waitFor(() => {
      expect(screen.getByText('@taken_name_1')).toBeInTheDocument();
    });
    expect(screen.queryByText('@extra_4')).toBeNull();

    // Click first suggestion -> populates input & resolves available
    fireEvent.click(screen.getByText('@taken_name_1'));
    act(() => { jest.advanceTimersByTime(450); });

    await waitFor(() => {
      expect(screen.getByText('Username is available!')).toBeInTheDocument();
    });

    const submitBtn = screen.getByRole('button', { name: 'Confirm username' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    fireEvent.submit(form);

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith('/api/user/onboarding', { username: 'taken_name_1' }, {});

    await act(async () => {
      resolvePost({
        success: true,
        user: { id: 22, name: 'User', username: 'taken_name_1', usernameSet: true, onboardingCompleted: false },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Make your profile yours')).toBeInTheDocument();
    });
    postSpy.mockRestore();
  });

  test('email user gets empty display name (not "User"), bio counter updates, avatar upload fallback never blocks Skip, and Back works', async () => {
    render(
      <MemoryRouter>
        <OnboardingFlow />
      </MemoryRouter>
    );

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    fireEvent.click(screen.getByRole('button', { name: /Keep @user_abc123/i }));

    expect(trackEvent).toHaveBeenCalledWith('onboarding_skip', { step: 'username' });
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');

    // Email user with DB name === "User" sees empty input
    const nameInput = screen.getByLabelText('Display name');
    expect(nameInput).toHaveValue('');

    const bioInput = screen.getByLabelText('Bio');
    fireEvent.change(bioInput, { target: { value: 'Filmmaker from Chennai' } });
    expect(screen.getByText('22/150')).toBeInTheDocument();

    // Failed avatar upload shows alert but Skip still proceeds
    global.fetch = jest.fn().mockRejectedValue(new Error('Upload down'));
    const fileInput = screen.getByLabelText('Upload avatar file');
    const file = new File(['abc'], 'pic.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Upload error/i);

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(trackEvent).toHaveBeenCalledWith('onboarding_skip', { step: 'profile' });
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');

    // Back button returns to Profile preserving drafted bio
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    expect(screen.getByLabelText('Bio')).toHaveValue('Filmmaker from Chennai');
  });

  test('draft persists in localStorage keyed by user.id, resumes after refresh, and Step 3 Finish completes optimistically without blocking spinner', async () => {
    mockUserState = {
      id: 22,
      name: 'Priya',
      username: 'priya_k',
      usernameSet: true,
      onboardingCompleted: false,
      interests: ['music'],
      profilePic: 'https://lh3.googleusercontent.com/photo.jpg',
    };

    let resolveFinishPost;
    const postSpy = jest.spyOn(api, 'apiPost').mockImplementation(
      (_url, body) =>
        new Promise((resolve) => {
          resolveFinishPost = () =>
            resolve({
              success: true,
              user: {
                ...mockUserState,
                ...(body.interests ? { interests: body.interests } : {}),
                onboardingCompleted: true,
              },
            });
        })
    );

    // Harness mirroring ProtectedRoute watching user_updated
    const ProtectedHarness = () => {
      const [completed, setCompleted] = useState(false);
      React.useEffect(() => {
        const onUpdated = () => {
          const stored = JSON.parse(window.localStorage.getItem('user') || '{}');
          if (stored.onboardingCompleted) setCompleted(true);
        };
        window.addEventListener('user_updated', onUpdated);
        return () => window.removeEventListener('user_updated', onUpdated);
      }, []);

      return completed ? (
        <div data-testid="feed-unlocked">Feed Unlocked</div>
      ) : (
        <MemoryRouter>
          <OnboardingFlow />
          <AnalyticsConsentBanner />
        </MemoryRouter>
      );
    };

    const { unmount } = render(<ProtectedHarness />);

    // AnalyticsConsentBanner must be hidden while OnboardingFlow is mounted
    expect(screen.queryByTestId('analytics-consent-banner')).not.toBeInTheDocument();

    // Google user starts at Profile with name + avatar pre-filled (3-step flow max=3)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '3');
    expect(screen.getByLabelText('Display name')).toHaveValue('Priya');
    expect(screen.getByTestId('onboarding-avatar')).toHaveAttribute(
      'data-src',
      'https://lh3.googleusercontent.com/photo.jpg'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(screen.getByText('What are you into?')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');

    // Pre-hydrated interest 'Music' has aria-pressed="true"
    const musicPill = screen.getByRole('button', { name: /Music/i });
    expect(musicPill).toHaveAttribute('aria-pressed', 'true');
    expect(musicPill.className).toContain('min-h-[44px]');

    // Select 2 more interests -> draft saved at step 'interests'
    fireEvent.click(screen.getByRole('button', { name: /Technology/i }));
    fireEvent.click(screen.getByRole('button', { name: /Travel/i }));

    // Draft is saved at step 'interests' — simulate browser refresh (unmount + remount)
    const draftRaw = window.localStorage.getItem('drandee_onboarding_draft_22');
    expect(JSON.parse(draftRaw).step).toBe('interests');
    expect(JSON.parse(draftRaw).selectedInterests).toEqual(['music', 'technology', 'travel']);
    unmount();

    render(<ProtectedHarness />);
    expect(await screen.findByText('What are you into?')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '3');
    expect(screen.queryByText('Voices worth respecting')).toBeNull();

    // Finish completes immediately (optimistic navigation BEFORE backend resolves!)
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));

    expect(postSpy).toHaveBeenCalledWith(
      '/api/user/onboarding',
      { interests: ['music', 'technology', 'travel'], complete: true },
      {}
    );
    expect(screen.getByTestId('feed-unlocked')).toBeInTheDocument();
    expect(mockNavigate).toHaveBeenCalledWith('/feed', { replace: true });
    expect(window.localStorage.getItem('drandee_onboarding_draft_22')).toBeNull();
    expect(trackEvent).toHaveBeenCalledWith('onboarding_complete', { step: 'interests' });

    await act(async () => {
      resolveFinishPost();
    });
    postSpy.mockRestore();
  });

  test('StrictMode emits onboarding_step_view only once and Skip on Step 3 completes optimistically without blocking on backend', async () => {
    mockUserState = {
      id: 22,
      name: 'Sam',
      username: 'sam_ok',
      usernameSet: true,
      onboardingCompleted: false,
      interests: [],
    };
    // Also verify stale 'creators' draft resumes cleanly onto Step 3 ('interests')
    window.localStorage.setItem(
      'drandee_onboarding_draft_22',
      JSON.stringify({ step: 'creators', selectedInterests: [] })
    );

    const postSpy = jest.spyOn(api, 'apiPost').mockRejectedValue(new Error('503 Unavailable'));

    render(
      <React.StrictMode>
        <MemoryRouter>
          <OnboardingFlow />
        </MemoryRouter>
      </React.StrictMode>
    );

    expect(screen.getByText('What are you into?')).toBeInTheDocument();
    const stepViews = trackEvent.mock.calls.filter(([ev]) => ev === 'onboarding_step_view');
    expect(stepViews.length).toBe(1);
    expect(stepViews[0][1]).toEqual({ step: 'interests' });

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(postSpy).toHaveBeenCalledWith('/api/user/onboarding', { complete: true }, {});
    expect(trackEvent).toHaveBeenCalledWith('onboarding_skip', { step: 'interests' });
    expect(trackEvent).toHaveBeenCalledWith('onboarding_complete', { step: 'interests' });
    expect(mockNavigate).toHaveBeenCalledWith('/feed', { replace: true });
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
    });
    postSpy.mockRestore();
  });

  test('legacy 21-char handle can be kept without sending username and onboarding completes in 3 steps', async () => {
    mockUserState = {
      id: 17,
      name: 'User',
      username: 'businessapp858_oaihyp',
      usernameSet: false,
      onboardingCompleted: false,
      interests: [],
    };
    window.localStorage.setItem('user', JSON.stringify(mockUserState));

    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ available: true, reason: 'current', suggestions: [] }),
    }));

    const postSpy = jest.spyOn(api, 'apiPost').mockImplementation(async (_url, body) => ({
      success: true,
      user: {
        ...mockUserState,
        ...(body.complete ? { onboardingCompleted: true } : {}),
      },
    }));

    render(
      <MemoryRouter>
        <OnboardingFlow />
      </MemoryRouter>
    );

    const keepBtn = screen.getByRole('button', { name: /Keep @businessapp858_oaihyp for now/i });
    fireEvent.click(keepBtn);

    expect(trackEvent).toHaveBeenCalledWith('onboarding_skip', { step: 'username' });
    expect(postSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));

    expect(trackEvent).toHaveBeenCalledWith('onboarding_complete', { step: 'interests' });
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith('/api/user/onboarding', { complete: true }, {});
    expect(mockUpdateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 17,
        username: 'businessapp858_oaihyp',
        onboardingCompleted: true,
      })
    );
    expect(mockUpdateBackendUser).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 17,
        username: 'businessapp858_oaihyp',
        onboardingCompleted: true,
      })
    );
    const savedUser = JSON.parse(window.localStorage.getItem('user') || '{}');
    expect(savedUser.username).toBe('businessapp858_oaihyp');
    expect(savedUser.onboardingCompleted).toBe(true);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/feed', { replace: true });
    });
    postSpy.mockRestore();
  });
});
