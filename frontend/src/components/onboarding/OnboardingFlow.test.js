import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import OnboardingFlow from './OnboardingFlow';
import * as api from '../../api';

const mockUpdateUser = jest.fn();
const mockUpdateBackendUser = jest.fn();
const mockNavigate = jest.fn();

let mockUserState = {
  id: 22,
  username: '',
  onboardingCompleted: false,
  usernameSet: false,
};

jest.mock('../../context/UserContext', () => ({
  useUser: () => ({
    user: mockUserState,
    updateUser: mockUpdateUser,
  }),
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    updateBackendUser: mockUpdateBackendUser,
  }),
}));

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe('OnboardingFlow username availability, abort, double submit & completion sync', () => {
  let origFetch;

  beforeEach(() => {
    jest.useFakeTimers();
    origFetch = global.fetch;
    window.localStorage.clear();
    jest.clearAllMocks();
    mockUserState = {
      id: 22,
      username: '',
      onboardingCompleted: false,
      usernameSet: false,
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = origFetch;
  });

  test('aborts earlier username request and ignores stale response', async () => {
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
    act(() => {
      jest.advanceTimersByTime(450);
    });
    expect(requests.length).toBe(1);
    const firstReq = requests[0];

    fireEvent.change(input, { target: { value: 'beta_two' } });
    expect(firstReq.signal.aborted).toBe(true);

    act(() => {
      jest.advanceTimersByTime(450);
    });
    expect(requests.length).toBe(2);
    const secondReq = requests[1];

    // Second request resolves first as taken
    await act(async () => {
      secondReq.resolve({
        ok: true,
        status: 200,
        json: async () => ({ available: false }),
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Username is already taken.')).toBeInTheDocument();
    });

    // Late stale first response arrives claiming available — must be ignored
    await act(async () => {
      firstReq.resolve({
        ok: true,
        status: 200,
        json: async () => ({ available: true }),
      });
    });

    expect(screen.queryByText('Username is available!')).toBeNull();
    expect(screen.getByText('Username is already taken.')).toBeInTheDocument();
  });

  test('network error shows retry message and Retry button instead of resetting to idle', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ available: true }),
      });

    render(
      <MemoryRouter>
        <OnboardingFlow />
      </MemoryRouter>
    );

    const input = screen.getByLabelText('Choose a username');
    fireEvent.change(input, { target: { value: 'retry_user' } });

    act(() => {
      jest.advanceTimersByTime(450);
    });

    await waitFor(() => {
      expect(screen.getByText(/Network error checking username/i)).toBeInTheDocument();
    });

    const retryBtn = screen.getByRole('button', { name: 'Retry' });
    fireEvent.click(retryBtn);

    act(() => {
      jest.advanceTimersByTime(450);
    });

    await waitFor(() => {
      expect(screen.getByText('Username is available!')).toBeInTheDocument();
    });
  });

  test('empty username shows error and guards against double submit on username confirm', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ available: true }),
    });

    let resolvePost;
    const postSpy = jest.spyOn(api, 'apiPost').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        })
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

    fireEvent.change(screen.getByLabelText('Choose a username'), { target: { value: 'clean_handle' } });
    act(() => {
      jest.advanceTimersByTime(450);
    });

    await waitFor(() => {
      expect(screen.getByText('Username is available!')).toBeInTheDocument();
    });

    const submitBtn = screen.getByRole('button', { name: 'Confirm username' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    fireEvent.submit(form);

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith('/api/user/onboarding', { username: 'clean_handle' }, {});

    await act(async () => {
      resolvePost({
        success: true,
        user: { id: 22, username: 'clean_handle', usernameSet: true, onboardingCompleted: false },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('What are you into?')).toBeInTheDocument();
    });
    postSpy.mockRestore();
  });

  test('completing interests immediately updates AuthContext + localStorage so ProtectedRoute unmounts onboarding without reload', async () => {
    mockUserState = {
      id: 22,
      username: 'clean_handle',
      usernameSet: true,
      onboardingCompleted: false,
    };

    const postSpy = jest.spyOn(api, 'apiPost').mockResolvedValue({
      success: true,
      user: {
        id: 22,
        username: 'clean_handle',
        usernameSet: true,
        onboardingCompleted: true,
        interests: ['music'],
      },
    });

    // Harness mirroring ProtectedRoute reading AuthContext.backendUser updated via user_updated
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
        <OnboardingFlow />
      );
    };

    render(
      <MemoryRouter>
        <ProtectedHarness />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText('Music'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => {
      expect(screen.getByTestId('feed-unlocked')).toBeInTheDocument();
    });

    expect(mockUpdateBackendUser).toHaveBeenCalledWith(
      expect.objectContaining({ onboardingCompleted: true })
    );
    expect(JSON.parse(window.localStorage.getItem('user')).onboardingCompleted).toBe(true);
    postSpy.mockRestore();
  });
});
