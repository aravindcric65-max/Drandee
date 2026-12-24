import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SettingsHome from './SettingsHome';
import { THEME_STORAGE_KEY } from '../../utils/theme';

describe('Settings Dark/Light Theme Toggle', () => {
  let metaTheme;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    metaTheme = document.createElement('meta');
    metaTheme.setAttribute('name', 'theme-color');
    metaTheme.setAttribute('content', '#121215');
    document.head.appendChild(metaTheme);
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: false, json: () => Promise.resolve({ success: false }) })
    );
  });

  afterEach(() => {
    metaTheme?.remove();
    jest.restoreAllMocks();
  });

  test('defaults to dark, toggles to light and persists in localStorage[drandee-theme], and survives remount', () => {
    const { unmount } = render(
      <MemoryRouter>
        <SettingsHome onNavigate={jest.fn()} isDesktop={false} activeSection="" />
      </MemoryRouter>
    );

    const toggle = screen.getByRole('switch', { name: 'Dark mode' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(screen.getByText('Dark theme')).toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(metaTheme.getAttribute('content')).toBe('#FFFFFF');
    expect(screen.getByText('Light theme')).toBeInTheDocument();

    unmount();

    // Simulate reload: DOM starts clean, reads persisted localStorage value
    document.documentElement.removeAttribute('data-theme');
    render(
      <MemoryRouter>
        <SettingsHome onNavigate={jest.fn()} isDesktop={false} activeSection="" />
      </MemoryRouter>
    );

    const remountedToggle = screen.getByRole('switch', { name: 'Dark mode' });
    expect(remountedToggle).toHaveAttribute('aria-checked', 'false');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(screen.getByText('Light theme')).toBeInTheDocument();

    // Toggle back to dark
    fireEvent.click(remountedToggle);
    expect(remountedToggle).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(metaTheme.getAttribute('content')).toBe('#121215');
  });

  test('filters Appearance section in Settings search', () => {
    render(
      <MemoryRouter>
        <SettingsHome onNavigate={jest.fn()} isDesktop={true} activeSection="account" />
      </MemoryRouter>
    );

    const searchInput = screen.getByPlaceholderText('Search settings…');
    fireEvent.change(searchInput, { target: { value: 'theme' } });
    expect(screen.getByRole('switch', { name: 'Dark mode' })).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'zzzznomatch' } });
    expect(screen.queryByRole('switch', { name: 'Dark mode' })).not.toBeInTheDocument();
  });

  test('first visit follows OS prefers-color-scheme: light without writing localStorage, and explicit choice wins', () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn((query) => ({
      matches: query === '(prefers-color-scheme: light)',
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));

    try {
      const { unmount } = render(
        <MemoryRouter>
          <SettingsHome onNavigate={jest.fn()} isDesktop={false} activeSection="" />
        </MemoryRouter>
      );

      expect(screen.getByRole('switch', { name: 'Dark mode' })).toHaveAttribute('aria-checked', 'false');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
      unmount();

      // Explicit user choice in localStorage must override OS light preference
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      render(
        <MemoryRouter>
          <SettingsHome onNavigate={jest.fn()} isDesktop={false} activeSection="" />
        </MemoryRouter>
      );

      expect(screen.getByRole('switch', { name: 'Dark mode' })).toHaveAttribute('aria-checked', 'true');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });
});
