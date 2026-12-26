import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Navbar from './Navbar';
import { UserContext } from '../context/UserContext';
import { useMediaQuery } from '../hooks/useMediaQuery';

jest.mock('../hooks/useMediaQuery', () => ({
  useMediaQuery: jest.fn(() => false),
}));

jest.mock('./brand/DrandeeLogo', () => () => <span data-testid="mock-logo" />);
jest.mock('./brand/DrandeeWordmark', () => ({ className }) => (
  <span data-testid="mock-wordmark" className={className}>Drandee</span>
));

describe('Navbar overlay variant for Reels', () => {
  beforeEach(() => {
    useMediaQuery.mockReturnValue(false);
  });

  function renderNavbar(props = {}, route = '/reels') {
    return render(
      <MemoryRouter initialEntries={[route]}>
        <UserContext.Provider value={{ user: { id: 1 }, unreadCount: 0 }}>
          <Navbar {...props} />
        </UserContext.Provider>
      </MemoryRouter>
    );
  }

  test('renders default mobile navbar styling without dark class on non-reels routes even in light theme', () => {
    document.documentElement.setAttribute('data-theme', 'light');
    renderNavbar({}, '/feed');
    const nav = screen.getByTestId('mobile-navbar');
    expect(nav).toHaveAttribute('data-variant', 'default');
    expect(nav).toHaveClass('reels-nav');
    expect(nav).not.toHaveClass('reels-nav--dark');
    expect(nav).not.toHaveClass('reels-nav--overlay');
    expect(nav.style.background).toBe('');
    document.documentElement.removeAttribute('data-theme');
  });

  test('renders #080808 dark bottom navbar with active #FFFFFF/#FF073A and inactive 62% white on /reels in light theme', () => {
    document.documentElement.setAttribute('data-theme', 'light');
    renderNavbar({ variant: 'overlay', transparent: true }, '/reels');
    const nav = screen.getByTestId('mobile-navbar');
    expect(nav).toHaveAttribute('data-variant', 'overlay');
    expect(nav).toHaveClass('reels-nav', 'reels-nav--dark');
    expect(nav.style.background).toBe('rgb(8, 8, 8)');
    expect(nav.style.borderTop).toContain('rgba(255, 255, 255, 0.08)');

    const reelsLabel = screen.getByText('Reels');
    expect(reelsLabel.style.color).toBe('rgb(255, 255, 255)');
    const dot = screen.getByTestId('reels-nav-dot');
    expect(dot).toBeInTheDocument();
    expect(dot.style.background).toBe('rgb(255, 7, 58)');

    const homeLabel = screen.getByText('Home');
    expect(homeLabel.style.color).toBe('rgba(255, 255, 255, 0.62)');
    document.documentElement.removeAttribute('data-theme');
  });

  test('renders #080808 dark desktop top header and sidebar on /reels even in light theme and restores default on /feed', () => {
    document.documentElement.setAttribute('data-theme', 'light');
    useMediaQuery.mockReturnValue(true);
    const { rerender } = render(
      <MemoryRouter initialEntries={['/reels']}>
        <UserContext.Provider value={{ user: { id: 1 }, unreadCount: 0 }}>
          <Navbar variant="overlay" transparent={true} />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const header = screen.getByTestId('desktop-navbar-header');
    expect(header).toHaveAttribute('data-variant', 'overlay');
    expect(header.style.background).toBe('rgb(8, 8, 8)');
    expect(header.style.borderColor).toBe('rgba(255, 255, 255, 0.08)');

    const sidebar = screen.getByTestId('desktop-navbar-sidebar');
    expect(sidebar).toHaveAttribute('data-variant', 'overlay');
    expect(sidebar.style.background).toBe('rgb(8, 8, 8)');
    expect(sidebar.style.borderRight).toContain('rgba(255, 255, 255, 0.08)');

    // Leaving reels (mounting /feed) restores default opaque desktop navbar
    rerender(
      <MemoryRouter key="/feed" initialEntries={['/feed']}>
        <UserContext.Provider value={{ user: { id: 1 }, unreadCount: 0 }}>
          <Navbar />
        </UserContext.Provider>
      </MemoryRouter>
    );
    const restoredHeader = screen.getByTestId('desktop-navbar-header');
    expect(restoredHeader).toHaveAttribute('data-variant', 'default');
    expect(restoredHeader).toHaveClass('border-b', 'navbar-surface-bg');
    expect(restoredHeader.style.background).not.toBe('rgb(8, 8, 8)');
    document.documentElement.removeAttribute('data-theme');
  });
});
