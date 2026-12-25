import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FeedEmpty } from './FeedEmpty';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

describe('FeedEmpty new-user clarity', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
  });

  it('shows Discover Creators and Create your first post actions in for_you empty state', () => {
    render(
      <MemoryRouter>
        <FeedEmpty mode="for_you" />
      </MemoryRouter>
    );

    const discoverBtn = screen.getByRole('button', { name: 'Discover Creators' });
    expect(discoverBtn).toHaveClass('min-h-[44px]');
    fireEvent.click(discoverBtn);
    expect(mockNavigate).toHaveBeenCalledWith('/search');

    const createBtn = screen.getByRole('button', { name: 'Create your first post' });
    expect(createBtn).toHaveClass('min-h-[44px]');
    fireEvent.click(createBtn);
    expect(mockNavigate).toHaveBeenCalledWith('/upload');
  });

  it('navigates to /search from following empty state', () => {
    render(
      <MemoryRouter>
        <FeedEmpty mode="following" />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Discover Creators' }));
    expect(mockNavigate).toHaveBeenCalledWith('/search');
  });
});
