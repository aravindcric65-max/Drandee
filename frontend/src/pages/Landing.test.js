import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Landing from './Landing';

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
});
