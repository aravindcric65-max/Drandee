import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Upload from './Upload';
import Feed from '../components/home/Feed';
import PostDetail from './PostDetail';
import { UserContext } from '../context/UserContext';
import { resetReelsFeedCache } from './Reels';
import { API_URL } from '../api';

beforeAll(() => {
  if (!window.IntersectionObserver) {
    window.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!window.ResizeObserver) {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!HTMLElement.prototype.scrollTo) {
    HTMLElement.prototype.scrollTo = () => {};
  }
});

beforeEach(() => {
  window.localStorage.clear();
  resetReelsFeedCache();
});

function setupMockMediaDevices() {
  const tracks = [{ stop: jest.fn(), applyConstraints: jest.fn() }];
  const mockStream = {
    getTracks: () => tracks,
    getVideoTracks: () => tracks,
  };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: jest.fn().mockResolvedValue(mockStream),
    },
  });
}

describe('Text Posts (Composer, Validation, TextPostCard, Feed, /post/:id)', () => {
  test('tapping Text opens composer over live camera without leaving /upload; empty post disables Post', async () => {
    setupMockMediaDevices();
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <UserContext.Provider value={{ user: { id: 10, name: 'Aarav', username: 'aarav' }, unreadCount: 0 }}>
          <Routes>
            <Route path="/upload" element={<Upload />} />
          </Routes>
        </UserContext.Provider>
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });

    const textBtn = screen.getByRole('button', { name: 'Text post' });
    fireEvent.click(textBtn);

    const composer = await screen.findByTestId('text-composer');
    expect(composer).toBeInTheDocument();
    // Camera stream wrapper remains mounted underneath composer
    expect(screen.getByTestId('record-button')).toBeInTheDocument();

    // Empty post -> Post disabled
    expect(screen.getByTestId('composer-header-post-btn')).toBeDisabled();
  });

  test('500-char cap prevents further input; counter turns amber at 450 and #FF073A at 500', async () => {
    setupMockMediaDevices();
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <UserContext.Provider value={{ user: { id: 10, name: 'Aarav', username: 'aarav' }, unreadCount: 0 }}>
          <Routes>
            <Route path="/upload" element={<Upload />} />
          </Routes>
        </UserContext.Provider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Text post' }));
    const textarea = await screen.findByLabelText('Post text');
    const counter = screen.getByTestId('text-composer-counter');

    expect(textarea).toHaveAttribute('maxLength', '500');

    fireEvent.change(textarea, { target: { value: 'a'.repeat(450) } });
    expect(counter).toHaveTextContent('450 / 500');
    expect(counter).toHaveClass('text-composer__counter--amber');

    fireEvent.change(textarea, { target: { value: 'b'.repeat(550) } });
    expect(textarea).toHaveValue('b'.repeat(500));
    expect(counter).toHaveTextContent('500 / 500');
    expect(counter).toHaveClass('text-composer__counter--max');
  });

  test('poll with 1 option disables Post and 3 links shows "Max 2 links per post"', async () => {
    setupMockMediaDevices();
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <UserContext.Provider value={{ user: { id: 10, name: 'Aarav', username: 'aarav' }, unreadCount: 0 }}>
          <Routes>
            <Route path="/upload" element={<Upload />} />
          </Routes>
        </UserContext.Provider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Text post' }));
    const postBtn = await screen.findByTestId('composer-header-post-btn');

    // Open poll -> fill only 1 option -> Post disabled
    fireEvent.click(screen.getByRole('button', { name: 'Poll' }));
    fireEvent.change(screen.getByLabelText('Poll option 1'), { target: { value: 'Option A' } });
    expect(postBtn).toBeDisabled();

    // Remove poll, type 3 links -> shows exact error & disables Post
    fireEvent.click(screen.getByRole('button', { name: 'Remove poll' }));
    const textarea = screen.getByLabelText('Post text');
    fireEvent.change(textarea, {
      target: { value: 'Check https://one.com https://two.com https://three.com' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Max 2 links per post');
    expect(postBtn).toBeDisabled();
  });

  test('successful text post appears in mocked feed as TextPostCard and See more appears only >280 chars', async () => {
    setupMockMediaDevices();
    const shortBody = 'Short note on **creative** editing #editing';
    const longBody = `${'L'.repeat(290)} trailing end`;
    let feedPosts = [
      {
        id: 201,
        type: 'video',
        post_type: 'video',
        content_type: 'video',
        videoUrl: 'https://cdn.example.com/v201.mp4',
        thumbnailUrl: 'https://cdn.example.com/t201.jpg',
        caption: 'Video item',
        creator: { id: 10, username: 'aarav', displayName: 'Aarav' },
        stats: { respects: 3, comments: 1, shares: 0, saves: 0, views: 20 },
      },
      {
        id: 202,
        type: 'text',
        post_type: 'text',
        content_type: 'text',
        text_body: longBody,
        tags: ['essay'],
        reply_policy: 'everyone',
        creator: { id: 11, username: 'meera', displayName: 'Meera' },
        stats: { respects: 5, comments: 2, shares: 1, saves: 0, views: 40 },
        created_at: new Date().toISOString(),
      },
    ];

    const origFetch = global.fetch;
    global.fetch = jest.fn(async (url, opts) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/posts') && opts?.method === 'POST') {
        const created = {
          id: 999,
          type: 'text',
          post_type: 'text',
          content_type: 'text',
          text_body: shortBody,
          tags: ['editing'],
          reply_policy: 'everyone',
          creator: { id: 10, username: 'aarav', displayName: 'Aarav' },
          stats: { respects: 0, comments: 0, shares: 0, saves: 0, views: 0 },
          created_at: new Date().toISOString(),
        };
        feedPosts = [created, ...feedPosts];
        return { ok: true, status: 201, json: async () => ({ success: true, post: created }) };
      }
      if (urlStr.includes('/api/home/feed')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { items: feedPosts, nextCursor: null, hasMore: false, mode: 'for_you' },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    try {
      render(
        <MemoryRouter initialEntries={['/upload']}>
          <UserContext.Provider value={{ user: { id: 10, name: 'Aarav', username: 'aarav', following: [] }, unreadCount: 0 }}>
            <Routes>
              <Route path="/upload" element={<Upload />} />
              <Route path="/feed" element={<Feed mode="for_you" isActive />} />
            </Routes>
          </UserContext.Provider>
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Text post' }));
      const textarea = await screen.findByLabelText('Post text');
      fireEvent.change(textarea, { target: { value: shortBody } });
      fireEvent.click(screen.getByTestId('composer-header-post-btn'));

      // Navigated to /feed with newly published post rendered as TextPostCard
      const newCard = await screen.findByTestId('text-post-card-999');
      expect(newCard).toBeInTheDocument();
      // 3px #FF073A accent bar is on TextPostCard
      expect(screen.getAllByTestId('text-post-accent-bar').length).toBeGreaterThanOrEqual(1);
      // Author name, @handle, and initials fallback circle with #FF073A 15% tint are rendered
      const cardScope = within(newCard);
      expect(newCard).toHaveTextContent('Aarav');
      expect(newCard).toHaveTextContent('@aarav');
      const avatarFallback = cardScope.getByTitle('Aarav');
      expect(avatarFallback).toHaveStyle({ backgroundColor: 'rgba(255, 7, 58, 0.15)' });
      // Respect action button is present and accessible
      expect(cardScope.getByRole('button', { name: 'Give respect' })).toBeInTheDocument();
      // "See more" shown ONLY on the >280 char card (id 202), NOT on short post (id 999)
      const seeMoreButtons = screen.getAllByRole('button', { name: 'See more' });
      expect(seeMoreButtons).toHaveLength(1);
    } finally {
      global.fetch = origFetch;
    }
  });

  test('replies-off /post/:id detail page hides reply box and renders "Replies are turned off"', async () => {
    const origFetch = global.fetch;
    global.fetch = jest.fn(async (url) => {
      const urlStr = String(url);
      if (urlStr === `${API_URL}/api/posts/701`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            post: {
              id: 701,
              post_type: 'text',
              content_type: 'text',
              text_body: 'Announcements have replies closed.',
              reply_policy: 'no_one',
              privacy: { commentsEnabled: false },
              creator: { id: 8, username: 'drandee_team', displayName: 'Drandee' },
              stats: { respects: 12, comments: 0, shares: 0, saves: 0, views: 88 },
              created_at: new Date().toISOString(),
            },
          }),
        };
      }
      if (urlStr.includes('/api/engagement/comments/701')) {
        return { ok: true, status: 200, json: async () => ({ success: true, comments: [] }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    try {
      render(
        <MemoryRouter initialEntries={['/post/701']}>
          <UserContext.Provider value={{ user: { id: 10, name: 'Aarav', username: 'aarav' } }}>
            <Routes>
              <Route path="/post/:id" element={<PostDetail />} />
            </Routes>
          </UserContext.Provider>
        </MemoryRouter>
      );

      expect(await screen.findByText('Announcements have replies closed.')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByTestId('replies-turned-off')).toHaveTextContent('Replies are turned off');
      });
      expect(screen.queryByPlaceholderText('Write a reply...')).not.toBeInTheDocument();
    } finally {
      global.fetch = origFetch;
    }
  });
});
