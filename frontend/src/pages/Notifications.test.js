import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Notifications from './Notifications';
import { UserContext } from '../context/UserContext';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock('framer-motion', () => ({
  motion: {
    button: ({ whileTap, children, ...rest }) => <button {...rest}>{children}</button>,
  },
}));

jest.mock('../components/DefaultAvatar', () => ({ creatorName, src }) => (
  <div data-testid="notif-avatar" data-src={src || ''} aria-label={creatorName || 'Avatar'} />
));

describe('Notifications follow_request, follow, and follow_request_accepted UX', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = origFetch;
  });

  function renderNotifications({ notifications = [], followUser = jest.fn(), unfollowUser = jest.fn(), user = { id: 10, following: [], followers: [] } } = {}) {
    return render(
      <MemoryRouter>
        <UserContext.Provider
          value={{
            notifications,
            markRead: jest.fn(),
            markAllRead: jest.fn(),
            followUser,
            unfollowUser,
            user,
            posts: [],
          }}
        >
          <Notifications />
        </UserContext.Provider>
      </MemoryRouter>
    );
  }

  test('follow_request renders Accept & Decline (never plain Follow), transitions to Accepted state, and passes actor_id as targetUserId', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, approved: true, requesterId: 42 }),
    });

    renderNotifications({
      notifications: [
        {
          id: 101,
          type: 'follow_request',
          actorId: 42,
          actorName: 'Asha',
          actorUsername: 'asha_creator',
          actorAvatar: '',
          read: false,
          createdAt: new Date().toISOString(),
        },
      ],
    });

    expect(screen.queryByRole('button', { name: 'Follow' })).toBeNull();
    const acceptBtn = screen.getByRole('button', { name: /Accept follow request from asha_creator/i });
    const declineBtn = screen.getByRole('button', { name: /Decline follow request from asha_creator/i });
    expect(acceptBtn).toHaveAttribute('aria-pressed', 'false');
    expect(declineBtn).toBeInTheDocument();

    fireEvent.click(acceptBtn);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/user/follow-requests/42/approve',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ targetUserId: 42 }),
        })
      );
    });

    const acceptedBtn = await screen.findByRole('button', { name: /Accepted asha_creator/i });
    expect(acceptedBtn).toHaveAttribute('aria-pressed', 'true');
    expect(acceptedBtn).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Decline follow request/i })).toBeNull();
  });

  test('follow_request Approve failure rolls back cleanly and displays error alert', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ success: false, error: 'Approval failed on server' }),
    });

    renderNotifications({
      notifications: [
        {
          id: 102,
          type: 'follow_request',
          actorId: 77,
          actorName: 'Vikram',
          actorUsername: 'vikram_k',
          read: false,
          createdAt: new Date().toISOString(),
        },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: /Accept follow request from vikram_k/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Approval failed on server');
    // Rolled back to pending Accept + Decline buttons
    expect(screen.getByRole('button', { name: /Accept follow request from vikram_k/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /Decline follow request from vikram_k/i })).toBeInTheDocument();
  });

  test('follow renders Follow back toggle with actorId and follow_request_accepted navigates to actor profile', async () => {
    const followUser = jest.fn().mockResolvedValue({ following: true });
    renderNotifications({
      followUser,
      notifications: [
        {
          id: 201,
          type: 'follow',
          actorId: 55,
          actorName: 'Meera',
          actorUsername: 'meera_art',
          read: false,
          createdAt: new Date().toISOString(),
        },
        {
          id: 202,
          type: 'follow_request_accepted',
          actorId: 88,
          actorName: 'Priya',
          actorUsername: 'priya_priv',
          message: 'accepted your follow request',
          read: false,
          createdAt: new Date().toISOString(),
        },
      ],
    });

    const followBackBtn = screen.getByRole('button', { name: /Follow back meera_art/i });
    expect(followBackBtn).toHaveTextContent('Follow back');
    fireEvent.click(followBackBtn);

    await waitFor(() => {
      expect(followUser).toHaveBeenCalledWith(55);
    });
    expect(await screen.findByRole('button', { name: /Unfollow meera_art/i })).toHaveTextContent('Following');

    const acceptedRow = screen.getByRole('button', { name: /priya_priv accepted your follow request/i });
    fireEvent.click(acceptedRow);
    expect(mockNavigate).toHaveBeenCalledWith('/profile/88');
  });

  test('renders clear empty guidance when there are no notifications', () => {
    renderNotifications({ notifications: [] });
    expect(screen.getByText('No notifications yet')).toBeInTheDocument();
    expect(
      screen.getByText(/When someone respects, follows, or comments, you'll see it here\./i)
    ).toBeInTheDocument();
  });
});
