import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import PollBlock from '../components/feed/PollBlock';
import PostDetail from './PostDetail';
import Profile from './Profile';
import Theatre from './Theatre';
import Upload from './Upload';
import { UserContext } from '../context/UserContext';
import {
  dispatchEngagementUpdated,
  getCachedPost,
  upsertCachedPost,
} from '../utils/engagementSync';
import {
  getActiveScrollLocks,
  isScrollLocked,
  lockScroll,
  unlockAllScroll,
  unlockScroll,
} from '../utils/scrollLock';
import { openPostFromGrid } from '../utils/postNavigation';
import { API_URL } from '../api';

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'uid-10' },
    backendUser: {
      id: 10,
      name: 'Aarav',
      username: 'aarav',
      onboardingCompleted: true,
      usernameSet: true,
    },
  }),
}));

jest.mock('../components/LinkInBio', () => () => null);
jest.mock('../components/DefaultAvatar', () => () => <div data-testid="avatar-stub" />);
jest.mock('../components/brand/DrandeeLogo', () => () => null);
jest.mock('../components/brand/DrandeeWordmark', () => () => null);
jest.mock('../components/common/NicheStrengthBadge', () => () => null);
jest.mock('../utils/analytics', () => ({ trackEvent: jest.fn() }));
jest.mock('../utils/seoHead', () => ({ applySeoHead: jest.fn() }));
jest.mock('qrcode.react', () => ({ QRCodeSVG: () => null }));

beforeAll(() => {
  if (!HTMLElement.prototype.scrollTo) {
    HTMLElement.prototype.scrollTo = () => {};
  }
});

afterEach(() => {
  unlockAllScroll();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function LocationSpy() {
  const loc = useLocation();
  return <div data-testid="location-spy">{`${loc.pathname}${loc.search}`}</div>;
}

describe('PollBlock multi-user voting & vote switching', () => {
  test('optimistically adds vote, allows switching vote without double counting, and handles 409 POLL_CLOSED', async () => {
    const origFetch = global.fetch;
    const futureIso = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000 + 3600_000).toISOString();
    const pollPost = {
      id: 801,
      post_type: 'poll',
      poll_expires_at: futureIso,
      poll_data: {
        expiresAt: futureIso,
        totalVotes: 2,
        viewerVote: null,
        options: [
          { text: 'Short Film', votes: 1 },
          { text: 'Documentary', votes: 1 },
        ],
      },
    };

    global.fetch = jest.fn(async (_url, opts) => {
      const body = JSON.parse(opts.body);
      if (body.optionIndex === 0) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            totalVotes: 3,
            viewerVote: 0,
            options: [
              { text: 'Short Film', votes: 2 },
              { text: 'Documentary', votes: 1 },
            ],
            poll_data: {
              expiresAt: futureIso,
              totalVotes: 3,
              viewerVote: 0,
              userVote: 0,
              closed: false,
              options: [
                { text: 'Short Film', votes: 2 },
                { text: 'Documentary', votes: 1 },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          totalVotes: 3,
          viewerVote: 1,
          options: [
            { text: 'Short Film', votes: 1 },
            { text: 'Documentary', votes: 2 },
          ],
          poll_data: {
            expiresAt: futureIso,
            totalVotes: 3,
            viewerVote: 1,
            userVote: 1,
            closed: false,
            options: [
              { text: 'Short Film', votes: 1 },
              { text: 'Documentary', votes: 2 },
            ],
          },
        }),
      };
    });

    try {
      render(<PollBlock post={pollPost} />);
      expect(screen.getByTestId('poll-footer')).toHaveTextContent('2 votes · 2 days left');

      // Vote for option 0 -> total becomes 3 (67% / 33%), wait until request completes
      fireEvent.click(screen.getByTestId('poll-option-0'));
      await waitFor(() => {
        expect(screen.getByTestId('poll-footer')).toHaveTextContent('3 votes');
      });
      await waitFor(() => {
        expect(screen.getByTestId('poll-option-0')).not.toBeDisabled();
      });
      expect(screen.getByTestId('poll-option-0')).toHaveAttribute('aria-pressed', 'true');

      // Switch vote to option 1 -> total stays 3, option 1 becomes 2 votes (67%)
      fireEvent.click(screen.getByTestId('poll-option-1'));
      await waitFor(() => {
        expect(screen.getByTestId('poll-option-1')).toHaveAttribute('aria-pressed', 'true');
      });
      await waitFor(() => {
        expect(screen.getByTestId('poll-option-1')).not.toBeDisabled();
      });
      expect(screen.getByTestId('poll-footer')).toHaveTextContent('3 votes');
      expect(screen.getByTestId('poll-option-1')).toHaveTextContent('67%');

      // Test 409 POLL_CLOSED rollback
      global.fetch = jest.fn(async () => ({
        ok: false,
        status: 409,
        json: async () => ({ success: false, code: 'POLL_CLOSED', error: 'Poll has ended' }),
      }));
      fireEvent.click(screen.getByTestId('poll-option-0'));
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent('Poll closed');
      });
      expect(screen.getByTestId('poll-option-0')).toBeDisabled();
    } finally {
      global.fetch = origFetch;
    }
  });
});

describe('scrollLock utility & Upload Details scroll/keyboard bar', () => {
  test('reason-based scroll lock only stays locked while a reason is active', () => {
    lockScroll('camera-stage');
    expect(isScrollLocked()).toBe(true);
    expect(document.body.classList.contains('scroll-lock-active')).toBe(true);

    lockScroll('gallery-sheet');
    expect(getActiveScrollLocks()).toEqual(['camera-stage', 'gallery-sheet']);

    unlockScroll('camera-stage');
    expect(isScrollLocked()).toBe(true);

    unlockScroll('gallery-sheet');
    expect(isScrollLocked()).toBe(false);
    expect(document.body.classList.contains('scroll-lock-active')).toBe(false);
  });

  test('Upload Details unlocks camera scroll, reacts to visualViewport keyboard, and locks during PostSettingsSheet', async () => {
    const tracks = [{ stop: jest.fn(), applyConstraints: jest.fn() }];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: jest.fn().mockResolvedValue({
          getTracks: () => tracks,
          getVideoTracks: () => tracks,
        }),
      },
    });

    const listeners = {};
    const origVV = window.visualViewport;
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: {
        height: 844,
        offsetTop: 0,
        addEventListener: (ev, fn) => {
          listeners[ev] = fn;
        },
        removeEventListener: (ev) => {
          delete listeners[ev];
        },
      },
    });

    try {
      const { unmount } = render(
        <MemoryRouter initialEntries={['/upload']}>
          <UserContext.Provider value={{ user: { id: 10, username: 'aarav' }, unreadCount: 0 }}>
            <Routes>
              <Route
                path="/upload"
                element={
                  <Upload
                    probePhotoFn={async () => ({
                      width: 1080,
                      height: 1350,
                      dataUrl: 'data:image/jpeg;base64,p1',
                    })}
                  />
                }
              />
            </Routes>
          </UserContext.Provider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('camera-stage')).toBeInTheDocument();
      expect(isScrollLocked('camera-stage')).toBe(true);

      // Open Gallery -> choose photo file -> advance to Details
      fireEvent.click(screen.getByRole('button', { name: 'Open gallery' }));
      const fileInput = await screen.findByTestId('gallery-file-input');
      fireEvent.change(fileInput, {
        target: {
          files: [new File(['pic'], 'pic.jpg', { type: 'image/jpeg' })],
        },
      });

      expect(await screen.findByTestId('details-sticky-bar')).toBeInTheDocument();
      expect(isScrollLocked()).toBe(false);
      expect(document.body.classList.contains('upload-scroll-enabled')).toBe(true);

      // Simulate mobile keyboard opening (844 -> 500 viewport height)
      act(() => {
        window.visualViewport.height = 500;
        listeners.resize?.();
      });
      expect(screen.getByTestId('details-sticky-bar').style.bottom).toBe('268px');

      // Open PostSettingsSheet -> locks scroll -> close -> unlocks scroll
      fireEvent.click(screen.getByTestId('open-post-settings'));
      await waitFor(() => expect(isScrollLocked('post-settings-sheet')).toBe(true));
      fireEvent.click(screen.getByRole('button', { name: 'Close post settings' }));
      await waitFor(() => expect(isScrollLocked()).toBe(false));

      unmount();
      expect(isScrollLocked()).toBe(false);
      expect(document.body.classList.contains('upload-scroll-enabled')).toBe(false);
    } finally {
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: origVV,
      });
    }
  });
});

describe('Profile tabs, header actions, openPostFromGrid, Theatre & PostDetail carousel sync', () => {
  test('openPostFromGrid routes each content type cleanly', () => {
    const nav = jest.fn();

    openPostFromGrid({ id: 1, post_type: 'text', text_body: 'hello' }, { navigate: nav });
    expect(nav).toHaveBeenLastCalledWith('/post/1', expect.any(Object));

    openPostFromGrid({ id: 2, post_type: 'poll', text_body: 'vote?' }, { navigate: nav });
    expect(nav).toHaveBeenLastCalledWith('/post/2', expect.any(Object));

    openPostFromGrid(
      { id: 3, content_type: 'image', images: ['https://cdn.example.com/1.jpg'] },
      { navigate: nav }
    );
    expect(nav).toHaveBeenLastCalledWith('/post/3', expect.any(Object));

    openPostFromGrid(
      { id: 4, content_type: 'video', videoUrl: 'https://cdn.example.com/p.mp4', width: 720, height: 1280 },
      { navigate: nav }
    );
    expect(nav).toHaveBeenLastCalledWith('/reels?post=4', expect.any(Object));

    openPostFromGrid(
      { id: 5, content_type: 'video', videoUrl: 'https://cdn.example.com/l.mp4', width: 1280, height: 720 },
      { navigate: nav }
    );
    expect(nav).toHaveBeenLastCalledWith('/theatre?post=5', expect.any(Object));
  });

  test('Profile renders 6 tabs starting on All, switches via ?tab= without refetching profile, lazy-loads Respected, and routes tiles', async () => {
    const origFetch = global.fetch;
    let profileFetchCount = 0;
    const creatorPosts = [
      { id: 11, creatorId: 10, content_type: 'video', videoUrl: 'https://cdn.example.com/reel.mp4', width: 720, height: 1280, totalRespects: 5, createdAt: '2026-12-01T10:00:00Z' },
      { id: 12, creatorId: 10, content_type: 'video', videoUrl: 'https://cdn.example.com/land.mp4', width: 1280, height: 720, totalRespects: 9, createdAt: '2026-12-01T11:00:00Z' },
      { id: 13, creatorId: 10, content_type: 'carousel', images: ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg'], totalRespects: 4, createdAt: '2026-12-01T12:00:00Z' },
      { id: 14, creatorId: 10, post_type: 'text', content_type: 'text', text_body: 'Essay body', totalRespects: 2, createdAt: '2026-12-01T13:00:00Z' },
    ];
    const respectedList = [
      { id: 99, creatorId: 22, post_type: 'text', content_type: 'text', text_body: 'Respected post', totalRespects: 7 },
    ];

    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u === '/api/user/profile') {
        profileFetchCount += 1;
        return { ok: true, json: async () => ({ success: true, user: { id: 10, followersCount: 4, followingCount: 3 } }) };
      }
      if (u === '/api/posts/user/10') {
        return { ok: true, json: async () => ({ success: true, posts: creatorPosts }) };
      }
      if (u === '/api/user/10/respected') {
        return { ok: true, json: async () => ({ success: true, posts: respectedList }) };
      }
      return { ok: true, json: async () => ({ success: true }) };
    });

    try {
      render(
        <MemoryRouter initialEntries={['/profile']}>
          <UserContext.Provider value={{ user: { id: 10, name: 'Aarav', username: 'aarav' }, posts: [] }}>
            <Routes>
              <Route path="/profile" element={<><Profile /><LocationSpy /></>} />
              <Route path="/theatre" element={<LocationSpy />} />
              <Route path="/reels" element={<LocationSpy />} />
              <Route path="/post/:id" element={<LocationSpy />} />
              <Route path="/settings" element={<LocationSpy />} />
            </Routes>
          </UserContext.Provider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('profile-grid-cell-11')).toBeInTheDocument();

      // All 6 tabs exist in order; All is active by default
      const tabIds = ['all', 'reels', 'theatre', 'photos', 'text', 'respected'];
      const renderedTabs = screen.getAllByRole('tab');
      expect(renderedTabs.map((t) => t.getAttribute('data-testid'))).toEqual(
        tabIds.map((t) => `profile-tab-${t}`)
      );
      expect(screen.getByTestId('profile-tab-all')).toHaveAttribute('aria-selected', 'true');

      // Switch to Theatre -> only landscape 12 visible; URL ?tab=theatre; profile not refetched
      fireEvent.click(screen.getByTestId('profile-tab-theatre'));
      await waitFor(() => {
        expect(screen.getByTestId('location-spy')).toHaveTextContent('/profile?tab=theatre');
      });
      expect(screen.getByTestId('profile-grid-cell-12')).toBeInTheDocument();
      expect(screen.queryByTestId('profile-grid-cell-11')).not.toBeInTheDocument();
      expect(profileFetchCount).toBe(1);

      // Switch to Respected -> fetches /api/user/10/respected
      fireEvent.click(screen.getByTestId('profile-tab-respected'));
      expect(await screen.findByTestId('profile-grid-cell-99')).toBeInTheDocument();
      expect(profileFetchCount).toBe(1);

      // Switch back to Reels and tap portrait video -> routes to /reels?post=11
      fireEvent.click(screen.getByTestId('profile-tab-reels'));
      fireEvent.click(screen.getByTestId('profile-grid-cell-11'));
      await waitFor(() => {
        expect(screen.getByTestId('location-spy')).toHaveTextContent('/reels?post=11');
      });
    } finally {
      global.fetch = origFetch;
    }
  });

  test('PostDetail renders swipeable multi-image carousel + dots and syncs engagement updates with store', async () => {
    const origFetch = global.fetch;
    upsertCachedPost({
      id: 404,
      content_type: 'carousel',
      images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'],
      caption: 'Gallery dump',
      creator: { id: 8, username: 'maya', displayName: 'Maya' },
      totalRespects: 10,
      has_respected: false,
      comments: 1,
    });

    global.fetch = jest.fn(async (url) => {
      if (String(url) === `${API_URL}/api/posts/404`) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            post: {
              id: 404,
              content_type: 'carousel',
              images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'],
              caption: 'Gallery dump',
              creator: { id: 8, username: 'maya', displayName: 'Maya' },
              totalRespects: 10,
              has_respected: false,
              comments: 1,
            },
          }),
        };
      }
      if (String(url).includes('/api/engagement/comments/404')) {
        return { ok: true, json: async () => ({ success: true, comments: [] }) };
      }
      return { ok: true, json: async () => ({ success: true }) };
    });

    try {
      render(
        <MemoryRouter initialEntries={['/post/404']}>
          <UserContext.Provider value={{ user: { id: 10, username: 'aarav' } }}>
            <Routes>
              <Route path="/post/:id" element={<PostDetail />} />
            </Routes>
          </UserContext.Provider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('post-detail-media-carousel')).toBeInTheDocument();
      expect(screen.getByTestId('carousel-dots')).toBeInTheDocument();
      expect(screen.getByText('1 / 2')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
      expect(screen.getByText('2 / 2')).toBeInTheDocument();

      // Dispatch engagement update from another surface -> PostDetail & postStore reflect 11 respects
      act(() => {
        dispatchEngagementUpdated(404, { respectCount: 11, hasRespected: true });
      });
      await waitFor(() => {
        expect(getCachedPost(404)?.totalRespects).toBe(11);
      });
      expect(screen.getByText('11')).toBeInTheDocument();
    } finally {
      global.fetch = origFetch;
    }
  });

  test('/theatre route filters strictly to landscape videos', async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/theatre',
            search: '?post=501',
            state: {
              post: {
                id: 501,
                content_type: 'video',
                videoUrl: 'https://cdn.example.com/wide.mp4',
                width: 1920,
                height: 1080,
                caption: 'Wide Short',
                creator: { id: 8, username: 'maya' },
              },
              queue: [
                {
                  id: 501,
                  content_type: 'video',
                  videoUrl: 'https://cdn.example.com/wide.mp4',
                  width: 1920,
                  height: 1080,
                  caption: 'Wide Short',
                },
                {
                  id: 502,
                  content_type: 'video',
                  videoUrl: 'https://cdn.example.com/tall.mp4',
                  width: 720,
                  height: 1280,
                  caption: 'Tall Reel Should Be Excluded',
                },
              ],
            },
          },
        ]}
      >
        <UserContext.Provider value={{ user: { id: 10, username: 'aarav' } }}>
          <Routes>
            <Route path="/theatre" element={<Theatre />} />
          </Routes>
        </UserContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('theatre-route-page')).toBeInTheDocument();
    expect(screen.getByTestId('theatre-player-video')).toHaveAttribute(
      'src',
      'https://cdn.example.com/wide.mp4'
    );
    expect(screen.queryByText('Tall Reel Should Be Excluded')).not.toBeInTheDocument();
  });
});
