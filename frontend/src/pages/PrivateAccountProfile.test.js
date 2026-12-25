import React, { useContext } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Profile from './Profile';
import { UserContext, UserProvider } from '../context/UserContext';
import { trackEvent } from '../utils/analytics';

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'uid-stranger' },
    backendUser: {
      id: 2,
      name: 'Stranger',
      username: 'stranger',
      onboardingCompleted: true,
      usernameSet: true,
    },
  }),
}));

jest.mock('../components/LinkInBio', () => () => <div data-testid="link-in-bio">LinkInBio</div>);
jest.mock('../components/DefaultAvatar', () => ({ creatorName, src }) => (
  <div data-testid="avatar" data-src={src || ''} aria-label={creatorName || 'Avatar'} />
));
jest.mock('../components/brand/DrandeeLogo', () => () => null);
jest.mock('../components/brand/DrandeeWordmark', () => () => null);
jest.mock('../components/common/NicheStrengthBadge', () => () => null);
jest.mock('../utils/analytics', () => ({ trackEvent: jest.fn() }));
jest.mock('../utils/seoHead', () => ({ applySeoHead: jest.fn() }));
jest.mock('qrcode.react', () => ({ QRCodeSVG: () => null }));
jest.mock('framer-motion', () => ({
  motion: {
    button: ({ whileTap, children, ...rest }) => <button {...rest}>{children}</button>,
  },
}));

describe('Stage 2 Private Account Profile UI & GA4 Guard', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
    trackEvent.mockClear();
    window.localStorage.setItem(
      'user',
      JSON.stringify({
        id: 2,
        name: 'Stranger',
        username: 'stranger',
        onboardingCompleted: true,
        usernameSet: true,
      })
    );
  });

  afterEach(() => {
    global.fetch = origFetch;
    window.localStorage.clear();
  });

  const renderVisitorProfile = (path = '/u/secret_creator') =>
    render(
      <UserContext.Provider
        value={{
          user: { id: 2, name: 'Stranger', username: 'stranger', following: [] },
          posts: [],
          followUser: jest.fn(),
          unfollowUser: jest.fn(),
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/u/:username" element={<Profile />} />
            <Route path="/profile" element={<Profile />} />
          </Routes>
        </MemoryRouter>
      </UserContext.Provider>
    );

  test('renders protected shell without crashing when featuredPosts/starFriends/totalRespects are absent, hides posts/tabs/lists, and disables count clicks', async () => {
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/user/username/secret_creator')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            user: {
              id: 99,
              name: 'Private Creator',
              username: 'secret_creator',
              profilePic: 'https://ik.imagekit.io/drandee/secret-avatar.jpg',
              bio: 'Secret creator bio',
              followersCount: 12,
              followingCount: 4,
              isProtected: true,
              isFollowing: false,
              requestPending: false,
              // featuredPosts, starFriends, totalRespects intentionally omitted
            },
          }),
        };
      }
      if (String(url).includes('/api/user/99/is-following')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, isFollowing: false, requestPending: false }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderVisitorProfile('/u/secret_creator');

    await waitFor(() => {
      expect(screen.getByText('Private Creator')).toBeInTheDocument();
    });

    expect(screen.getAllByText('@secret_creator').length).toBeGreaterThan(0);
    expect(screen.getByText('Secret creator bio')).toBeInTheDocument();
    expect(screen.getByTestId('avatar')).toHaveAttribute(
      'data-src',
      'https://ik.imagekit.io/drandee/secret-avatar.jpg'
    );
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('This account is private')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Follow' })).toBeInTheDocument();

    // Posts, tabs, featured content, link-in-bio, respects are NOT rendered
    expect(screen.queryByText('Images')).not.toBeInTheDocument();
    expect(screen.queryByText('Reels')).not.toBeInTheDocument();
    expect(screen.queryByText('Featured')).not.toBeInTheDocument();
    expect(screen.queryByText('Respects')).not.toBeInTheDocument();
    expect(screen.queryByTestId('link-in-bio')).not.toBeInTheDocument();

    // Tapping counts must do nothing and must NOT request followers/following lists
    fireEvent.click(screen.getByText('12'));
    fireEvent.click(screen.getByText('4'));
    expect(screen.queryByText('Loading followers...')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading following...')).not.toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/(followers|following)/), expect.anything());
  });

  test('follow button state machine: Follow -> Requested -> cancels via DELETE -> Follow without firing GA4 follow_creator', async () => {
    global.fetch = jest.fn(async (url, opts = {}) => {
      if (String(url).includes('/api/user/username/secret_creator')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            user: {
              id: 99,
              name: 'Private Creator',
              username: 'secret_creator',
              bio: 'Bio',
              followersCount: 1,
              followingCount: 0,
              isProtected: true,
              isFollowing: false,
              requestPending: false,
            },
          }),
        };
      }
      if (String(url).includes('/api/user/99/is-following')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, isFollowing: false, requestPending: false }),
        };
      }
      if (String(url) === '/api/user/follow/99' && opts.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            following: false,
            requestPending: true,
            followersCount: 1,
          }),
        };
      }
      if (String(url) === '/api/user/follow/99' && opts.method === 'DELETE') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            following: false,
            requestPending: false,
            cancelledRequest: true,
            followersCount: 1,
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderVisitorProfile('/u/secret_creator');

    const followBtn = await screen.findByRole('button', { name: 'Follow' });
    expect(followBtn).toHaveTextContent('Follow');
    fireEvent.click(followBtn);

    const requestedBtn = await screen.findByRole('button', { name: 'Cancel follow request' });
    expect(requestedBtn).toHaveTextContent('Requested');
    expect(requestedBtn).toHaveAttribute('aria-pressed', 'true');
    // GA4: requestPending must NOT emit follow_creator
    expect(trackEvent).not.toHaveBeenCalledWith('follow_creator', expect.anything());

    fireEvent.click(requestedBtn);

    const followAgainBtn = await screen.findByRole('button', { name: 'Follow' });
    expect(followAgainBtn).toHaveTextContent('Follow');
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/user/follow/99',
      expect.objectContaining({ method: 'DELETE' })
    );
    expect(trackEvent).not.toHaveBeenCalled();
  });

  test('public profile follow fires GA4 follow_creator when following === true and transitions to Following', async () => {
    global.fetch = jest.fn(async (url, opts = {}) => {
      if (String(url).includes('/api/user/username/public_creator')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            user: {
              id: 77,
              name: 'Public Creator',
              username: 'public_creator',
              bio: 'Open bio',
              followersCount: 5,
              followingCount: 2,
              isProtected: false,
              isFollowing: false,
              requestPending: false,
            },
          }),
        };
      }
      if (String(url).includes('/api/posts/user/77')) {
        return { ok: true, status: 200, json: async () => ({ success: true, posts: [] }) };
      }
      if (String(url).includes('/api/user/77/is-following')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, isFollowing: false, requestPending: false }),
        };
      }
      if (String(url) === '/api/user/follow/77' && opts.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            following: true,
            requestPending: false,
            followersCount: 6,
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderVisitorProfile('/u/public_creator');

    const followBtn = await screen.findByRole('button', { name: 'Follow' });
    fireEvent.click(followBtn);

    const followingBtn = await screen.findByRole('button', { name: 'Unfollow' });
    expect(followingBtn).toHaveTextContent('Following');
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('follow_creator', { surface: 'profile' });
  });

  test('handles 503 FOLLOW_REQUESTS_UNAVAILABLE, 429 REQUEST_COOLDOWN, and 403 ACCOUNT_PRIVATE without showing Following', async () => {
    let mode = '503';
    global.fetch = jest.fn(async (url, opts = {}) => {
      if (String(url).includes('/api/user/username/secret_creator')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            user: {
              id: 99,
              name: 'Private Creator',
              username: 'secret_creator',
              bio: 'Bio',
              followersCount: 1,
              followingCount: 0,
              isProtected: true,
              isFollowing: false,
              requestPending: false,
            },
          }),
        };
      }
      if (String(url).includes('/api/user/99/is-following')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, isFollowing: false, requestPending: false }),
        };
      }
      if (String(url) === '/api/user/follow/99' && opts.method === 'POST') {
        if (mode === '503') {
          return {
            ok: false,
            status: 503,
            json: async () => ({
              success: false,
              following: false,
              requestPending: false,
              code: 'FOLLOW_REQUESTS_UNAVAILABLE',
              error: 'Follow requests are temporarily unavailable.',
            }),
          };
        }
        if (mode === '429') {
          return {
            ok: false,
            status: 429,
            json: async () => ({
              success: false,
              following: false,
              requestPending: false,
              code: 'REQUEST_COOLDOWN',
              error: 'You cannot send another follow request for 7 days after a decline.',
            }),
          };
        }
        return {
          ok: false,
          status: 403,
          json: async () => ({
            success: false,
            code: 'ACCOUNT_PRIVATE',
            error: 'This account is private.',
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderVisitorProfile('/u/secret_creator');

    const followBtn = await screen.findByRole('button', { name: 'Follow' });
    fireEvent.click(followBtn);

    const alert503 = await screen.findByRole('alert');
    expect(alert503).toHaveTextContent(/temporarily unavailable/i);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Follow' })).toHaveTextContent('Follow');
    expect(screen.queryByRole('button', { name: 'Unfollow' })).not.toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalled();

    // 429 REQUEST_COOLDOWN shows "Try again later"
    mode = '429';
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Try again later');
    });
    expect(screen.getByRole('button', { name: 'Follow' })).toHaveTextContent('Follow');
    expect(screen.queryByRole('button', { name: 'Unfollow' })).not.toBeInTheDocument();

    // 403 ACCOUNT_PRIVATE
    mode = '403';
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('This account is private.');
    });
    expect(screen.getByRole('button', { name: 'Follow' })).toHaveTextContent('Follow');
    expect(screen.queryByRole('button', { name: 'Unfollow' })).not.toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  test('UserContext.followUser does NOT fire GA4 follow_creator when requestPending === true', async () => {
    function Consumer() {
      const { user, followUser } = useContext(UserContext);
      return (
        <div>
          <span data-testid="ctx-following">{JSON.stringify(user?.following || [])}</span>
          <button type="button" onClick={() => followUser(99)}>Follow99</button>
          <button type="button" onClick={() => followUser(77)}>Follow77</button>
        </div>
      );
    }

    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/user/follow/99')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, following: false, requestPending: true }),
        };
      }
      if (String(url).includes('/api/user/follow/77')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, following: true, requestPending: false }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true, posts: [] }) };
    });

    render(
      <UserProvider>
        <Consumer />
      </UserProvider>
    );

    fireEvent.click(screen.getByText('Follow99'));
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('/api/user/follow/99', { method: 'POST' });
    });
    await waitFor(() => {
      expect(screen.getByTestId('ctx-following')).toHaveTextContent('[]');
    });
    expect(trackEvent).not.toHaveBeenCalledWith('follow_creator', expect.anything());

    fireEvent.click(screen.getByText('Follow77'));
    await waitFor(() => {
      expect(trackEvent).toHaveBeenCalledWith('follow_creator', { surface: 'profile' });
    });
    expect(screen.getByTestId('ctx-following')).toHaveTextContent('[77]');
  });

  test('owner can remove a follower via DELETE /api/user/followers/:id after confirmation', async () => {
    window.localStorage.setItem(
      'user',
      JSON.stringify({
        id: 2,
        name: 'Owner',
        username: 'stranger',
        followersCount: 1,
        followingCount: 0,
        onboardingCompleted: true,
        usernameSet: true,
      })
    );

    global.fetch = jest.fn(async (url, opts = {}) => {
      if (String(url).includes('/api/posts/user/2')) {
        return { ok: true, status: 200, json: async () => ({ success: true, posts: [] }) };
      }
      if (String(url).includes('/api/user/2/followers')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            followers: [{ id: 55, name: 'Bob', username: 'follower_bob', profilePic: null }],
          }),
        };
      }
      if (String(url) === '/api/user/followers/55' && opts.method === 'DELETE') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, removed: true, followerId: 55, followersCount: 0 }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    render(
      <UserContext.Provider
        value={{
          user: { id: 2, name: 'Owner', username: 'stranger', followersCount: 1, followingCount: 0, following: [] },
          posts: [],
          followUser: jest.fn(),
          unfollowUser: jest.fn(),
        }}
      >
        <MemoryRouter initialEntries={['/profile']}>
          <Routes>
            <Route path="/profile" element={<Profile />} />
          </Routes>
        </MemoryRouter>
      </UserContext.Provider>
    );

    const followersStat = screen.getByRole('button', { name: /Followers/i });
    fireEvent.click(followersStat);

    const removeBtn = await screen.findByRole('button', { name: 'Remove Bob' });
    fireEvent.click(removeBtn);

    const confirmDialog = await screen.findByRole('dialog', { name: 'Confirm remove follower' });
    expect(confirmDialog).toHaveTextContent('Remove @follower_bob?');

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/user/followers/55',
        expect.objectContaining({ method: 'DELETE' })
      );
    });
    await waitFor(() => {
      expect(screen.queryByText('@follower_bob')).not.toBeInTheDocument();
    });
  });

  test('own profile with 0 posts renders "Create your first post" action pointing to /upload', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, posts: [], users: [] }),
    }));

    render(
      <UserContext.Provider
        value={{
          user: { id: 2, name: 'Owner', username: 'stranger', followersCount: 0, followingCount: 0, following: [] },
          posts: [],
          followUser: jest.fn(),
          unfollowUser: jest.fn(),
        }}
      >
        <MemoryRouter initialEntries={['/profile']}>
          <Routes>
            <Route path="/profile" element={<Profile />} />
            <Route path="/upload" element={<div data-testid="upload-route">Upload Page</div>} />
          </Routes>
        </MemoryRouter>
      </UserContext.Provider>
    );

    const createBtn = await screen.findByRole('button', { name: 'Create your first post' });
    expect(createBtn).toBeInTheDocument();
    fireEvent.click(createBtn);
    expect(await screen.findByTestId('upload-route')).toBeInTheDocument();
  });
});
