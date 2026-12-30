import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Search from './Search';
import { UserContext } from '../context/UserContext';

jest.mock('../components/Navbar', () => () => <nav data-testid="navbar" />);
jest.mock('../components/search/SearchReelsModal', () => ({
  SearchReelsModal: () => null,
}));

describe('Search empty state, recent management, and did-you-mean', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = origFetch;
    jest.restoreAllMocks();
  });

  test('displays No results state with #FF073A did-you-mean link that triggers corrected search', async () => {
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.startsWith('/api/search?')) {
        const parsed = new URL(`https://example.test${u}`);
        const q = parsed.searchParams.get('q');
        if (q === 'chenai') {
          return {
            ok: true,
            json: async () => ({
              posts: [],
              people: [],
              tags: [],
              total: 0,
              didYouMean: 'chennai',
              nextCursor: null,
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            posts: [],
            people: [],
            tags: [{ name: 'chennai', count: 12 }],
            total: 1,
            didYouMean: null,
            nextCursor: null,
          }),
        };
      }
      return { ok: true, json: async () => ({ trending: [], recent: [] }) };
    });

    render(
      <MemoryRouter initialEntries={['/search?q=chenai&tab=all']}>
        <UserContext.Provider value={{ user: { id: 1, following: [] } }}>
          <Routes>
            <Route path="/search" element={<Search />} />
          </Routes>
        </UserContext.Provider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('search-no-results')).toHaveTextContent('No results for');
    });

    const dymBtn = screen.getByTestId('did-you-mean-btn');
    expect(dymBtn).toHaveTextContent('chennai');
    expect(dymBtn).toHaveStyle({ color: '#FF073A' });

    fireEvent.click(dymBtn);

    await waitFor(() => {
      expect(screen.getByTestId('search-tag-row-chennai')).toBeInTheDocument();
    });
  });

  test('shows recent and trending searches on blank /search and removes individual recent item', async () => {
    global.fetch = jest.fn(async (url, opts) => {
      const u = String(url);
      if (u.startsWith('/api/search/trending')) {
        return { ok: true, json: async () => ({ trending: [{ q: 'हिन्दी', count: 8 }] }) };
      }
      if (u.startsWith('/api/search/recent') && (!opts || opts.method !== 'DELETE')) {
        return { ok: true, json: async () => ({ recent: [{ q: 'kollywood' }, { q: 'chennai' }] }) };
      }
      return { ok: true, json: async () => ({ success: true }) };
    });

    render(
      <MemoryRouter initialEntries={['/search']}>
        <UserContext.Provider value={{ user: { id: 5, following: [] } }}>
          <Routes>
            <Route path="/search" element={<Search />} />
          </Routes>
        </UserContext.Provider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('recent-searches-section')).toBeInTheDocument();
    });
    expect(screen.getByTestId('trending-searches-section')).toBeInTheDocument();

    expect(screen.getByText('kollywood')).toBeInTheDocument();
    expect(screen.getByText('हिन्दी')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('remove-recent-kollywood'));
    await waitFor(() => {
      expect(screen.queryByText('kollywood')).not.toBeInTheDocument();
    });
  });
});
