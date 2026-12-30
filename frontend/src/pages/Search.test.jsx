import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Search from './Search';
import { UserContext } from '../context/UserContext';

jest.mock('../components/Navbar', () => () => <nav data-testid="navbar" />);
jest.mock('../components/search/SearchReelsModal', () => ({
  SearchReelsModal: ({ videos, initialPostId, onClose }) => (
    <div data-testid="search-reels-modal" data-initial-id={initialPostId}>
      <span>Modal ({videos.length})</span>
      <button type="button" onClick={onClose}>Close modal</button>
    </div>
  ),
}));

const LocationDisplay = () => {
  const loc = useLocation();
  return <div data-testid="location-display">{loc.pathname}{loc.search}</div>;
};

const renderSearch = (initialEntry = '/search', userOverride = { id: 42, username: 'tester', following: [] }) => {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <UserContext.Provider
        value={{
          user: userOverride,
          followUser: jest.fn(),
          unfollowUser: jest.fn(),
          giveRespect: jest.fn(),
          savePost: jest.fn(),
          incrementShare: jest.fn(),
        }}
      >
        <LocationDisplay />
        <Routes>
          <Route path="/search" element={<Search />} />
          <Route path="/reels" element={<div data-testid="reels-route">Reels Route</div>} />
          <Route path="/theatre" element={<div data-testid="theatre-route">Theatre Route</div>} />
          <Route path="/u/:username" element={<div data-testid="profile-route">Profile Page</div>} />
          <Route path="/tag/:name" element={<div data-testid="tag-route">Tag Page</div>} />
          <Route path="/post/:id" element={<div data-testid="post-route">Post Page</div>} />
        </Routes>
      </UserContext.Provider>
    </MemoryRouter>
  );
};

describe('Multilingual Search S1 & S2', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = origFetch;
    jest.restoreAllMocks();
  });

  test('renders grouped suggestions (People, Tags, Queries), handles Enter -> ?q=...&tab=all, and switches tabs', async () => {
    const fetchMock = jest.fn(async (url) => {
      const u = String(url);
      if (u.startsWith('/api/search/trending')) {
        return { ok: true, json: async () => ({ trending: [{ q: 'தமிழ்', count: 14 }] }) };
      }
      if (u.startsWith('/api/search/recent')) {
        return { ok: true, json: async () => ({ recent: [] }) };
      }
      if (u.startsWith('/api/search/suggest')) {
        return {
          ok: true,
          json: async () => ({
            q: 'tam',
            people: [{ id: 7, username: 'tamil_maker', name: 'Tamil Creator', is_verified: true }],
            tags: [{ name: 'tamil', count: 9 }],
            queries: [{ q: 'tamil cinema' }],
          }),
        };
      }
      if (u.startsWith('/api/search?')) {
        const parsed = new URL(`https://example.test${u}`);
        const tab = parsed.searchParams.get('tab');
        if (tab === 'people') {
          return {
            ok: true,
            json: async () => ({
              posts: [],
              people: [{ id: 7, username: 'tamil_maker', name: 'Tamil Creator', follower_count: 1200, is_following: false }],
              tags: [],
              total: 1,
              nextCursor: null,
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            posts: [
              {
                id: 501,
                content_type: 'reel',
                caption: 'Tamil reel spotlight',
                video_url: 'https://cdn.example.com/reel.mp4',
                thumbnail_url: 'https://cdn.example.com/reel.jpg',
                creator_id: 7,
                creator_username: 'tamil_maker',
                total_respects: 45,
              },
              {
                id: 502,
                content_type: 'text',
                post_type: 'text',
                text_body: 'தமிழ் கவிதை மற்றும் சிந்தனை',
                creator_id: 7,
                creator_username: 'tamil_maker',
                total_respects: 12,
              },
            ],
            people: [{ id: 7, username: 'tamil_maker', name: 'Tamil Creator' }],
            tags: [{ name: 'tamil', count: 9 }],
            total: 4,
            nextCursor: null,
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    global.fetch = fetchMock;

    renderSearch('/search');

    const input = screen.getByTestId('search-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'tam' } });

    await waitFor(() => {
      expect(screen.getByTestId('suggest-person-tamil_maker')).toBeInTheDocument();
    });
    expect(screen.getByTestId('suggest-tag-tamil')).toBeInTheDocument();
    expect(screen.getByTestId('suggest-query-tamil cinema')).toBeInTheDocument();

    // Press Enter to submit full search -> ?q=tam&tab=all
    fireEvent.submit(screen.getByRole('search'));

    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent('/search?q=tam&tab=all');
    });
    await waitFor(() => {
      expect(screen.getByTestId('search-results-header')).toHaveTextContent('Showing results for');
    });

    expect(screen.getByTestId('search-reel-card-501')).toBeInTheDocument();
    expect(screen.getByTestId('search-text-card-502')).toBeInTheDocument();

    // Switch to People tab -> URL updates & duration filter hides
    fireEvent.click(screen.getByTestId('search-tab-people'));
    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent('tab=people');
    });
    await waitFor(() => {
      expect(screen.getByTestId('search-person-row-tamil_maker')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('search-filter-row')).not.toBeInTheDocument();
  });

  test('person suggestion navigates to /u/:username and keyboard ArrowDown + Enter works', async () => {
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.startsWith('/api/search/suggest')) {
        return {
          ok: true,
          json: async () => ({
            q: 'priya',
            people: [{ id: 12, username: 'priya_k', name: 'Priya K', is_verified: false }],
            tags: [],
            queries: [{ q: 'priya vlog' }],
          }),
        };
      }
      return { ok: true, json: async () => ({ trending: [], recent: [] }) };
    });

    renderSearch('/search');
    const input = screen.getByTestId('search-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'priya' } });

    await waitFor(() => {
      expect(screen.getByTestId('suggest-person-priya_k')).toBeInTheDocument();
    });

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant', 'search-suggest-opt-0');
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent('/u/priya_k');
    });
    expect(screen.getByTestId('profile-route')).toBeInTheDocument();
  });

  test('IME composition and Tamil text preserve exact input without premature submit or case forcing', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ posts: [], people: [], tags: [], trending: [], recent: [], total: 0 }),
    }));
    global.fetch = fetchMock;

    renderSearch('/search', null); // also verifies logged-out access works
    const input = screen.getByTestId('search-input');

    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'தமிழ்Drandee' } });
    fireEvent.submit(screen.getByRole('search'));

    // Premature submit during IME composition must not change URL
    expect(screen.getByTestId('location-display')).toHaveTextContent('/search');

    fireEvent.compositionEnd(input, { target: { value: 'தமிழ்Drandee' } });
    expect(input.value).toBe('தமிழ்Drandee');

    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent('tab=all');
    });
  });

  test('All-tab renders type badges and routes reel -> /reels?post, theatre -> /theatre?post, photo/text -> /post/:id', async () => {
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.startsWith('/api/search?')) {
        return {
          ok: true,
          json: async () => ({
            posts: [
              {
                id: 601,
                content_type: 'reel',
                caption: 'Vertical reel',
                video_url: 'https://cdn.example.com/reel601.mp4',
                thumbnail_url: 'https://cdn.example.com/reel601.jpg',
                creator_id: 7,
                creator_username: 'tamil_maker',
                width: 720,
                height: 1280,
              },
              {
                id: 602,
                content_type: 'long_form',
                caption: 'Landscape theatre documentary',
                video_url: 'https://cdn.example.com/th602.mp4',
                thumbnail_url: 'https://cdn.example.com/th602.jpg',
                duration: 240,
                creator_id: 7,
                creator_username: 'tamil_maker',
                width: 1280,
                height: 720,
              },
              {
                id: 603,
                content_type: 'photo',
                caption: 'Marina sunset',
                image_url: 'https://cdn.example.com/p603.jpg',
                creator_id: 7,
                creator_username: 'tamil_maker',
              },
              {
                id: 604,
                content_type: 'text',
                post_type: 'text',
                text_body: 'Essay on Tamil typography',
                creator_id: 7,
                creator_username: 'tamil_maker',
              },
            ],
            people: [],
            tags: [],
            total: 4,
            nextCursor: null,
          }),
        };
      }
      return { ok: true, json: async () => ({ trending: [], recent: [], saved: [] }) };
    });

    // Reel in All -> /reels?post=601
    {
      const { unmount } = renderSearch('/search?q=tamil&tab=all');
      await waitFor(() => {
        expect(screen.getByTestId('card-type-badge-601')).toHaveTextContent('Reel');
      });
      expect(screen.getByTestId('card-type-badge-602')).toHaveTextContent('Theatre');
      expect(screen.getByTestId('card-type-badge-603')).toHaveTextContent('Photo');
      expect(screen.getByTestId('card-type-badge-604')).toHaveTextContent('Text');

      fireEvent.click(screen.getByTestId('search-reel-card-601'));
      await waitFor(() => {
        expect(screen.getByTestId('location-display')).toHaveTextContent('/reels?post=601');
      });
      unmount();
    }

    // Theatre in All -> /theatre?post=602
    {
      const { unmount } = renderSearch('/search?q=tamil&tab=all');
      await waitFor(() => {
        expect(screen.getByTestId('search-theatre-card-602')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTestId('search-theatre-card-602'));
      await waitFor(() => {
        expect(screen.getByTestId('location-display')).toHaveTextContent('/theatre?post=602');
      });
      unmount();
    }

    // Photo in All -> /post/603
    {
      const { unmount } = renderSearch('/search?q=tamil&tab=all');
      await waitFor(() => {
        expect(screen.getByTestId('search-photo-card-603')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTestId('search-photo-card-603'));
      await waitFor(() => {
        expect(screen.getByTestId('location-display')).toHaveTextContent('/post/603');
      });
      unmount();
    }

    // Text in All -> /post/604
    renderSearch('/search?q=tamil&tab=all');
    await waitFor(() => {
      expect(screen.getByTestId('search-text-card-604')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('search-text-card-604'));
    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent('/post/604');
    });
  });

  test('S3 saved searches round-trip, operator chips, conflict auto-switch note, and multi-select filter badge', async () => {
    let savedList = [];
    global.fetch = jest.fn(async (url, opts = {}) => {
      const u = String(url);
      const method = (opts.method || 'GET').toUpperCase();
      if (u.startsWith('/api/search/trending')) {
        return { ok: true, json: async () => ({ trending: [] }) };
      }
      if (u.startsWith('/api/search/recent')) {
        return { ok: true, json: async () => ({ recent: ['recent_term'] }) };
      }
      if (u === '/api/search/saved' && method === 'GET') {
        return { ok: true, json: async () => ({ saved: savedList }) };
      }
      if (u === '/api/search/saved' && method === 'POST') {
        const body = JSON.parse(opts.body);
        const created = { id: 91, label: body.q, query: body };
        savedList = [created];
        return { ok: true, json: async () => ({ ok: true, saved: created }) };
      }
      if (u.startsWith('/api/search/saved/91') && method === 'DELETE') {
        savedList = [];
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (u.startsWith('/api/search?')) {
        const parsed = new URL(`https://example.test${u}`);
        const q = parsed.searchParams.get('q') || '';
        const tab = parsed.searchParams.get('tab') || 'all';
        const switched = q.includes('type:photo') && tab === 'reels';
        return {
          ok: true,
          json: async () => ({
            q,
            tab: switched ? 'all' : tab,
            requestedTab: tab,
            switchedTab: switched,
            tabNote: switched ? 'Photo results are not in Reels. Showing All instead.' : null,
            posts: [
              {
                id: 701,
                content_type: 'photo',
                caption: 'Chennai photo',
                image_url: 'https://cdn.example.com/701.jpg',
                creator_id: 7,
                creator_username: 'tamil_maker',
              },
            ],
            people: [],
            tags: [],
            total: 1,
            nextCursor: null,
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    // Open search with type:photo in tab=reels -> shows operator chip & auto-switches tab with note
    renderSearch('/search?q=type%3Aphoto%20chennai&tab=reels&date=week');

    await waitFor(() => {
      expect(screen.getByTestId('search-tab-conflict-note')).toHaveTextContent('Photo results are not in Reels. Showing All instead.');
    });
    expect(screen.getByTestId('operator-chip-type')).toHaveTextContent('type:photo');
    expect(screen.getByTestId('search-filter-count-badge')).toHaveTextContent('1');

    // Save search via bookmark icon
    fireEvent.click(screen.getByTestId('save-search-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('save-search-btn')).toHaveAttribute('aria-label', 'Remove saved search');
    });

    // Clear query -> empty screen displays Saved section above Recent, tapping restores filters
    fireEvent.click(screen.getByTestId('search-clear-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('saved-searches-section')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('saved-search-trigger-91'));
    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent('date=week');
    });
  });
});
