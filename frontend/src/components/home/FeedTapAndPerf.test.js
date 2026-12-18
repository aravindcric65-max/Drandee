import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ProfileContentViewer } from '../profile/ProfileContentViewer';
import { Feed } from './Feed';
import { UserContext } from '../../context/UserContext';

jest.mock('framer-motion', () => ({
  motion: {
    article: ({ initial, animate, exit, transition, children, ...rest }) => <article {...rest}>{children}</article>,
    div: ({ initial, animate, exit, transition, children, ...rest }) => <div {...rest}>{children}</div>,
    button: ({ whileTap, children, ...rest }) => <button {...rest}>{children}</button>,
    p: ({ initial, animate, transition, children, ...rest }) => <p {...rest}>{children}</p>,
    span: ({ layoutId, initial, animate, exit, transition, children, ...rest }) => <span {...rest}>{children}</span>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

jest.mock('../DefaultAvatar', () => ({ creatorName }) => (
  <div data-testid="feed-avatar" aria-label={creatorName || 'Avatar'} />
));

jest.mock('./FeedItem', () => {
  const MockFeedItem = ({ post, index, interactionProps }) => (
    <div data-testid={`feed-item-${post.id}`}>
      <button
        type="button"
        onClick={() => interactionProps?.onViewPost?.(post.id, post)}
      >
        Open {post.caption}
      </button>
      <span>{index}</span>
    </div>
  );
  return { __esModule: true, default: MockFeedItem, FeedItem: MockFeedItem };
});

describe('Item 6: Feed cache/SWR, card redesign, and exact post.id viewer selection', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
    window.IntersectionObserver = class {
      observe() {}
      disconnect() {}
    };
  });

  afterEach(() => {
    global.fetch = origFetch;
  });

  test('ProfileContentViewer opens directly at selectedPostId (never snaps to post 0 on initial scroll event)', () => {
    const samplePosts = [
      { id: 101, type: 'text', content: { text: 'First Post' }, caption: 'First Post', creator: { id: 1, username: 'u1' } },
      { id: 202, type: 'text', content: { text: 'Second Post' }, caption: 'Second Post', creator: { id: 2, username: 'u2' } },
      { id: 303, type: 'text', content: { text: 'Third Post' }, caption: 'Third Post', creator: { id: 3, username: 'u3' } },
    ];
    const onNavigate = jest.fn();

    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 99 }, giveRespect: jest.fn(), savePost: jest.fn(), incrementShare: jest.fn() }}>
          <ProfileContentViewer
            posts={samplePosts}
            selectedPostId={303}
            tab="all"
            onClose={jest.fn()}
            onNavigate={onNavigate}
            isOwn={false}
          />
        </UserContext.Provider>
      </MemoryRouter>
    );

    // Active post tracked immediately is selectedPostId=303 (never post 101)
    expect(onNavigate).toHaveBeenCalledWith(303);
    expect(onNavigate).not.toHaveBeenCalledWith(101);
  });

  test('Feed renders elevated themed cards and passes exact post.id on tap (not array index)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          mode: 'for_you',
          hasMore: false,
          nextCursor: null,
          items: [
            { id: 501, type: 'image', caption: 'Post Alpha', creator: { id: 1, username: 'a' } },
            { id: 888, type: 'image', caption: 'Post Beta', creator: { id: 2, username: 'b' } },
          ],
        },
      }),
    });

    const onViewPost = jest.fn();

    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 42 } }}>
          <Feed mode="for_you" isActive={true} onViewPost={onViewPost} />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const betaBtn = await screen.findByRole('button', { name: 'Open Post Beta' });
    fireEvent.click(betaBtn);

    expect(onViewPost).toHaveBeenCalledTimes(1);
    expect(onViewPost.mock.calls[0][0]).toBe(888);
    expect(onViewPost.mock.calls[0][1].id).toBe(888);

    // Verify card uses themed elevated token container
    const articles = screen.getAllByRole('article');
    expect(articles[0].className).toContain('bg-[var(--bg-elevated,var(--bg-secondary))]');
  });
});
