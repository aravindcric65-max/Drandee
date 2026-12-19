import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import FollowersModal from './FollowersModal';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock('../DefaultAvatar', () => ({ creatorName, src, size }) => (
  <div
    data-testid="follower-avatar"
    data-src={src || ''}
    data-size={String(size)}
    aria-label={creatorName || 'Avatar'}
  />
));

describe('Item 9: FollowersModal full-screen Followers/Following sheet', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });

  test('renders Followers title, back arrow closes, and displays avatar, name, username, and follow state toggle', async () => {
    const onClose = jest.fn();
    const onFollowToggle = jest.fn();
    const fetchList = jest.fn().mockResolvedValue([
      { id: 10, name: 'Alice Rao', username: 'alice_r', profilePic: 'https://ik.imagekit.io/drandee/alice.jpg' },
      { id: 11, name: 'Bob Dev', username: 'bob_d', profilePic: null },
      { id: 99, name: 'Self User', username: 'self_user', profilePic: null },
    ]);

    render(
      <MemoryRouter>
        <FollowersModal
          mode="followers"
          userId={50}
          currentUserId={99}
          onClose={onClose}
          fetchList={fetchList}
          onFollowToggle={onFollowToggle}
          followingIds={[10]}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole('dialog', { name: 'Followers' })).toBeInTheDocument();

    expect(await screen.findByText('Alice Rao')).toBeInTheDocument();
    expect(screen.getByText('@alice_r')).toBeInTheDocument();
    expect(screen.getByText('Bob Dev')).toBeInTheDocument();
    expect(screen.getByText('@bob_d')).toBeInTheDocument();

    const avatars = screen.getAllByTestId('follower-avatar');
    expect(avatars[0]).toHaveAttribute('data-src', 'https://ik.imagekit.io/drandee/alice.jpg');

    const unfollowAliceBtn = screen.getByRole('button', { name: 'Unfollow Alice Rao' });
    const followBobBtn = screen.getByRole('button', { name: 'Follow Bob Dev' });
    expect(unfollowAliceBtn.style.width).toBe('44px');
    expect(unfollowAliceBtn.style.height).toBe('44px');
    // Self row must not show follow toggle
    expect(screen.queryByRole('button', { name: /Follow Self User|Unfollow Self User/i })).toBeNull();

    fireEvent.click(unfollowAliceBtn);
    expect(onFollowToggle).toHaveBeenCalledWith(10, true);

    fireEvent.click(followBobBtn);
    expect(onFollowToggle).toHaveBeenCalledWith(11, false);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('renders Following title and empty states for both modes', async () => {
    const fetchList = jest.fn().mockResolvedValue([]);

    const { rerender } = render(
      <MemoryRouter>
        <FollowersModal
          mode="following"
          userId={50}
          currentUserId={99}
          onClose={jest.fn()}
          fetchList={fetchList}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole('dialog', { name: 'Following' })).toBeInTheDocument();
    expect(await screen.findByText('Not following anyone yet.')).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <FollowersModal
          mode="followers"
          userId={50}
          currentUserId={99}
          onClose={jest.fn()}
          fetchList={fetchList}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole('dialog', { name: 'Followers' })).toBeInTheDocument();
    expect(await screen.findByText('No followers yet.')).toBeInTheDocument();
  });

  test('paginates with Load more and deduplicates overlapping users', async () => {
    const page1 = Array.from({ length: 30 }, (_, idx) => ({
      id: idx + 1,
      name: `User ${idx + 1}`,
      username: `user_${idx + 1}`,
      profilePic: null,
    }));
    const page2 = [
      { id: 30, name: 'User 30', username: 'user_30', profilePic: null },
      { id: 31, name: 'User 31', username: 'user_31', profilePic: null },
    ];

    const fetchList = jest.fn()
      .mockResolvedValueOnce(page1)
      .mockResolvedValueOnce(page2);

    render(
      <MemoryRouter>
        <FollowersModal
          mode="followers"
          userId={50}
          currentUserId={99}
          onClose={jest.fn()}
          fetchList={fetchList}
        />
      </MemoryRouter>
    );

    expect(await screen.findByText('User 1')).toBeInTheDocument();
    expect(screen.getByText('User 30')).toBeInTheDocument();
    expect(fetchList).toHaveBeenCalledWith(50, 'followers', 30, 0);

    const loadMoreBtn = screen.getByRole('button', { name: 'Load more' });
    fireEvent.click(loadMoreBtn);

    expect(await screen.findByText('User 31')).toBeInTheDocument();
    expect(fetchList).toHaveBeenCalledWith(50, 'followers', 30, 30);
    // Duplicate id 30 from page2 should not render twice
    expect(screen.getAllByText('@user_30')).toHaveLength(1);
    // page2 < 30 items hides Load more
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  test('respects private-account 403 ACCOUNT_PRIVATE and shows private message without leaking users', async () => {
    const privateErr = Object.assign(new Error('Forbidden'), {
      response: { status: 403, data: { code: 'ACCOUNT_PRIVATE', error: 'This account is private' } },
    });
    const fetchList = jest.fn().mockRejectedValue(privateErr);

    render(
      <MemoryRouter>
        <FollowersModal
          mode="followers"
          userId={77}
          currentUserId={99}
          onClose={jest.fn()}
          fetchList={fetchList}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('This account is private.')).toBeInTheDocument();
    });
    expect(screen.queryAllByTestId('follower-avatar')).toHaveLength(0);
  });
});
