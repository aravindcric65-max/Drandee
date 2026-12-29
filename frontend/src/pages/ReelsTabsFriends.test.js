import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Reels from './Reels';
import { SettingsContext } from '../context/SettingsContext';
import { UserContext } from '../context/UserContext';

describe('Reels Top Tabs, Snappy Comment Sheet, Real Friends & Immersive Nav', () => {
  test('renders equal-spaced tabs, progressive blur-free comment sheet, real friends filtering, and flat #080808 mobile nav', async () => {
    const origFetch = global.fetch;
    const origPlay = HTMLMediaElement.prototype.play;
    const origPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = jest.fn();
    HTMLMediaElement.prototype.play = jest.fn().mockResolvedValue(undefined);

    const friendsFeed = [
      {
        id: 601,
        type: 'video',
        content_type: 'video',
        videoUrl: 'https://cdn.example.com/alice.mp4',
        caption: 'Alice friend reel',
        creatorId: 21,
        creator: { id: 21, username: 'alice', displayName: 'Alice' },
        stats: { respects: 3, comments: 0, shares: 0, saves: 0, views: 50 },
      },
      {
        id: 602,
        type: 'video',
        content_type: 'video',
        videoUrl: 'https://cdn.example.com/bob.mp4',
        caption: 'Bob friend reel',
        creatorId: 22,
        creator: { id: 22, username: 'bob', displayName: 'Bob' },
        stats: { respects: 4, comments: 0, shares: 0, saves: 0, views: 60 },
      },
      {
        id: 603,
        type: 'video',
        content_type: 'video',
        videoUrl: 'https://cdn.example.com/stranger.mp4',
        caption: 'Stranger reel',
        creatorId: 99,
        creator: { id: 99, username: 'stranger', displayName: 'Stranger' },
        stats: { respects: 1, comments: 0, shares: 0, saves: 0, views: 10 },
      },
    ];

    let returnEmptyFriends = false;
    global.fetch = jest.fn(async (url) => {
      const strUrl = String(url);
      if (strUrl.includes('/api/user/1/following')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            following: returnEmptyFriends
              ? []
              : [
                  { id: 21, username: 'alice', name: 'Alice', profilePic: '' },
                  { id: 22, username: 'bob', name: 'Bob', profilePic: '' },
                ],
          }),
        };
      }
      if (strUrl.includes('/api/feed/reels')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, posts: friendsFeed, pagination: { hasMore: false } }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, posts: [], pagination: { hasMore: false } }),
      };
    });

    const manyComments = Array.from({ length: 25 }, (_, i) => ({
      id: 9000 + i,
      userId: 50 + i,
      user: `commenter_${i + 1}`,
      text: `Comment line ${i + 1}`,
    }));

    const themeMeta = document.createElement('meta');
    themeMeta.setAttribute('name', 'theme-color');
    themeMeta.setAttribute('content', '#FFFFFF');
    document.head.appendChild(themeMeta);

    const origMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn((q) => ({
      matches: q === '(display-mode: standalone)',
      media: q,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));

    try {
      const { unmount } = render(
        <MemoryRouter initialEntries={['/reels']}>
          <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
            <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [], postComments: { 601: manyComments } }}>
              <Reels />
            </UserContext.Provider>
          </SettingsContext.Provider>
        </MemoryRouter>
      );

      await screen.findByTestId('reel-slide-601');

      // 0) Status bar strip and <meta name="theme-color"> + standalone status bar meta
      expect(screen.getByTestId('reels-status-bar-strip')).toHaveClass('reels-status-bar-strip');
      expect(themeMeta.getAttribute('content')).toBe('#080808');
      expect(document.documentElement.style.backgroundColor).toBe('rgb(8, 8, 8)');
      // eslint-disable-next-line testing-library/no-node-access
      const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
      expect(appleMeta?.getAttribute('content')).toBe('black-translucent');

      // 1) Tabs geometry, centering & exact-width #FF073A underline
      const forYouTab = screen.getByTestId('reels-tab-all');
      const friendsTab = screen.getByTestId('reels-tab-friends');
      const savedTab = screen.getByTestId('reels-tab-saved');
      [forYouTab, friendsTab, savedTab].forEach((tab) => {
        expect(tab.style.minHeight).toBe('44px');
        expect(tab.style.padding).toBe('0px 12px');
        expect(tab.style.whiteSpace).toBe('nowrap');
        expect(tab.style.fontSize).toBe('13.5px');
        expect(tab.style.lineHeight).toBe('20px');
      });
      expect(forYouTab.style.color).toBe('rgb(255, 255, 255)');
      expect(friendsTab.style.color).toBe('rgba(255, 255, 255, 0.6)');
      const underline = within(forYouTab).getByTestId('reels-tab-underline');
      expect(underline.style.background).toBe('rgb(255, 7, 58)');
      expect(underline.style.left).toBe('0px');
      expect(underline.style.right).toBe('0px');
      expect(underline.style.bottom).toBe('-4px');

      // 2) Immersive #080808 mobile navbar with zero blur
      const mobileNav = screen.getByTestId('mobile-navbar');
      expect(mobileNav).toHaveClass('reels-nav', 'reels-nav--dark');
      expect(mobileNav.style.background).toBe('rgb(8, 8, 8)');
      expect(mobileNav.style.backdropFilter || '').toBe('');

      // 3) Comment sheet has no blur and renders 20 items initially with Load more button
      const activeBar = within(screen.getAllByTestId('reels-right-action-bar')[0]);
      fireEvent.click(activeBar.getByRole('button', { name: 'Comment' }));
      const overlay = screen.getByTestId('comment-modal-overlay');
      expect(overlay.className).not.toMatch(/backdrop-blur/);
      expect(screen.getByText('Comment line 20')).toBeInTheDocument();
      expect(screen.queryByText('Comment line 21')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('comments-load-more'));
      expect(screen.getByText('Comment line 25')).toBeInTheDocument();
      fireEvent.click(overlay);

      // 4) Friends tab renders real friend chips (no DiceBear / user_XXXX) and filters feed
      fireEvent.click(friendsTab);
      const strip = await screen.findByTestId('reels-friends-strip');
      expect(within(strip).getByText('@alice')).toBeInTheDocument();
      expect(within(strip).getByText('@bob')).toBeInTheDocument();
      expect(strip.innerHTML).not.toMatch(/dicebear|user_/i);
      expect(screen.queryByTestId('reel-slide-603')).not.toBeInTheDocument();
      expect(screen.getByTestId('reel-slide-601')).toBeInTheDocument();
      expect(screen.getByTestId('reel-slide-602')).toBeInTheDocument();

      // Clicking @bob filters to Bob only; clicking again restores Alice & Bob
      fireEvent.click(screen.getByTestId('reels-friend-chip-22'));
      expect(screen.queryByTestId('reel-slide-601')).not.toBeInTheDocument();
      expect(screen.getByTestId('reel-slide-602')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('reels-friend-chip-22'));
      expect(screen.getByTestId('reel-slide-601')).toBeInTheDocument();

      unmount();
      // Restores previous theme-color & removes standalone meta on unmount
      expect(themeMeta.getAttribute('content')).toBe('#FFFFFF');
      // eslint-disable-next-line testing-library/no-node-access
      expect(document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')).toBeNull();

      // 5) Friends empty state shows clean copy + Explore CTA
      returnEmptyFriends = true;
      render(
        <MemoryRouter initialEntries={['/reels']}>
          <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
            <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [] }}>
              <Reels />
            </UserContext.Provider>
          </SettingsContext.Provider>
        </MemoryRouter>
      );
      fireEvent.click(await screen.findByTestId('reels-tab-friends'));
      await screen.findByText('Follow people to see their reels here');
      expect(screen.getByTestId('reels-friends-explore-btn')).toHaveTextContent('Explore');
    } finally {
      themeMeta.remove();
      window.matchMedia = origMatchMedia;
      global.fetch = origFetch;
      HTMLMediaElement.prototype.play = origPlay;
      HTMLMediaElement.prototype.pause = origPause;
    }
  });
});
