import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FeedCreatorHeader } from './FeedCreatorHeader';
import { UserContext, UserProvider } from '../../context/UserContext';

jest.mock('../../firebase/config', () => ({
  auth: { currentUser: null },
}));

describe('FeedCreatorHeader Follow tap target, colours, hydration & state', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders >=44px Follow tap target with compact 28px visual pill and approved brand colours', () => {
    const followUser = jest.fn().mockResolvedValue({ success: true, following: true });
    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] }, followUser, unfollowUser: jest.fn() }}>
          <FeedCreatorHeader
            post={{
              id: 901,
              creator: { id: 77, displayName: 'Ananya Rao', username: 'ananya_art', avatar: null },
              createdAt: '2026-12-24T10:00:00Z',
            }}
          />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const btn = screen.getByRole('button', { name: /Follow Ananya Rao/i });
    expect(btn).toHaveClass('min-h-[44px]', 'min-w-[44px]', '-my-2', 'py-2', 'flex-shrink-0');
    const profileTrigger = screen.getByRole('button', { name: /View profile of Ananya Rao/i });
    expect(profileTrigger).toHaveClass('min-w-0', 'focus-visible:ring-2', 'focus-visible:ring-[#FF073A]/60');
    const pill = screen.getByText('Follow');
    expect(pill).toHaveClass('min-h-[28px]', 'px-3', 'py-1', 'bg-[#FF073A]', 'text-white', 'group-hover/follow:bg-[#991B1B]');
    expect(pill.className).not.toMatch(/7F77DD|AFA9EC|9370DB|7B68EE|4940B0|primary-dark|primary-light|--secondary/i);
  });

  it('prefers post.is_following and string-normalized user.following ids for Following state', () => {
    const { rerender } = render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] }, followUser: jest.fn(), unfollowUser: jest.fn() }}>
          <FeedCreatorHeader
            post={{
              id: 901,
              is_following: true,
              creator: { id: 77, displayName: 'Ananya Rao', username: 'ananya_art', avatar: null },
              createdAt: '2026-12-24T10:00:00Z',
            }}
          />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const pill = screen.getByText('Following');
    expect(pill).toHaveClass('bg-[#1C1C22]', 'text-[#9CA3AF]', 'group-hover/follow:bg-[#121215]');
    expect(pill.className).not.toMatch(/7F77DD|AFA9EC|9370DB|7B68EE|4940B0|primary-dark|primary-light|--secondary/i);

    rerender(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: ['77'] }, followUser: jest.fn(), unfollowUser: jest.fn() }}>
          <FeedCreatorHeader
            post={{
              id: 902,
              creator: { id: 77, displayName: 'Ananya Rao', username: 'ananya_art', avatar: null },
              createdAt: '2026-12-24T10:00:00Z',
            }}
          />
        </UserContext.Provider>
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: /Unfollow Ananya Rao/i })).toHaveTextContent('Following');
  });

  it('toggles Follow -> Following -> Follow and reverts with alert on API failure or requestPending', async () => {
    const followUser = jest.fn()
      .mockResolvedValueOnce({ success: true, following: true })
      .mockResolvedValueOnce({ success: false, error: 'Follow failed' })
      .mockResolvedValueOnce({ success: true, requestPending: true });
    const unfollowUser = jest.fn().mockResolvedValueOnce({ success: true, following: false });

    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] }, followUser, unfollowUser }}>
          <FeedCreatorHeader
            post={{
              id: 901,
              creator: { id: 77, displayName: 'Ananya Rao', username: 'ananya_art', avatar: null },
              createdAt: '2026-12-24T10:00:00Z',
            }}
          />
        </UserContext.Provider>
      </MemoryRouter>
    );

    // 1. Follow succeeds -> flips to Following
    fireEvent.click(screen.getByRole('button', { name: /Follow Ananya Rao/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Unfollow Ananya Rao/i })).toHaveTextContent('Following');
    });
    expect(followUser).toHaveBeenCalledWith(77);

    // 2. Unfollow succeeds -> flips to Follow
    fireEvent.click(screen.getByRole('button', { name: /Unfollow Ananya Rao/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Follow Ananya Rao/i })).toHaveTextContent('Follow');
    });
    expect(unfollowUser).toHaveBeenCalledWith(77);

    // 3. Follow fails -> reverts to Follow and renders alert
    fireEvent.click(screen.getByRole('button', { name: /Follow Ananya Rao/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Follow failed');
    });
    expect(screen.getByRole('button', { name: /Follow Ananya Rao/i })).toHaveTextContent('Follow');

    // 4. Private account requestPending -> reverts Following optimism and renders alert
    fireEvent.click(screen.getByRole('button', { name: /Follow Ananya Rao/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Follow request pending');
    });
    expect(screen.getByRole('button', { name: /Follow Ananya Rao/i })).toHaveTextContent('Follow');
  });

  it('hydrates following ids from GET /api/user/:id/following and rolls back unfollow on DELETE failure', async () => {
    window.localStorage.setItem('user', JSON.stringify({ id: 1, email: 'me@example.invalid', following: [] }));
    const fetchMock = jest.fn(async (url, opts = {}) => {
      if (url === '/api/user/1/following') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, following: [{ id: 77, username: 'ananya_art' }] }),
        };
      }
      if (url === '/api/user/follow/77' && opts.method === 'DELETE') {
        return {
          ok: false,
          status: 500,
          json: async () => ({ success: false, error: 'Server error' }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });
    global.fetch = fetchMock;

    render(
      <MemoryRouter>
        <UserProvider>
          <FeedCreatorHeader
            post={{
              id: 901,
              creator: { id: 77, displayName: 'Ananya Rao', username: 'ananya_art', avatar: null },
              createdAt: '2026-12-24T10:00:00Z',
            }}
          />
        </UserProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Unfollow Ananya Rao/i })).toHaveTextContent('Following');
    });
    expect(JSON.parse(window.localStorage.getItem('user')).following).toEqual(['77']);

    // Click Following -> DELETE fails -> rolls back to Following & shows alert
    fireEvent.click(screen.getByRole('button', { name: /Unfollow Ananya Rao/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Server error');
    });
    expect(screen.getByRole('button', { name: /Unfollow Ananya Rao/i })).toHaveTextContent('Following');
    expect(JSON.parse(window.localStorage.getItem('user')).following).toEqual(['77']);
  });
});
