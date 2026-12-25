import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FeedCreatorHeader } from './FeedCreatorHeader';
import { UserContext } from '../../context/UserContext';

describe('FeedCreatorHeader Follow tap target', () => {
  it('renders >=44px Follow tap target with compact 28px visual pill inside', () => {
    const followUser = jest.fn();
    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] }, followUser, unfollowUser: jest.fn() }}>
          <FeedCreatorHeader
            post={{
              id: 901,
              creator: { id: 77, displayName: 'Ananya Rao', username: 'ananya_art', avatar: null },
              createdAt: '2026-12-24T10:00:00Z',
            }}
          />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const btn = screen.getByRole('button', { name: /Follow Ananya Rao/i });
    expect(btn).toHaveClass('min-h-[44px]', 'min-w-[44px]', '-my-2', 'py-2');
    const pill = screen.getByText('Follow');
    expect(pill).toHaveClass('min-h-[28px]', 'px-3', 'py-1', 'bg-[#FF073A]', 'text-white', 'group-hover/follow:bg-[#991B1B]');
    expect(pill.className).not.toMatch(/7F77DD|AFA9EC|9370DB|7B68EE|4940B0|primary-dark|primary-light|--secondary/i);
    fireEvent.click(btn);
  });

  it('uses approved neutral brand colours in Following state with no violet tokens', () => {
    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [77] }, followUser: jest.fn(), unfollowUser: jest.fn() }}>
          <FeedCreatorHeader
            post={{
              id: 901,
              creator: { id: 77, displayName: 'Ananya Rao', username: 'ananya_art', avatar: null },
              createdAt: '2026-12-24T10:00:00Z',
            }}
          />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const pill = screen.getByText('Following');
    expect(pill).toHaveClass('bg-[#1C1C22]', 'text-[#9CA3AF]', 'group-hover/follow:bg-[#121215]');
    expect(pill.className).not.toMatch(/7F77DD|AFA9EC|9370DB|7B68EE|4940B0|primary-dark|primary-light|--secondary/i);
  });
});
