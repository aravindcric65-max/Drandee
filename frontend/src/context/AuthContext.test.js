import React, { useEffect } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import Login from '../pages/Login';
import * as analytics from '../utils/analytics';

let mockAuthCallback = null;
const mockCreateUser = jest.fn();
const mockSignInEmail = jest.fn();
const mockSignInPopup = jest.fn();

jest.mock('../firebase/config', () => ({
  auth: {},
  googleProvider: {},
}));

jest.mock('firebase/auth', () => ({
  onAuthStateChanged: jest.fn((_auth, cb) => {
    mockAuthCallback = cb;
    cb(null);
    return () => {
      mockAuthCallback = null;
    };
  }),
  signInWithPopup: (...args) => mockSignInPopup(...args),
  signInWithRedirect: jest.fn(),
  getRedirectResult: jest.fn(() => Promise.resolve(null)),
  getAdditionalUserInfo: jest.fn(() => ({ isNewUser: false })),
  signOut: jest.fn(() => Promise.resolve()),
  createUserWithEmailAndPassword: (...args) => mockCreateUser(...args),
  signInWithEmailAndPassword: (...args) => mockSignInEmail(...args),
}));

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock('../utils/analytics', () => ({
  trackEvent: jest.fn(),
}));

describe('AuthContext double sync & onboarding completion sync', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
    window.localStorage.clear();
    jest.clearAllMocks();
    mockAuthCallback = null;
  });

  afterEach(() => {
    global.fetch = origFetch;
  });

  test('concurrent syncWithBackend calls reuse the same in-flight promise and never return null on success', async () => {
    let resolveFetch;
    global.fetch = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    let authApi = null;
    const Probe = () => {
      authApi = useAuth();
      return <div data-testid="status">{authApi.backendSyncStatus}</div>;
    };

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    const fbUser = { uid: 'uid-race-1', email: 'race@example.com', displayName: 'Race', photoURL: null };
    let p1;
    let p2;

    act(() => {
      p1 = authApi.syncWithBackend(fbUser);
      p2 = authApi.syncWithBackend(fbUser);
    });

    expect(p1).toBe(p2);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFetch({
        ok: true,
        json: async () => ({
          success: true,
          user: { id: 10, username: 'raceuser', onboardingCompleted: false, usernameSet: true },
        }),
      });
    });

    const [u1, u2] = await Promise.all([p1, p2]);
    expect(u1).toEqual(expect.objectContaining({ id: 10, username: 'raceuser' }));
    expect(u2).toEqual(u1);
    expect(screen.getByTestId('status').textContent).toBe('ready');
  });

  test('Login awaits shared in-flight sync when onAuthStateChanged fires concurrently and emits login once', async () => {
    let resolveBackend;
    global.fetch = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveBackend = resolve;
        })
    );

    const fbUser = { uid: 'uid-login-1', email: 'user@example.com', displayName: 'Test User', photoURL: null };
    mockSignInEmail.mockImplementation(async () => {
      // Simulate Firebase firing onAuthStateChanged right before signInWithEmailAndPassword resolves
      if (mockAuthCallback) {
        mockAuthCallback(fbUser);
      }
      return { user: fbUser };
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Login />
        </AuthProvider>
      </MemoryRouter>
    );

    const loginBtn = screen.getByRole('button', { name: 'Log in' });
    await waitFor(() => {
      expect(loginBtn).not.toBeDisabled();
    });

    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'user@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    fireEvent.click(loginBtn);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      resolveBackend({
        ok: true,
        json: async () => ({
          success: true,
          user: { id: 11, username: 'testuser', onboardingCompleted: true, usernameSet: true },
        }),
      });
    });

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/feed', { replace: true });
    });

    expect(screen.queryByText(/Server sync failed/i)).toBeNull();
    expect(analytics.trackEvent).toHaveBeenCalledTimes(1);
    expect(analytics.trackEvent).toHaveBeenCalledWith('login', { method: 'email' });
  });

  test('user_updated event immediately updates AuthContext.backendUser.onboardingCompleted without reload', async () => {
    window.localStorage.setItem(
      'user',
      JSON.stringify({ id: 5, username: 'fresh_user', onboardingCompleted: false, usernameSet: false })
    );

    let captured = null;
    const GateSpy = () => {
      const ctx = useAuth();
      useEffect(() => {
        captured = ctx;
      });
      return <div data-testid="onboarded">{String(Boolean(ctx.backendUser?.onboardingCompleted))}</div>;
    };

    render(
      <AuthProvider>
        <GateSpy />
      </AuthProvider>
    );

    expect(screen.getByTestId('onboarded').textContent).toBe('false');

    act(() => {
      window.localStorage.setItem(
        'user',
        JSON.stringify({ id: 5, username: 'fresh_user', onboardingCompleted: true, usernameSet: true })
      );
      window.dispatchEvent(new Event('user_updated'));
    });

    expect(screen.getByTestId('onboarded').textContent).toBe('true');
    expect(captured.backendUser.onboardingCompleted).toBe(true);
    expect(captured.backendUser.usernameSet).toBe(true);
  });
});
