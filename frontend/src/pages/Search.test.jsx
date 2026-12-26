import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Search from './Search';
import { UserContext } from '../context/UserContext';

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
    localStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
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
    // Server order is preserved (person id 12 rendered before higher-score video id 28)
    const renderedIds = within(list)
      .getAllByTestId(/^search-result-/)
      .map((el) => el.getAttribute('data-testid'));
    expect(renderedIds).toEqual(['search-result-person-12', 'search-result-video-28']);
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
});
