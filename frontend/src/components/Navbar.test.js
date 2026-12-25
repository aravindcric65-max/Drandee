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

  test('renders default mobile navbar styling without overlay class on non-reels routes', () => {
    renderNavbar({}, '/feed');
    const nav = screen.getByTestId('mobile-navbar');
    expect(nav).toHaveAttribute('data-variant', 'default');
    expect(nav).toHaveClass('reels-nav');
    expect(nav).not.toHaveClass('reels-nav--overlay');
    expect(nav.style.background).not.toBe('transparent');
  });

  test('renders transparent overlay navbar with white shadow-backed labels when variant="overlay" is passed', () => {
    renderNavbar({ variant: 'overlay', transparent: true }, '/reels');
    const nav = screen.getByTestId('mobile-navbar');
    expect(nav).toHaveAttribute('data-variant', 'overlay');
    expect(nav).toHaveClass('reels-nav', 'reels-nav--overlay');
    expect(nav.style.background).toBe('transparent');
    expect(nav.style.boxShadow).toBe('none');

    const homeLabel = screen.getByText('Home');
    expect(homeLabel.style.color).toBe('rgb(255, 255, 255)');
    expect(homeLabel.style.textShadow).toContain('rgba(0, 0, 0, 0.6)');
  });

  test('renders transparent desktop top header and sidebar without border or shadow in overlay mode', () => {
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
    expect(header.style.background).toBe('transparent');
    expect(header.style.boxShadow).toBe('none');
    expect(header).not.toHaveClass('border-b');

    const sidebar = screen.getByTestId('desktop-navbar-sidebar');
    expect(sidebar).toHaveAttribute('data-variant', 'overlay');
    expect(sidebar.style.background).toBe('transparent');
    expect(sidebar.style.boxShadow).toBe('none');

    // Leaving reels restores default opaque desktop navbar
    rerender(
      <MemoryRouter initialEntries={['/feed']}>
        <UserContext.Provider value={{ user: { id: 1 }, unreadCount: 0 }}>
          <Navbar />
        </UserContext.Provider>
      </MemoryRouter>
    );
    const restoredHeader = screen.getByTestId('desktop-navbar-header');
    expect(restoredHeader).toHaveAttribute('data-variant', 'default');
    expect(restoredHeader).toHaveClass('border-b', 'navbar-surface-bg');
    expect(restoredHeader.style.background).not.toBe('transparent');
  });
});
