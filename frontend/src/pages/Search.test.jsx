import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Search from './Search';
import Reels from './Reels';
import { UserContext } from '../context/UserContext';
import { SettingsContext } from '../context/SettingsContext';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('../components/Navbar', () => () => null);
jest.mock('../components/DefaultAvatar', () => ({ creatorName }) => (
  <div data-testid="avatar" aria-label={creatorName || 'Avatar'} />
));
jest.mock('../utils/analytics', () => ({ trackEvent: jest.fn() }));

describe('Search unified page behavior', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
    mockNavigate.mockReset();
    window.history.replaceState(null, '', '/search');
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
    window.history.replaceState(null, '', '/');
    sessionStorage.clear();
    global.fetch = origFetch;
  });

  test('debounce fires /api/search once at 250ms, shows skeleton then server-ordered results and other-categories notice', async () => {
    jest.useFakeTimers();

    let resolveSearch;
    const searchPendingPromise = new Promise((resolve) => {
      resolveSearch = resolve;
    });

    const searchCalls = [];
    global.fetch = jest.fn((url) => {
      const strUrl = String(url);
      if (strUrl.startsWith('/api/search/trending')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => [] });
      }
      if (strUrl.startsWith('/api/search/suggest')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => [] });
      }
      if (strUrl.startsWith('/api/search?')) {
        searchCalls.push(strUrl);
        return searchPendingPromise;
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    });

    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] }, followUser: jest.fn(), unfollowUser: jest.fn() }}>
          <Search />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const input = screen.getByPlaceholderText('Search creators, posts, tags');

    fireEvent.change(input, { target: { value: 'dr' } });
    act(() => { jest.advanceTimersByTime(100); });
    fireEvent.change(input, { target: { value: 'dra' } });
    act(() => { jest.advanceTimersByTime(100); });
    fireEvent.change(input, { target: { value: 'dran' } });

    // Before 250ms elapses from last keystroke, /api/search has not been called
    expect(searchCalls.length).toBe(0);
    expect(screen.getByTestId('search-skeleton')).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(250);
    });

    expect(searchCalls.length).toBe(1);
    expect(searchCalls[0]).toContain('q=dran');
    expect(searchCalls[0]).toContain('scope=all');

    await act(async () => {
      resolveSearch({
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            { id: 12, type: 'person', username: 'drandeeuser', name: 'Drandee', score: 0.4, highlight: '<mark>Dran</mark>dee' },
            { id: 28, type: 'video', caption: 'Drandee clip', respects: 5, comments: 1, score: 0.9, creator: { id: 12, username: 'drandeeuser' }, highlight: '<mark>Dran</mark>dee clip' },
          ],
          page: 1,
          hasMore: false,
          total: 2,
          queryId: 501,
          suggestion: null,
          emptyScopes: ['tags', 'audio'],
        }),
      });
    });

    const list = await screen.findByTestId('search-results-list');
    // Server order is preserved for list items + mini video grid shows videos + See all videos
    const renderedIds = within(list)
      .getAllByTestId(/^search-result-/)
      .map((el) => el.getAttribute('data-testid'));
    expect(renderedIds).toEqual(['search-result-person-12']);
    expect(screen.getByTestId('search-video-mini-grid')).toBeInTheDocument();
    expect(screen.getByTestId('search-video-tile-28')).toBeInTheDocument();
    expect(screen.getByTestId('search-see-all-videos')).toHaveTextContent('See all videos');
    expect(screen.getByTestId('search-other-categories')).toHaveTextContent('Showing results in other categories');
  });

  test('switching scope tab keeps query, resets page to 1, and preserves tabs', async () => {
    const searchCalls = [];
    global.fetch = jest.fn(async (url) => {
      const strUrl = String(url);
      if (strUrl.startsWith('/api/search/trending')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      if (strUrl.startsWith('/api/search/suggest')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      if (strUrl.startsWith('/api/search?')) {
        searchCalls.push(strUrl);
        return {
          ok: true,
          status: 200,
          json: async () => ({ results: [], page: 1, hasMore: false, total: 0, queryId: 11, suggestion: null }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] }, followUser: jest.fn(), unfollowUser: jest.fn() }}>
          <Search />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const input = screen.getByPlaceholderText('Search creators, posts, tags');
    fireEvent.change(input, { target: { value: 'music' } });
    fireEvent.submit(screen.getByRole('search'));

    await waitFor(() => {
      expect(searchCalls.some((u) => u.includes('q=music') && u.includes('scope=all') && u.includes('page=1'))).toBe(true);
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Videos' }));
    await waitFor(() => {
      expect(searchCalls.some((u) => u.includes('q=music') && u.includes('scope=videos') && u.includes('page=1'))).toBe(true);
    });
  });

  test('shows no-results Did you mean chip and clicking it triggers search; result click tracks /api/search/click', async () => {
    const clickBodies = [];
    global.fetch = jest.fn(async (url, opts) => {
      const strUrl = String(url);
      if (strUrl.startsWith('/api/search/trending')) {
        return { ok: true, status: 200, json: async () => [{ query: 'drandee', count: 3 }] };
      }
      if (strUrl.startsWith('/api/search/suggest')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      if (strUrl === '/api/search/click') {
        clickBodies.push(JSON.parse(opts.body));
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (strUrl.startsWith('/api/search?') && strUrl.includes('q=drndeu')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [],
            page: 1,
            hasMore: false,
            total: 0,
            queryId: 77,
            suggestion: 'drandeeuser',
            emptyScopes: [],
          }),
        };
      }
      if (strUrl.startsWith('/api/search?') && strUrl.includes('q=drandeeuser')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              { id: 12, type: 'person', username: 'drandeeuser', name: 'Drandee User', score: 0.8, highlight: '<mark>drandeeuser</mark>' },
            ],
            page: 1,
            hasMore: false,
            total: 1,
            queryId: 78,
            suggestion: null,
            emptyScopes: ['videos', 'tags', 'audio'],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] }, followUser: jest.fn(), unfollowUser: jest.fn() }}>
          <Search />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const input = screen.getByPlaceholderText('Search creators, posts, tags');
    fireEvent.change(input, { target: { value: 'drndeu' } });
    fireEvent.submit(screen.getByRole('search'));

    const chip = await screen.findByTestId('search-did-you-mean');
    expect(chip).toHaveTextContent('Did you mean: drandeeuser?');

    fireEvent.click(chip);
    const personRow = await screen.findByTestId('search-result-person-12');

    fireEvent.click(personRow);
    expect(clickBodies).toEqual([{ queryId: 78, clickedId: 12 }]);
    expect(mockNavigate).toHaveBeenCalledWith('/u/drandeeuser');
  });

  test('video grid tap opens Reels modal with matching id & URL, supports swipe/share/swipe-hint, and Escape closes back to /search', async () => {
    const clickBodies = [];
    const writeText = jest.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const videoFixtures = [
      {
        id: 201,
        type: 'video',
        thumbnail: 'https://cdn.example.invalid/t1.jpg',
        videoUrl: 'https://cdn.example.invalid/v1.mp4',
        caption: 'First drandee video',
        highlight: 'First <mark>drandee</mark> video',
        respects: 42,
        comments: 3,
        durationMs: 65000,
        creator: { id: 10, username: 'alice' },
      },
      {
        id: 202,
        type: 'video',
        thumbnail: 'https://cdn.example.invalid/t2.jpg',
        videoUrl: 'https://cdn.example.invalid/v2.mp4',
        caption: 'Second drandee clip',
        highlight: 'Second <mark>drandee</mark> clip',
        respects: 15,
        comments: 1,
        durationMs: 12000,
        creator: { id: 11, username: 'bob' },
      },
    ];

    global.fetch = jest.fn(async (url, opts) => {
      const strUrl = String(url);
      if (strUrl.startsWith('/api/search/trending')) return { ok: true, status: 200, json: async () => [] };
      if (strUrl.startsWith('/api/search/suggest')) return { ok: true, status: 200, json: async () => [] };
      if (strUrl === '/api/search/click') {
        clickBodies.push(JSON.parse(opts.body));
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (strUrl.startsWith('/api/search?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: videoFixtures,
            page: 1,
            hasMore: false,
            total: 2,
            queryId: 600,
            suggestion: null,
            emptyScopes: [],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    render(
      <MemoryRouter>
        <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
          <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [], respectedVideos: [] }, followUser: jest.fn(), unfollowUser: jest.fn(), giveRespect: jest.fn(), savePost: jest.fn() }}>
            <Search />
          </UserContext.Provider>
        </SettingsContext.Provider>
      </MemoryRouter>
    );

    const input = screen.getByPlaceholderText('Search creators, posts, tags');
    fireEvent.change(input, { target: { value: 'drandee' } });
    fireEvent.submit(screen.getByRole('search'));

    const seeAll = await screen.findByTestId('search-see-all-videos');
    fireEvent.click(seeAll);

    const tile = await screen.findByTestId('search-video-tile-201');
    expect(tile).toHaveTextContent('42');
    expect(within(tile).getByTestId('search-video-duration')).toHaveTextContent('01:05');

    fireEvent.click(tile);
    const modal = await screen.findByTestId('search-reels-modal');
    expect(modal).toHaveAttribute('data-current-post-id', '201');
    expect(window.location.pathname).toBe('/reels');
    expect(window.location.search).toBe('?post=201');
    expect(clickBodies).toEqual([{ queryId: 600, clickedId: 201 }]);
    expect(screen.getByTestId('reel-top-mute-btn')).toBeInTheDocument();
    expect(screen.getByTestId('reels-swipe-hint')).toBeInTheDocument();
    expect(localStorage.getItem('drandee_reels_swipe_hint_seen')).toBe('1');

    // Vertical swipe / ArrowDown advances to 202 and updates ?post=202
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByTestId('search-reels-modal')).toHaveAttribute('data-current-post-id', '202');
    expect(window.location.search).toBe('?post=202');

    // Share copies ${origin}/reels?post=202
    fireEvent.click(within(screen.getByTestId('search-modal-slide-202')).getByRole('button', { name: 'Share' }));
    fireEvent.click(screen.getByTestId('search-reels-copy-link'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/reels?post=202`);
    });

    // Escape closes Share sheet first, then Escape closes modal and restores /search with query intact
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('reels-share-sheet')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('search-reels-modal')).not.toBeInTheDocument();
    });
    expect(window.location.pathname).toBe('/search');
    expect(screen.getByPlaceholderText('Search creators, posts, tags')).toHaveValue('drandee');
  });

  test('/reels?post=999999 shows clean unavailable state without crashing', async () => {
    global.fetch = jest.fn(async (url) => {
      const strUrl = String(url);
      if (strUrl.includes('/api/posts/999999')) {
        return { ok: false, status: 404, json: async () => ({ success: false, error: 'Post not found' }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true, posts: [], pagination: { hasMore: false } }) };
    });

    render(
      <MemoryRouter initialEntries={['/reels?post=999999']}>
        <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
          <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [] }}>
            <Reels />
          </UserContext.Provider>
        </SettingsContext.Provider>
      </MemoryRouter>
    );

    const unavailable = await screen.findByTestId('reel-unavailable-state');
    expect(unavailable).toHaveTextContent('This reel is unavailable');
  });

  test('/reels?post=<valid> fetches single post directly when absent from initial feed', async () => {
    global.fetch = jest.fn(async (url) => {
      const strUrl = String(url);
      if (strUrl.includes('/api/posts/777')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            post: {
              id: 777,
              content_type: 'video',
              video_url: 'https://cdn.example.invalid/777.mp4',
              caption: 'Direct deep-linked reel',
              creator_id: 12,
              creator_username: 'deep_creator',
              total_respects: 9,
            },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true, posts: [], pagination: { hasMore: false } }) };
    });

    render(
      <MemoryRouter initialEntries={['/reels?post=777']}>
        <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
          <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [] }}>
            <Reels />
          </UserContext.Provider>
        </SettingsContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('reel-slide-777')).toBeInTheDocument();
  });

  test('Search person rows and video tiles use MediaThumb fallbacks and modal uses sound-first unlock + tap-to-reveal controls with 3s auto-hide', async () => {
    const origPlay = HTMLMediaElement.prototype.play;
    const origPause = HTMLMediaElement.prototype.pause;
    let blockUnmuted = true;
    HTMLMediaElement.prototype.pause = jest.fn();
    HTMLMediaElement.prototype.play = jest.fn(function mockModalPlay() {
      if (!this.muted && blockUnmuted) {
        const err = new Error('Autoplay blocked');
        err.name = 'NotAllowedError';
        return Promise.reject(err);
      }
      return Promise.resolve();
    });

    global.fetch = jest.fn(async (url) => {
      const strUrl = String(url);
      if (strUrl.startsWith('/api/search/trending')) return { ok: true, status: 200, json: async () => [] };
      if (strUrl.startsWith('/api/search/suggest')) return { ok: true, status: 200, json: async () => [] };
      if (strUrl.startsWith('/api/search?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              { id: 12, type: 'person', username: 'noavatar_user', name: 'No Avatar', avatarUrl: null, score: 0.9 },
              { id: 301, type: 'video', thumbnail: null, videoUrl: 'https://cdn.example.invalid/v301.mp4', caption: 'Missing thumb vid', respects: 7, creator: { id: 12, username: 'noavatar_user' }, score: 0.8 },
            ],
            page: 1,
            hasMore: false,
            total: 2,
            queryId: 901,
            suggestion: null,
            emptyScopes: [],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    try {
      render(
        <MemoryRouter>
          <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
            <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [], respectedVideos: [] }, followUser: jest.fn(), unfollowUser: jest.fn(), giveRespect: jest.fn(), savePost: jest.fn() }}>
              <Search />
            </UserContext.Provider>
          </SettingsContext.Provider>
        </MemoryRouter>
      );

      const input = screen.getByPlaceholderText('Search creators, posts, tags');
      fireEvent.change(input, { target: { value: 'noavatar' } });
      fireEvent.submit(screen.getByRole('search'));

      // Person row initials fallback
      const personAvatar = await screen.findByTestId('search-person-avatar-12');
      expect(within(personAvatar).getByTestId('media-thumb-avatar-fallback')).toHaveTextContent('N');

      // Video tile without thumbnail uses video frame fallback (preload="metadata", muted, playsInline)
      const videoThumb = screen.getByTestId('search-video-thumb-301');
      expect(within(videoThumb).getByTestId('media-thumb-video-frame')).toHaveAttribute('preload', 'metadata');

      // Opening modal triggers blocked sound fallback silently with NO pill, and mute icon is hidden initially
      fireEvent.click(screen.getByTestId('search-video-tile-301'));
      const modal = await screen.findByTestId('search-reels-modal');
      expect(modal).toBeInTheDocument();
      expect(screen.queryByTestId('reels-sound-pill')).not.toBeInTheDocument();
      expect(screen.queryByText(/tap for sound/i)).not.toBeInTheDocument();
      expect(screen.getByTestId('search-modal-poster-301')).toBeInTheDocument();

      const muteBtn = screen.getByTestId('reel-top-mute-btn');
      expect(muteBtn.style.opacity).toBe('0');
      expect(muteBtn.style.pointerEvents).toBe('none');

      // Very first pointerdown unlocks unmuted playback silently without pill
      blockUnmuted = false;
      fireEvent.pointerDown(document.body);
      await waitFor(() => {
        expect(muteBtn).toHaveAttribute('aria-label', 'Mute');
      });

      // Tapping viewport pauses video, shows pause indicator, reveals mute button, and auto-hides after 3s
      jest.useFakeTimers();
      try {
        HTMLMediaElement.prototype.pause.mockClear();
        fireEvent.click(screen.getByTestId('search-reels-viewport'));
        expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
        expect(screen.getByTestId('search-modal-pause-icon')).toBeInTheDocument();
        expect(muteBtn.style.opacity).toBe('1');
        expect(muteBtn.style.pointerEvents).toBe('auto');

        act(() => { jest.advanceTimersByTime(3100); });
        expect(muteBtn.style.opacity).toBe('0');
        expect(muteBtn.style.pointerEvents).toBe('none');
      } finally {
        jest.useRealTimers();
      }
    } finally {
      HTMLMediaElement.prototype.play = origPlay;
      HTMLMediaElement.prototype.pause = origPause;
    }
  });
});
