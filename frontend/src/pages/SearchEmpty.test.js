import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Search from './Search';
import { UserContext } from '../context/UserContext';

jest.mock('../components/Navbar', () => () => null);
jest.mock('../components/DefaultAvatar', () => ({ creatorName }) => (
  <div data-testid="avatar" aria-label={creatorName || 'Avatar'} />
));
jest.mock('../utils/analytics', () => ({ trackEvent: jest.fn() }));

describe('Search empty state and reset action', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        results: [],
        page: 1,
        hasMore: false,
        total: 0,
        queryId: 1,
        suggestion: null,
        emptyScopes: [],
      }),
    }));
  });

  afterEach(() => {
    global.fetch = origFetch;
  });

  test('shows clear no-results message and Reset search button that clears the query', async () => {
    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] }, followUser: jest.fn(), unfollowUser: jest.fn() }}>
          <Search />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const input = screen.getByPlaceholderText('Search creators, posts, tags');
    fireEvent.change(input, { target: { value: 'zzzz_no_match' } });

    const resetBtn = await screen.findByRole('button', { name: 'Reset search' }, { timeout: 3000 });
    expect(screen.getByTestId('search-no-results')).toHaveTextContent("No results for 'zzzz_no_match'");
    expect(resetBtn).toHaveClass('min-h-[44px]');

    fireEvent.click(resetBtn);
    await waitFor(() => {
      expect(input.value).toBe('');
    });
  });
});
