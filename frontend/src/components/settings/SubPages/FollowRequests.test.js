import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import FollowRequests from './FollowRequests';
import PrivacyControls from './PrivacyControls';
import SettingsHome from '../SettingsHome';
import { SettingsContext } from '../../../context/SettingsContext';

jest.mock('../../DefaultAvatar', () => ({ creatorName }) => (
  <div data-testid="req-avatar" aria-label={creatorName || 'Avatar'} />
));

describe('FollowRequests, PrivacyControls & SettingsHome Stage 2 UI', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = origFetch;
  });

  const renderFollowRequests = (onCountChange = jest.fn()) =>
    render(
      <MemoryRouter>
        <FollowRequests onCountChange={onCountChange} />
      </MemoryRouter>
    );

  test('PrivacyControls displays updated Private account toggle description', () => {
    render(
      <SettingsContext.Provider
        value={{
          privacy: { isPrivate: false, showActivityStatus: true, allowDms: true, allowMentions: true },
          privacyLoaded: true,
          refreshSlice: jest.fn(),
          updatePrivacy: jest.fn(),
        }}
      >
        <PrivacyControls />
      </SettingsContext.Provider>
    );

    expect(screen.getByText('Private account')).toBeInTheDocument();
    expect(screen.getByText('New followers need your approval.')).toBeInTheDocument();
  });

  test('SettingsHome shows Follow requests row and pending count badge', async () => {
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/user/follow-requests')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            requests: [
              { id: 101, user: { id: 2, name: 'Alice', username: 'alice' } },
              { id: 102, user: { id: 3, name: 'Bob', username: 'bob' } },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    const onNavigate = jest.fn();
    render(
      <MemoryRouter>
        <SettingsHome onNavigate={onNavigate} />
      </MemoryRouter>
    );

    expect(screen.getByText('Follow requests')).toBeInTheDocument();
    const badge = await screen.findByTestId('settings-follow-requests-badge');
    expect(badge).toHaveTextContent('2');
  });

  test('FollowRequests approve updates optimistically and rolls back cleanly on API failure', async () => {
    let failApprove = true;
    global.fetch = jest.fn(async (url, opts = {}) => {
      if (String(url) === '/api/user/follow-requests' && !opts.method) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            requests: [
              { id: 10, user: { id: 2, name: 'Alice', username: 'alice', profilePic: null, isVerified: true } },
              { id: 11, user: { id: 3, name: 'Bob', username: 'bob', profilePic: null, isVerified: false } },
            ],
          }),
        };
      }
      if (String(url) === '/api/user/follow-requests/10/approve') {
        if (failApprove) {
          return {
            ok: false,
            status: 503,
            json: async () => ({
              success: false,
              code: 'FOLLOW_REQUESTS_UNAVAILABLE',
              error: 'Follow requests are temporarily unavailable.',
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, approved: true }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    const onCountChange = jest.fn();
    renderFollowRequests(onCountChange);

    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument();
    });
    expect(screen.getByTestId('follow-requests-count-badge')).toHaveTextContent('2');

    const approveAlice = screen.getByRole('button', { name: 'Approve Alice' });
    expect(approveAlice.className).toContain('min-h-[44px]');

    // Trigger failing approve: optimistically removed then rolled back
    fireEvent.click(approveAlice);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/temporarily unavailable/i);
    });
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByTestId('follow-requests-count-badge')).toHaveTextContent('2');

    // Retry with success
    failApprove = false;
    fireEvent.click(screen.getByRole('button', { name: 'Approve Alice' }));
    await waitFor(() => {
      expect(screen.queryByText('Alice')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('follow-requests-count-badge')).toHaveTextContent('1');
  });

  test('FollowRequests decline rolls back on 429 REQUEST_COOLDOWN and shows empty state when last item succeeds', async () => {
    let failDecline = true;
    global.fetch = jest.fn(async (url, opts = {}) => {
      if (String(url) === '/api/user/follow-requests' && !opts.method) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            requests: [
              { id: 21, user: { id: 4, name: 'Charlie', username: 'charlie', profilePic: null } },
            ],
          }),
        };
      }
      if (String(url) === '/api/user/follow-requests/21/decline') {
        if (failDecline) {
          return {
            ok: false,
            status: 429,
            json: async () => ({ success: false, code: 'REQUEST_COOLDOWN' }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, declined: true }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderFollowRequests();

    const declineBtn = await screen.findByRole('button', { name: 'Decline Charlie' });
    expect(declineBtn.className).toContain('min-h-[44px]');

    fireEvent.click(declineBtn);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Try again later');
    });
    expect(screen.getByText('Charlie')).toBeInTheDocument();

    failDecline = false;
    fireEvent.click(screen.getByRole('button', { name: 'Decline Charlie' }));
    await waitFor(() => {
      expect(screen.getByText('No pending follow requests')).toBeInTheDocument();
    });
  });

  test('FollowRequests shows 503 retry UI on initial load failure and recovers on retry', async () => {
    let attempt = 0;
    global.fetch = jest.fn(async (url) => {
      if (String(url) === '/api/user/follow-requests') {
        attempt += 1;
        if (attempt === 1) {
          return {
            ok: false,
            status: 503,
            json: async () => ({
              success: false,
              code: 'FOLLOW_REQUESTS_UNAVAILABLE',
              error: 'Follow requests are temporarily unavailable.',
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, requests: [] }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderFollowRequests();

    const alertEl = await screen.findByRole('alert');
    expect(alertEl).toHaveTextContent(/temporarily unavailable/i);

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('No pending follow requests')).toBeInTheDocument();
    });
  });
});
