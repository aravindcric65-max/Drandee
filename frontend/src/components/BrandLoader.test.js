import React from 'react';
import { render, screen } from '@testing-library/react';
import BrandLoader from './BrandLoader';

describe('BrandLoader + useBrandPulse unified entry logo', () => {
  let origMatchMedia;

  beforeEach(() => {
    origMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn(() => ({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
  });

  afterEach(() => {
    window.matchMedia = origMatchMedia;
  });

  test('renders official /logo192.png at 72px baseline inside .logo-chip with pulse class', () => {
    render(<BrandLoader />);
    const status = screen.getByRole('status', { name: 'Loading Drandee' });
    const img = screen.getByAltText('Drandee');
    expect(img).toHaveAttribute('src', '/logo192.png');
    expect(img).toHaveAttribute('width', '72');
    expect(img).toHaveAttribute('height', '72');
    expect(status.innerHTML).toContain('logo-chip brand-loader-mark');
  });

  test('disables pulse class when prefers-reduced-motion: reduce is active', () => {
    window.matchMedia = jest.fn((q) => ({
      matches: q === '(prefers-reduced-motion: reduce)',
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
    render(<BrandLoader label="Loading" />);
    const status = screen.getByRole('status', { name: 'Loading' });
    expect(screen.getByAltText('Drandee')).toBeInTheDocument();
    expect(status.innerHTML).toContain('class="logo-chip"');
    expect(status.innerHTML).not.toContain('brand-loader-mark');
  });
});
