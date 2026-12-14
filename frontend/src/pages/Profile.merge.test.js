import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Profile from './Profile';

jest.mock('../context/UserContext', () => {
  const React = require('react');
  return {
    UserContext: React.createContext({
      user: {
        id: 7,
        name: 'Aravind',
        username: 'aravind',
        bio: 'Initial bio',
        onboardingCompleted: true,
        usernameSet: true,
      },
      posts: [],
      followUser: jest.fn(),
      unfollowUser: jest.fn(),
    }),
  };
});

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'uid-7' },
    backendUser: {
      id: 7,
      name: 'Aravind',
      username: 'aravind',
      onboardingCompleted: true,
      usernameSet: true,
    },
  }),
}));

jest.mock('../components/LinkInBio', () => () => null);
jest.mock('../components/DefaultAvatar', () => () => null);
jest.mock('../components/brand/DrandeeLogo', () => () => null);
jest.mock('../components/brand/DrandeeWordmark', () => () => null);
jest.mock('../components/common/NicheStrengthBadge', () => () => null);
jest.mock('../utils/analytics', () => ({ trackEvent: jest.fn() }));
jest.mock('../utils/seoHead', () => ({ applySeoHead: jest.fn() }));
jest.mock('qrcode.react', () => ({ QRCodeSVG: () => null }));

describe('Profile localStorage merge', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
    window.localStorage.setItem(
      'user',
      JSON.stringify({
        id: 7,
        name: 'Aravind',
        username: 'aravind',
        bio: 'Initial bio',
        onboardingCompleted: true,
        usernameSet: true,
      })
    );
  });

  afterEach(() => {
    global.fetch = origFetch;
    window.localStorage.clear();
  });

  test('saveEdit merges profile response into localStorage user and preserves onboardingCompleted and usernameSet', async () => {
    global.fetch = jest.fn(async (url, opts) => {
      if (url === '/api/settings/profile' && opts?.method === 'PUT') {
        return {
          ok: true,
          json: async () => ({
            success: true,
            // Settings profile formatter omits onboardingCompleted and usernameSet
            profile: {
              id: 7,
              name: 'Aravind Updated',
              username: 'aravind',
              bio: 'Initial bio',
            },
          }),
        };
      }
      if (String(url).includes('/api/user/7')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            user: {
              id: 7,
              name: 'Aravind',
              username: 'aravind',
              followersCount: 1,
              followingCount: 2,
            },
          }),
        };
      }
      if (String(url).includes('/posts')) {
        return { ok: true, json: async () => ({ success: true, posts: [] }) };
      }
      return { ok: true, json: async () => ({ success: true }) };
    });

    render(
      <MemoryRouter initialEntries={['/profile']}>
        <Profile />
      </MemoryRouter>
    );

    const editBtn = await screen.findByText(/Edit profile/i);
    fireEvent.click(editBtn);

    const saveBtn = await screen.findByRole('button', { name: 'Save' });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      const putCall = global.fetch.mock.calls.find(
        ([u, o]) => u === '/api/settings/profile' && o?.method === 'PUT'
      );
      expect(putCall).toBeTruthy();
    });

    await waitFor(() => {
      expect(window.localStorage.getItem('user')).toContain('Aravind Updated');
    });

    const stored = JSON.parse(window.localStorage.getItem('user'));
    expect(stored.name).toBe('Aravind Updated');
    expect(stored.onboardingCompleted).toBe(true);
    expect(stored.usernameSet).toBe(true);
  });
});
