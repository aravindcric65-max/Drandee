import React from 'react';
import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Landing from './Landing';
import { LEVELS } from '../utils/badgeSystem';

const FORBIDDEN_HEX_COLORS = ['#7F77DD', '#9370DB', '#7B68EE', '#4ECDC4', '#4940B0', '#AFA9EC'];

describe('Landing page UX & brand checks', () => {
  it('renders unified primary CTA, Newcomer guidance, and zero like(s) wording', () => {
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Discover Talent.');
    expect(screen.getByText(/New creators start at Newcomer/i)).toBeInTheDocument();

    const ctas = screen.getAllByText(/^Join as a Creator$/i);
    expect(ctas).toHaveLength(2);
    ctas.forEach((cta) => {
      expect(cta).toHaveAttribute('href', '/login');
    });

    expect(screen.queryByText(/\blikes?\b/i)).not.toBeInTheDocument();
  });

  it('uses approved brand colours on Novice, Intermediate, and Advanced ranks with no forbidden violet/cyan hexes', () => {
    const byTitle = Object.fromEntries(LEVELS.map((lvl) => [lvl.title, lvl]));
    expect(byTitle.Novice.color).toBe('#9CA3AF');
    expect(byTitle.Intermediate.color).toBe('#F59E0B');
    expect(byTitle.Advanced.color).toBe('#FF073A');

    const landingSrc = fs.readFileSync(path.join(__dirname, 'Landing.jsx'), 'utf8');
    const badgeSrc = fs.readFileSync(path.join(__dirname, '..', 'utils', 'badgeSystem.js'), 'utf8');

    FORBIDDEN_HEX_COLORS.forEach((hex) => {
      const re = new RegExp(hex, 'i');
      expect(landingSrc).not.toMatch(re);
      expect(badgeSrc).not.toMatch(re);
    });
  });

  it('renders amber, red, and grey rank ladder indicators on Landing', () => {
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    );

    const rankAside = screen.getByRole('complementary', { name: 'Creator rank ladder' });
    expect(rankAside).toHaveTextContent(/Legend/);
    expect(rankAside).toHaveTextContent(/Advanced/);
    expect(rankAside).toHaveTextContent(/Intermediate/);
    expect(rankAside).toHaveTextContent(/Novice/);

    const landingSrc = fs.readFileSync(path.join(__dirname, 'Landing.jsx'), 'utf8');
    expect(landingSrc).toContain("Advanced: '#FF073A'");
    expect(landingSrc).toContain("Intermediate: '#F59E0B'");
    expect(landingSrc).toContain("Legend: '#F59E0B'");
    expect(landingSrc).toContain("Novice: '#9CA3AF'");
  });
});
