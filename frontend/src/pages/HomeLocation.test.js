import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Home from './Home';
import { UserContext } from '../context/UserContext';

jest.mock('framer-motion', () => ({
  motion: {
    span: ({ layoutId, initial, animate, exit, transition, children, ...rest }) => <span {...rest}>{children}</span>,
    article: ({ children, ...rest }) => <article {...rest}>{children}</article>,
    div: ({ children, ...rest }) => <div {...rest}>{children}</div>,
    button: ({ whileTap, children, ...rest }) => <button {...rest}>{children}</button>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

jest.mock('../components/Navbar', () => () => <nav data-testid="navbar" />);
jest.mock('../components/home/Feed', () => ({
  Feed: () => <div data-testid="feed-mock" />,
}));

describe('Item 7: Home Set location prompt, geolocation save, and city tag toggle', () => {
  let origFetch;
  let origGeolocation;
  let origMatchMedia;

  beforeEach(() => {
    origFetch = global.fetch;
    origGeolocation = navigator.geolocation;
    origMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn(() => ({
      matches: false,
      media: '',
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
  });

  afterEach(() => {
    global.fetch = origFetch;
    window.matchMedia = origMatchMedia;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: origGeolocation,
    });
  });

  test('shows Set location button when unset, opens consent dialog, reverse-geocodes & saves city only; hides button & shows city tag when set', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok) => ok({ coords: { latitude: 13.0827, longitude: 80.2707 } }),
      },
    });

    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('nominatim.openstreetmap.org')) {
        return {
          ok: true,
          json: async () => ({ address: { city: 'Chennai', state: 'Tamil Nadu' } }),
        };
      }
      if (String(url).includes('/api/user/location')) {
        return {
          ok: true,
          json: async () => ({ success: true, location: { city: 'Chennai', state: 'Tamil Nadu' } }),
        };
      }
      return { ok: true, json: async () => ({ success: true }) };
    });

    const updateUser = jest.fn();

    const { rerender } = render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 5, city: '', state: '' }, updateUser }}>
          <Home />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const setLocBtn = screen.getByTestId('home-set-location-btn');
    fireEvent.click(setLocBtn);

    expect(screen.getByRole('dialog')).toHaveTextContent(/Exact GPS coordinates are never saved/i);
    fireEvent.click(screen.getByRole('button', { name: 'Use current location' }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/user/location',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({ city: 'Chennai', state: 'Tamil Nadu' }),
        })
      );
    });
    expect(updateUser).toHaveBeenCalledWith({ city: 'Chennai', state: 'Tamil Nadu' });

    // Once set in user profile, button is hidden and pin + city tag renders
    rerender(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 5, city: 'Chennai', state: 'Tamil Nadu' }, updateUser }}>
          <Home />
        </UserContext.Provider>
      </MemoryRouter>
    );

    expect(screen.queryByTestId('home-set-location-btn')).toBeNull();
    expect(screen.getByTestId('home-location-tag')).toHaveTextContent('Chennai');
  });
});
